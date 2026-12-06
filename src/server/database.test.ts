import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { closeDatabase, getDatabase } from "./database.ts";

test("SQLite render job records persist after reopening the database", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "reelforge-db-"));
  const originalPath = process.env.DATABASE_PATH;
  const databasePath = path.join(directory, "jobs.sqlite");

  try {
    process.env.DATABASE_PATH = databasePath;
    getDatabase()
      .prepare("INSERT INTO render_jobs (id, created_at, payload) VALUES (?, ?, ?)")
      .run("test-job", "2026-01-01T00:00:00.000Z", '{"status":"queued"}');

    closeDatabase();
    const row = getDatabase()
      .prepare("SELECT payload FROM render_jobs WHERE id = ?")
      .get("test-job") as { payload: string } | undefined;

    assert.equal(row?.payload, '{"status":"queued"}');
  } finally {
    closeDatabase();
    if (originalPath === undefined) delete process.env.DATABASE_PATH;
    else process.env.DATABASE_PATH = originalPath;
    await rm(directory, { recursive: true, force: true });
  }
});
