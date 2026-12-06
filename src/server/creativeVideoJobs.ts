import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createAgnesVideo, getAgnesVideo } from "./agnesVideo.ts";
import type { CreativeStoryboard } from "./creativeStoryboard.ts";
import {
  MAX_CREATIVE_DURATION_SEC,
  MAX_SCENE_DURATION_SEC,
  MIN_CREATIVE_DURATION_SEC,
  MIN_SCENE_DURATION_SEC,
} from "./videoDuration.ts";

type CreativeSceneJob = {
  sceneNumber: number;
  title: string;
  action: string;
  visualPrompt: string;
  camera: string;
  dialogue: string;
  durationSec: number;
  status: "pending" | "generating" | "completed";
  videoId: string | null;
  videoPath: string | null;
  error: string | null;
};

export type CreativeVideoJob = {
  id: string;
  title: string;
  status: "queued" | "running" | "assembling" | "paused" | "completed";
  approved: boolean;
  aspectRatio: string;
  visualStyle: string;
  referenceImageUrl: string | null;
  targetDurationSec: number;
  totalScenes: number;
  completedScenes: number;
  progress: number;
  error: string | null;
  finalVideoPath: string | null;
  createdAt: string;
  updatedAt: string;
  scenes: CreativeSceneJob[];
};

const STORAGE_DIR =
  process.env.CREATIVE_JOBS_DIR?.trim() ||
  path.join(process.cwd(), "data", "creative-jobs");

const runningJobs = new Set<string>();
let activeCreativeJobId: string | null = null;
let shuttingDown = false;

const sleep = (ms: number) =>
  new Promise(resolve => setTimeout(resolve, ms));

async function ensureStorage() {
  await fs.mkdir(STORAGE_DIR, { recursive: true });
}

function jobPath(id: string) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) {
    throw new Error("Invalid creative job ID.");
  }

  return path.join(STORAGE_DIR, `${id}.json`);
}

async function saveJob(job: CreativeVideoJob) {
  await ensureStorage();

  job.updatedAt = new Date().toISOString();

  const destination = jobPath(job.id);
  const temporary = `${destination}.tmp`;

  await fs.writeFile(
    temporary,
    JSON.stringify(job, null, 2),
    "utf8"
  );

  await fs.rename(temporary, destination);
}

export async function getCreativeVideoJob(
  id: string
): Promise<CreativeVideoJob | null> {
  try {
    const contents = await fs.readFile(jobPath(id), "utf8");
    return JSON.parse(contents) as CreativeVideoJob;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }

    throw error;
  }
}

