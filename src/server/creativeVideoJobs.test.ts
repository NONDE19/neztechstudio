import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildSceneDurations } from "./videoDuration.ts";

test("accepts and persists an assembled three-minute storyboard", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "reelforge-creative-"));
  const originalDirectory = process.env.CREATIVE_JOBS_DIR;

  try {
    process.env.CREATIVE_JOBS_DIR = directory;
    const { createCreativeVideoJob, getCreativeVideoJob } = await import(
      "./creativeVideoJobs.ts"
    );
    const durations = buildSceneDurations(180);
    const storyboard = {
      title: "Three minute test",
      subject: "A test story",
      visualStyle: "Cinematic",
      aspectRatio: "16:9",
      targetDurationSec: 180,
      totalDurationSec: 180,
      sceneCount: durations.length,
      scenes: durations.map((durationSec, index) => ({
        sceneNumber: index + 1,
        title: `Scene ${index + 1}`,
        action: "Continue the story",
        visualPrompt: "A consistent cinematic test scene",
        camera: "Slow pan",
        dialogue: "",
        durationSec,
      })),
    };

    const referenceImageUrl =
      "https://studio.example.com/media/video-reference/0123456789abcdef";
    const job = await createCreativeVideoJob(
      storyboard,
      true,
      referenceImageUrl
    );
    const persisted = await getCreativeVideoJob(job.id);

    assert.equal(job.totalScenes, 15);
    assert.equal(job.targetDurationSec, 180);
    assert.equal(persisted?.referenceImageUrl, referenceImageUrl);
    assert.equal(
      persisted?.scenes.reduce((sum, scene) => sum + scene.durationSec, 0),
      180
    );
    assert.equal(persisted?.status, "queued");
    assert.equal(persisted?.finalVideoPath, null);
  } finally {
    if (originalDirectory === undefined) delete process.env.CREATIVE_JOBS_DIR;
    else process.env.CREATIVE_JOBS_DIR = originalDirectory;
    await rm(directory, { recursive: true, force: true });
  }
});
