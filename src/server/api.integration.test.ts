import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const PASSWORD = "Integration-Test-Password-Only";

async function findFreePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Could not allocate a local test port.");
  }
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
  return address.port;
}

async function startTestServer(
  port: number,
  databasePath: string,
  jobsDirectory: string
): Promise<ChildProcess> {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "server.ts"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        AUTH_PASSWORD: PASSWORD,
        DATABASE_PATH: databasePath,
        CREATIVE_JOBS_DIR: jobsDirectory,
        DISABLE_HMR: "true",
        NODE_ENV: "development",
        PORT: String(port),
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    }
  );

  let output = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    output = `${output}${chunk.toString()}`.slice(-8000);
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    output = `${output}${chunk.toString()}`.slice(-8000);
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (child.exitCode !== null) {
      throw new Error(`Test server exited during startup:\n${output}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`, {
        signal: AbortSignal.timeout(1500),
      });
      if (response.ok) return child;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  child.kill();
  throw new Error(`Test server did not become ready:\n${output}`);
}

async function stopTestServer(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;

  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
  });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const forcedExit = new Promise<void>((resolve) => {
    timeout = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, 10_000);
  });
  child.kill("SIGTERM");

  await Promise.race([exited, forcedExit]);
  if (timeout) clearTimeout(timeout);
}

test("API auth, origin checks, duration limits, and SQLite restart persistence", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "reelforge-api-"));
  const databasePath = path.join(directory, "jobs.sqlite");
  const jobsDirectory = path.join(directory, "creative-jobs");
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let child: ChildProcess | undefined;

  try {
    child = await startTestServer(port, databasePath, jobsDirectory);

    const referenceDirectory = path.join(jobsDirectory, "reference-images");
    const referenceToken = randomBytes(32).toString("hex");
    const pngBytes = Buffer.from("iVBORw0KGgo=", "base64");
    await mkdir(referenceDirectory, { recursive: true });
    await writeFile(path.join(referenceDirectory, `${referenceToken}.png`), pngBytes);
    const referenceResponse = await fetch(
      `${baseUrl}/media/video-reference/${referenceToken}`
    );
    assert.equal(referenceResponse.status, 200);
    assert.equal(referenceResponse.headers.get("content-type"), "image/png");
    assert.deepEqual(
      Buffer.from(await referenceResponse.arrayBuffer()),
      pngBytes
    );

    const unauthenticated = await fetch(`${baseUrl}/api/jobs`);
    assert.equal(unauthenticated.status, 401);

    const login = await fetch(`${baseUrl}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({ password: PASSWORD }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie")?.split(";", 1)[0];
    assert.ok(cookie);

    const crossOrigin = await fetch(`${baseUrl}/api/jobs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        Origin: "https://untrusted.example",
      },
      body: "{}",
    });
    assert.equal(crossOrigin.status, 403);

    const belowMinimum = await fetch(`${baseUrl}/api/creative-storyboard`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({ prompt: "test", durationSec: 179 }),
    });
    assert.equal(belowMinimum.status, 400);

    const queued = await fetch(`${baseUrl}/api/jobs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        storyboard: {
          productName: "Persistence integration test",
          scenes: [{ id: "scene-1", voiceover: "test" }],
        },
        synthesizeTts: false,
      }),
    });
    assert.equal(queued.status, 201);
    const { job } = (await queued.json()) as { job: { id: string } };

    let completed = false;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const response = await fetch(`${baseUrl}/api/jobs/${job.id}`, {
        headers: { Cookie: cookie },
      });
      const result = (await response.json()) as {
        job?: { status?: string };
      };
      if (result.job?.status === "completed") {
        completed = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(completed, true, "render job should reach completion");

    await stopTestServer(child);
    child = await startTestServer(port, databasePath, jobsDirectory);

    const newLogin = await fetch(`${baseUrl}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({ password: PASSWORD }),
    });
    const newCookie = newLogin.headers.get("set-cookie")?.split(";", 1)[0];
    assert.equal(newLogin.status, 200);
    assert.ok(newCookie);

    const persisted = await fetch(`${baseUrl}/api/jobs/${job.id}`, {
      headers: { Cookie: newCookie },
    });
    assert.equal(persisted.status, 200);
    const persistedResult = (await persisted.json()) as {
      job?: { productName?: string; status?: string };
    };
    assert.equal(persistedResult.job?.productName, "Persistence integration test");
    assert.equal(persistedResult.job?.status, "completed");
  } finally {
    if (child) await stopTestServer(child);
    await rm(directory, { recursive: true, force: true });
  }
});