export async function listCreativeVideoJobs(): Promise<CreativeVideoJob[]> {
  await ensureStorage();
  const entries = await fs.readdir(STORAGE_DIR, { withFileTypes: true });
  const jobs = await Promise.all(
    entries
      .filter(
        (entry) =>
          entry.isFile() &&
          /^[a-f0-9-]{36}\.json$/i.test(entry.name)
      )
      .map((entry) => getCreativeVideoJob(entry.name.slice(0, -5)))
  );
  return jobs
    .filter((job): job is CreativeVideoJob => job !== null)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function isQueueFull(message: string) {
  return /queue.{0,30}full|full.{0,30}queue|provider.*capacity|currently at capacity|queue.{0,30}(busy|unavailable)/i.test(
    message
  );
}

export async function createCreativeVideoJob(
  storyboard: CreativeStoryboard,
  approved: boolean,
  referenceImageUrl?: string | null
): Promise<CreativeVideoJob> {
  if (approved !== true) {
    throw new Error("Explicit storyboard approval is required.");
  }

  if (
    !storyboard ||
    typeof storyboard.title !== "string" ||
    !Array.isArray(storyboard.scenes) ||
    storyboard.scenes.length === 0
  ) {
    throw new Error("A valid storyboard with scenes is required.");
  }

  const duration = Number(storyboard.targetDurationSec);

  if (
    !Number.isInteger(duration) ||
    duration < MIN_CREATIVE_DURATION_SEC ||
    duration > MAX_CREATIVE_DURATION_SEC
  ) {
    throw new Error(
      `Target duration must be between ${MIN_CREATIVE_DURATION_SEC} and ${MAX_CREATIVE_DURATION_SEC} seconds.`
    );
  }

  if (storyboard.scenes.length > 75) {
    throw new Error("A maximum of 75 scenes is supported.");
  }

  const supportedRatios = [
    "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"
  ];

  if (!supportedRatios.includes(storyboard.aspectRatio)) {
    throw new Error("Unsupported storyboard aspect ratio.");
  }

  const scenes: CreativeSceneJob[] = storyboard.scenes.map(
    (scene, index) => {
      const seconds = Number(scene.durationSec);

      if (
        !Number.isInteger(seconds) ||
        seconds < MIN_SCENE_DURATION_SEC ||
        seconds > MAX_SCENE_DURATION_SEC
      ) {
        throw new Error(
          `Scene ${index + 1} must have a duration between 4 and 12 seconds.`
        );
      }

      if (
        typeof scene.visualPrompt !== "string" ||
        !scene.visualPrompt.trim()
      ) {
        throw new Error(`Scene ${index + 1} needs a visual prompt.`);
      }

      return {
        sceneNumber: index + 1,
        title: String(scene.title || `Scene ${index + 1}`).slice(0, 120),
        action: String(scene.action || "").slice(0, 600),
        visualPrompt: scene.visualPrompt.trim().slice(0, 2000),
        camera: String(scene.camera || "").slice(0, 200),
        dialogue: String(scene.dialogue || "").slice(0, 500),
        durationSec: seconds,
        status: "pending",
        videoId: null,
        videoPath: null,
        error: null
      };
    }
  );

  const calculatedDuration = scenes.reduce(
    (sum, scene) => sum + scene.durationSec,
    0
  );

  if (calculatedDuration !== duration) {
    throw new Error(
      `Scene durations total ${calculatedDuration} seconds, but the storyboard target is ${duration} seconds.`
    );
  }

  const job: CreativeVideoJob = {
    id: randomUUID(),
    title: storyboard.title.slice(0, 120),
    status: "queued",
    approved: true,
    aspectRatio: storyboard.aspectRatio,
    visualStyle: String(storyboard.visualStyle || "").slice(0, 120),
    referenceImageUrl: referenceImageUrl || null,
    targetDurationSec: duration,
    totalScenes: scenes.length,
    completedScenes: 0,
    progress: 0,
    error: null,
    finalVideoPath: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    scenes
  };

  await saveJob(job);

  return job;
}

async function downloadCompletedClip(
  videoUrl: string,
  job: CreativeVideoJob,
  scene: CreativeSceneJob
) {
  const mediaUrl = new URL(videoUrl);

  if (
    mediaUrl.protocol !== "https:" ||
    mediaUrl.hostname !== "platform-outputs.agnes-ai.space"
  ) {
    throw new Error("Agnes returned an untrusted video URL.");
  }

  const response = await fetch(mediaUrl.toString(), {
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });

  if (!response.ok) {
    throw new Error(
      `Could not download scene ${scene.sceneNumber}. HTTP ${response.status}.`
    );
  }

  const directory = path.join(STORAGE_DIR, job.id);
  await fs.mkdir(directory, { recursive: true });

  const filename =
    `scene-${String(scene.sceneNumber).padStart(2, "0")}.mp4`;

  const destination = path.join(directory, filename);
  const temporary = `${destination}.tmp`;

  const maxBytes = 150 * 1024 * 1024;
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error(`Scene ${scene.sceneNumber} exceeds the 150 MB download limit.`);
  }
  if (!response.body) {
    throw new Error(`Scene ${scene.sceneNumber} returned an empty video.`);
  }

  const file = await fs.open(temporary, "w");
  let bytesWritten = 0;
  try {
    for await (const chunk of response.body) {
      const buffer = Buffer.from(chunk);
      bytesWritten += buffer.length;
      if (bytesWritten > maxBytes) {
        throw new Error(`Scene ${scene.sceneNumber} exceeds the 150 MB download limit.`);
      }
      await file.write(buffer);
    }

    if (bytesWritten === 0) {
      throw new Error(`Scene ${scene.sceneNumber} returned an empty video.`);
    }
    await file.sync();
  } catch (error) {
    await file.close();
    await fs.rm(temporary, { force: true });
    throw error;
  }
  await file.close();
  await fs.rename(temporary, destination);

  return destination;
}

function runBinary(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stderr = "";
    let stdout = "";
    let settled = false;
    const timeout = setTimeout(() => {
      child.kill();
      if (!settled) {
        settled = true;
        reject(new Error(`${path.basename(command)} timed out.`));
      }
    }, 20 * 60 * 1000);

    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = `${stderr}${chunk}`.slice(-8000);
    });
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout = `${stdout}${chunk}`.slice(-8000);
    });
    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(
        (error as NodeJS.ErrnoException).code === "ENOENT"
          ? new Error(
              `${path.basename(command)} was not found. Install FFmpeg and FFprobe, or configure FFMPEG_PATH and FFPROBE_PATH.`
            )
          : error
      );
    });
    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (code === 0) {
        resolve(stdout);
      } else {
        reject(
          new Error(
            `${path.basename(command)} exited with code ${code}: ${stderr.trim().slice(-1200)}`
          )
        );
      }
    });
  });
}

async function assembleFinalVideo(job: CreativeVideoJob): Promise<string> {
  const directory = path.join(STORAGE_DIR, job.id);
  const concatFile = path.join(directory, "concat.txt");
  const finalPath = path.join(directory, "final.mp4");
  const temporaryPath = path.join(directory, "final.tmp.mp4");

  if (job.scenes.some((scene) => !scene.videoPath)) {
    throw new Error("Cannot assemble the final video until every scene is downloaded.");
  }

  const concatEntries = job.scenes.map((scene) => {
    const clipPath = scene.videoPath!.replace(/\\/g, "/").replace(/'/g, "'\\''");
    return `file '${clipPath}'`;
  });

  await fs.writeFile(concatFile, `${concatEntries.join("\n")}\n`, "utf8");

  try {
    await runBinary(process.env.FFMPEG_PATH?.trim() || "ffmpeg", [
      "-y",
      "-f", "concat",
      "-safe", "0",
      "-i", concatFile,
      "-map", "0:v:0",
      "-map", "0:a?",
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", "23",
      "-vf", "tpad=stop_mode=clone:stop_duration=1",
      "-c:a", "aac",
      "-b:a", "128k",
      "-t", String(job.targetDurationSec),
      "-movflags", "+faststart",
      temporaryPath,
    ]);

    const probeOutput = await runBinary(
      process.env.FFPROBE_PATH?.trim() || "ffprobe",
      [
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        temporaryPath,
      ]
    );
    const actualDuration = Number(probeOutput.trim());
    if (!Number.isFinite(actualDuration) || actualDuration < job.targetDurationSec) {
      throw new Error(
        `Assembled video is ${Number.isFinite(actualDuration) ? actualDuration.toFixed(2) : "invalid"} seconds; at least ${job.targetDurationSec} seconds are required.`
      );
    }

    await fs.rename(temporaryPath, finalPath);
    return finalPath;
  } catch (error) {
    await fs.rm(temporaryPath, { force: true });
    throw error;
  } finally {
    await fs.rm(concatFile, { force: true });
  }
}

async function processJob(id: string) {
  if (runningJobs.has(id)) return;

  // Only one creative job may use Agnes at a time.
  if (activeCreativeJobId !== null) {
    const waitingJob = await getCreativeVideoJob(id);

    if (waitingJob && waitingJob.status !== "completed") {
      waitingJob.status = "queued";
      waitingJob.error =
        `Waiting for creative job ${activeCreativeJobId} to finish. Resume this job manually afterward.`;
      await saveJob(waitingJob);
    }

    return;
  }

  // Set synchronously before the first generation-related await.
  activeCreativeJobId = id;
  runningJobs.add(id);

  try {
    const job = await getCreativeVideoJob(id);

    if (!job || !job.approved) return;

    job.status = "running";
    job.error = null;
    await saveJob(job);

    for (const scene of job.scenes) {
      if (scene.status === "completed") {
        continue;
      }

      if (shuttingDown) {
        job.status = "paused";
        job.error = "Server is shutting down. Resume this job after it restarts.";
        await saveJob(job);
        return;
      }

      scene.error = null;

      try {
        if (!scene.videoId) {
          scene.status = "generating";
          await saveJob(job);

          const prompt = [
            `VIDEO TITLE: ${job.title}`,
            `SUBJECT AND STORY: ${scene.action}`,
            `VISUAL STYLE: ${job.visualStyle}`,
            `SCENE ${scene.sceneNumber} OF ${job.totalScenes}`,
            `VISUAL PROMPT: ${scene.visualPrompt}`,
            `CAMERA: ${scene.camera}`,
            job.referenceImageUrl
              ? "IMAGE REFERENCE: Use <Picture 1> as the visual identity for the main character. Preserve their appearance, face, hair and clothing throughout this scene."
              : "",
            scene.dialogue
              ? `SPOKEN DIALOGUE: ${scene.dialogue}`
              : "",
            "CONTINUITY: Preserve the established appearance of the characters, objects, clothing, environment and lighting. This scene belongs to one continuous video.",
            "Do not add subtitles, captions, watermarks or unrelated text."
          ]
            .filter(Boolean)
            .join("\n")
            .slice(0, 2000);

          const submitted = await createAgnesVideo({
            prompt,
            seconds: scene.durationSec,
            aspectRatio: job.aspectRatio,
            referenceImageUrl: job.referenceImageUrl,
          });

          scene.videoId = submitted.videoId;
          scene.status = "generating";
          await saveJob(job);
        }

        let completedVideoUrl: string | null = null;

        // Poll the existing provider job. If interrupted, the saved videoId
        // allows a later resume to continue checking the same provider job.
        for (let attempt = 0; attempt < 40; attempt++) {
          if (shuttingDown) {
            throw new Error(
              "Server is shutting down. Resume this job after it restarts."
            );
          }
          const result = await getAgnesVideo(scene.videoId);

          if (
            ["completed", "success", "succeeded"].includes(result.status)
          ) {
            completedVideoUrl = result.videoUrl;
            break;
          }

          if (
            ["failed", "error", "cancelled", "canceled"].includes(result.status)
          ) {
            throw new Error(
              result.error || `Agnes scene ${scene.sceneNumber} failed.`
            );
          }

          await sleep(10000);
        }

        if (!completedVideoUrl) {
          throw new Error(
            `Scene ${scene.sceneNumber} is still processing. Resume later to check the same provider job.`
          );
        }

        scene.videoPath = await downloadCompletedClip(
          completedVideoUrl,
          job,
          scene
        );

        scene.status = "completed";
        scene.error = null;

        job.completedScenes = job.scenes.filter(
          item => item.status === "completed"
        ).length;

        job.progress = Math.min(
          99,
          Math.round((job.completedScenes / job.totalScenes) * 100)
        );

        await saveJob(job);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown scene error.";

        scene.error = message;
        job.error = message;

        // Pause instead of automatic retries. A stored provider ID is
        // retained so resume checks the same job rather than resubmitting it.
        job.status = "paused";
        await saveJob(job);

        console.error(
          `[Creative job ${job.id}] Paused at scene ${scene.sceneNumber}: ${message}`
        );

        return;
      }
    }

    job.completedScenes = job.scenes.filter(
      scene => scene.status === "completed"
    ).length;

    job.status = "assembling";
    job.progress = 99;
    job.error = null;
    await saveJob(job);

    try {
      job.finalVideoPath = await assembleFinalVideo(job);
    } catch (error) {
      job.status = "paused";
      job.error =
        error instanceof Error ? error.message : "Final video assembly failed.";
      await saveJob(job);
      return;
    }

    job.progress = 100;
    job.status = "completed";
    job.error = null;
    await saveJob(job);
  } catch (error) {
    console.error(`[Creative job ${id}]`, error);
  } finally {
    runningJobs.delete(id);

    if (activeCreativeJobId === id) {
      activeCreativeJobId = null;
    }
  }
}

export function startCreativeVideoJob(id: string) {
  if (shuttingDown) return;
  void processJob(id);
}

export async function beginCreativeJobShutdown(): Promise<void> {
  shuttingDown = true;
  const jobId = activeCreativeJobId;
  if (!jobId) return;

  const job = await getCreativeVideoJob(jobId);
  if (!job || job.status === "completed" || job.status === "paused") return;
  job.status = "paused";
  job.error = "Server is shutting down. Resume this job after it restarts.";
  await saveJob(job);
}

export async function resumeCreativeVideoJob(
  id: string
): Promise<CreativeVideoJob | null> {
  const job = await getCreativeVideoJob(id);

  if (!job) return null;

  // "running" may be stale after a server restart.
  if (!["paused", "queued", "running", "assembling"].includes(job.status)) {
    throw new Error(
      "Only paused, queued or interrupted creative jobs can be resumed."
    );
  }

  if (runningJobs.has(id)) return job;

  job.status = "queued";
  job.error = null;

  const currentScene = job.scenes.find(
    scene => scene.status !== "completed"
  );

  if (currentScene) currentScene.error = null;

  await saveJob(job);

  // If another job owns the Agnes lock, this job remains queued.
  startCreativeVideoJob(id);

  return await getCreativeVideoJob(id);
}
