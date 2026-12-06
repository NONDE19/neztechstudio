import "dotenv/config";
import express from "express";
import path from "node:path";
import {
  clearSessionCookie,
  createSession,
  getRequestSessionId,
  hasValidSession,
  requireSameOrigin,
  requireSession,
  revokeSession,
  setSessionCookie,
  validateAuthPassword,
  verifyPassword,
} from "./src/server/auth.ts";
import { closeDatabase, getDatabase } from "./src/server/database.ts";
import { createRateLimiter } from "./src/server/rateLimit.ts";
import {
  MAX_CREATIVE_DURATION_SEC,
  MIN_CREATIVE_DURATION_SEC,
} from "./src/server/videoDuration.ts";
import { createServer as createViteServer } from "vite";
import {
  generateStoryboardWithGemini,
  generateVoiceoverWithGeminiTTS,
  regenerateSingleSceneWithGemini,
  runVisionQAWithGemini,
} from "./src/server/gemini.ts";
import { createAgnesVideo, getAgnesVideo } from "./src/server/agnesVideo.ts";
import {
  cleanupExpiredVideoReferenceImages,
  createVideoReferenceImageUrl,
  getVideoReferenceImage,
} from "./src/server/videoReferenceImages.ts";
import { createCreativeStoryboard } from "./src/server/creativeStoryboard.ts";
import {
  createCreativeVideoJob,
  beginCreativeJobShutdown,
  getCreativeVideoJob,
  listCreativeVideoJobs,
  resumeCreativeVideoJob,
  startCreativeVideoJob,
  type CreativeVideoJob,
} from "./src/server/creativeVideoJobs.ts";
import {
  deleteJob,
  enqueueRenderJob,
  failInterruptedJobs,
  getJob,
  listJobs,
  retryJob,
} from "./src/server/jobQueue.ts";
import type {
  AdAngle,
  AspectRatio,
  StoryboardPlan,
  StoryboardScene,
  VoiceName,
} from "./src/types.ts";

const VALID_ANGLES = new Set<AdAngle>([
  "ugc_hook",
  "luxury_studio",
  "problem_solution",
]);
const VALID_RATIOS = new Set<AspectRatio>(["9:16", "1:1", "16:9"]);
const VALID_VOICES = new Set<VoiceName>([
  "Kore",
  "Puck",
  "Fenrir",
  "Zephyr",
  "Charon",
]);

function toPublicCreativeVideoJob(job: CreativeVideoJob) {
  const { finalVideoPath, referenceImageUrl, scenes, ...publicJob } = job;
  return {
    ...publicJob,
    finalVideoReady: Boolean(finalVideoPath),
    scenes: scenes.map(({ videoPath: _videoPath, ...scene }) => scene),
  };
}

function getErrorStatus(err: unknown): { status: number; message: string } {
  const e = err as { statusCode?: number; status?: number; message?: string };
  const message = e?.message || "Unexpected server error";
  if (typeof e?.statusCode === "number") {
    return { status: e.statusCode, message };
  }
  if (typeof e?.status === "number") {
    return { status: e.status, message };
  }
  if (message.includes("RESOURCE_EXHAUSTED") || message.includes("429")) {
    return {
      status: 429,
      message:
        "Gemini free-tier rate limit reached. Wait a few seconds and retry, or enable a billing-linked key in Settings > Secrets.",
    };
  }
  if (
    message.includes("API_KEY_INVALID") ||
    message.includes("PERMISSION_DENIED")
  ) {
    return {
      status: 403,
      message:
        "Gemini API key was rejected. Please verify your key in Settings > Secrets.",
    };
  }
  return { status: 500, message };
}

async function startServer(): Promise<void> {
  const authPassword = process.env.AUTH_PASSWORD;
  validateAuthPassword(authPassword);
  failInterruptedJobs();
  await cleanupExpiredVideoReferenceImages();

  const app = express();
  app.use(express.json({ limit: "10mb" }));

  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.once("finish", () => {
      console.log(
        JSON.stringify({
          level: "info",
          event: "http_request",
          method: req.method,
          path: req.path.startsWith("/media/video-reference/")
            ? "/media/video-reference/:token"
            : req.path,
          status: res.statusCode,
          durationMs: Date.now() - startedAt,
        })
      );
    });
    next();
  });

  app.get("/api/health", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      getDatabase().prepare("SELECT 1").get();
      res.json({ ok: true, ready: true });
    } catch (error) {
      console.error(
        JSON.stringify({
          level: "error",
          event: "readiness_check_failed",
          message: error instanceof Error ? error.message : "Database unavailable",
        })
      );
      res.status(503).json({ ok: false, ready: false });
    }
  });

  const referenceImageRateLimiter = createRateLimiter({
    maxRequests: 120,
    windowMs: 15 * 60 * 1000,
    eventName: "video_reference_image",
  });
  app.get(
    "/media/video-reference/:token",
    referenceImageRateLimiter,
    async (req, res) => {
      try {
        const image = await getVideoReferenceImage(req.params.token);
        if (!image) {
          res.status(404).end();
          return;
        }

        res.setHeader("Content-Type", image.mimeType);
        res.setHeader("Content-Length", image.bytes.length);
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.status(200).send(image.bytes);
      } catch (error) {
        console.error(
          JSON.stringify({
            level: "error",
            event: "video_reference_image_failed",
            message:
              error instanceof Error ? error.message : "Image unavailable.",
          })
        );
        res.status(500).end();
      }
    }
  );

  const loginRateLimiter = createRateLimiter({
    maxRequests: 10,
    windowMs: 15 * 60 * 1000,
    eventName: "login",
  });
  app.post("/api/login", loginRateLimiter, (req, res) => {
    const password =
      typeof req.body?.password === "string" ? req.body.password : "";
    if (!password || password.length > 256 || !verifyPassword(password, authPassword)) {
      res.status(401).json({ error: "Invalid password." });
      return;
    }

    setSessionCookie(req, res, createSession());
    res.setHeader("Cache-Control", "no-store");
    res.json({ authenticated: true });
  });

  app.get("/api/session", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ authenticated: hasValidSession(req) });
  });

  app.post("/api/logout", requireSession, requireSameOrigin, (req, res) => {
    revokeSession(getRequestSessionId(req));
    clearSessionCookie(req, res);
    res.json({ authenticated: false });
  });

  app.use("/api", requireSession);
  app.use("/api", requireSameOrigin);
  app.use(
    "/api",
    createRateLimiter({
      maxRequests: 2000,
      windowMs: 15 * 60 * 1000,
      eventName: "api",
    })
  );
  const expensiveApiRateLimiter = createRateLimiter({
    maxRequests: 20,
    windowMs: 15 * 60 * 1000,
    eventName: "generation",
  });
  app.use("/api", (req, res, next) => {
    const isGenerationRequest =
      req.method === "POST" &&
      ([
        "/creative-storyboard",
        "/creative-video-jobs",
        "/storyboard",
        "/storyboard/scene",
        "/qa",
        "/tts",
        "/animal-video",
      ].includes(req.path) ||
        req.path.startsWith("/creative-video-jobs/") &&
          req.path.endsWith("/resume") ||
        req.path === "/jobs" ||
        req.path.endsWith("/retry"));

    if (isGenerationRequest) {
      expensiveApiRateLimiter(req, res, next);
      return;
    }
    next();
  });

  app.get("/api/creative-video-jobs", async (_req, res) => {
    try {
      const jobs = await listCreativeVideoJobs();
      res.json({ jobs: jobs.map(toPublicCreativeVideoJob) });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not list creative video jobs.";
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/creative-storyboard", async (req, res) => {
    try {
      const body = req.body ?? {};

      const prompt =
        typeof body.prompt === "string"
          ? body.prompt.trim().slice(0, 4000)
          : "";

      const durationSec = Number(body.durationSec ?? MIN_CREATIVE_DURATION_SEC);

      const visualStyle =
        typeof body.visualStyle === "string"
          ? body.visualStyle.trim().slice(0, 120)
          : "Follow the description";

      const aspectRatio =
        typeof body.aspectRatio === "string"
          ? body.aspectRatio
          : "9:16";

      if (!prompt) {
        res.status(400).json({
          error: "Please describe the video you want to create.",
        });
        return;
      }

      if (
        !Number.isFinite(durationSec) ||
        durationSec < MIN_CREATIVE_DURATION_SEC ||
        durationSec > MAX_CREATIVE_DURATION_SEC
      ) {
        res.status(400).json({
          error: `Video duration must be between ${MIN_CREATIVE_DURATION_SEC} and ${MAX_CREATIVE_DURATION_SEC} seconds.`,
        });
        return;
      }

      const storyboard = await createCreativeStoryboard({
        prompt,
        durationSec,
        visualStyle,
        aspectRatio,
      });

      res.json({ storyboard });
    } catch (err) {
      const error = err as {
        name?: string;
        message?: string;
        status?: number;
        statusCode?: number;
        code?: string;
      };

      console.error("[creative-storyboard] Request failed:", {
        name: error?.name,
        message: error?.message,
        status: error?.status,
        statusCode: error?.statusCode,
        code: error?.code,
      });

      const { status, message } = getErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });
  app.post("/api/creative-video-jobs", async (req, res) => {
    try {
      const body = req.body ?? {};

      if (body.approved !== true) {
        res.status(400).json({
          error: "Explicit storyboard approval is required before video generation."
        });
        return;
      }

      if (
        body.referenceImageDataUrl != null &&
        typeof body.referenceImageDataUrl !== "string"
      ) {
        res.status(400).json({ error: "Reference image data is invalid." });
        return;
      }

      const referenceImageUrl =
        typeof body.referenceImageDataUrl === "string"
          ? await createVideoReferenceImageUrl(body.referenceImageDataUrl)
          : null;
      const job = await createCreativeVideoJob(
        body.storyboard,
        body.approved,
        referenceImageUrl
      );

      startCreativeVideoJob(job.id);

      res.status(202).json({ job: toPublicCreativeVideoJob(job) });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not create creative video job.";

      res.status(400).json({ error: message });
    }
  });

  app.get("/api/creative-video-jobs/:id", async (req, res) => {
    try {
      const job = await getCreativeVideoJob(req.params.id);

      if (!job) {
        res.status(404).json({ error: "Creative video job not found." });
        return;
      }

      res.json({ job: toPublicCreativeVideoJob(job) });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not retrieve creative video job.";

      res.status(500).json({ error: message });
    }
  });

  app.post("/api/creative-video-jobs/:id/resume", async (req, res) => {
    try {
      const job = await resumeCreativeVideoJob(req.params.id);

      if (!job) {
        res.status(404).json({ error: "Creative video job not found." });
        return;
      }

      res.status(202).json({ job: toPublicCreativeVideoJob(job) });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not resume creative video job.";

      res.status(409).json({ error: message });
    }
  });
  app.post("/api/animal-video", async (req, res) => {
    try {
      const body = req.body ?? {};
      const prompt =
        typeof body.prompt === "string" ? body.prompt.trim().slice(0, 2000) : "";
      const seconds = Number(body.seconds ?? 5);
      const aspectRatio =
        typeof body.aspectRatio === "string" ? body.aspectRatio : "16:9";

      if (
        body.referenceImageDataUrl != null &&
        typeof body.referenceImageDataUrl !== "string"
      ) {
        res.status(400).json({ error: "Reference image data is invalid." });
        return;
      }

      if (!prompt) {
        res.status(400).json({ error: "Please provide a video prompt." });
        return;
      }

      if (!Number.isFinite(seconds) || seconds < 4 || seconds > 12) {
        res.status(400).json({ error: "Video duration must be between 4 and 12 seconds." });
        return;
      }

      if (!["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"].includes(aspectRatio)) {
        res.status(400).json({ error: "Unsupported aspect ratio." });
        return;
      }

      const referenceImageUrl =
        typeof body.referenceImageDataUrl === "string"
          ? await createVideoReferenceImageUrl(body.referenceImageDataUrl)
          : null;
      const job = await createAgnesVideo({
        prompt,
        seconds,
        aspectRatio,
        referenceImageUrl,
      });
      res.json(job);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Video submission failed.";
      const queueFull = /queue.{0,30}full|full.{0,30}queue|queue.{0,30}(busy|unavailable|capacity)/i.test(message);

      if (queueFull) {
        res.status(503).json({
          error: message,
          code: "PROVIDER_QUEUE_FULL",
          friendlyMessage: "The video provider is currently at capacity. Your prompt and settings are preserved. Please wait a little before retrying."
        });
        return;
      }

      const statusCode = (err as { statusCode?: number })?.statusCode;
      res.status(statusCode === 400 ? 400 : 500).json({ error: message });
    }
  });

  app.get("/api/animal-video/:id", async (req, res) => {
    try {
      const videoId = String(req.params.id || "").trim();

      if (!videoId || videoId.length > 200) {
        res.status(400).json({ error: "Invalid video ID." });
        return;
      }

      const result = await getAgnesVideo(videoId);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not check video status.";
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/animal-video/:id/:action(stream|download)", async (req, res) => {
    try {
      const videoId = String(req.params.id || "").trim();

      if (!videoId || videoId.length > 200) {
        res.status(400).json({ error: "Invalid video ID." });
        return;
      }

      const result = await getAgnesVideo(videoId);

      if (result.status !== "completed" || !result.videoUrl) {
        res.status(409).json({ error: "Video is not ready yet." });
        return;
      }

      const mediaUrl = new URL(result.videoUrl);

      if (
        mediaUrl.protocol !== "https:" ||
        mediaUrl.hostname !== "platform-outputs.agnes-ai.space"
      ) {
        res.status(502).json({ error: "Agnes returned an untrusted video URL." });
        return;
      }

      const upstream = await fetch(mediaUrl.toString());

      if (!upstream.ok) {
        res.status(502).json({ error: "Could not retrieve the generated video." });
        return;
      }

      const videoBuffer = Buffer.from(await upstream.arrayBuffer());

      res.setHeader("Content-Type", "video/mp4");
      res.setHeader("Content-Length", videoBuffer.length);
      res.setHeader("Cache-Control", "no-store");

      if (req.params.action === "download") {
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="animal-video-${videoId.replace(/[^a-zA-Z0-9_-]/g, "")}.mp4"`
        );
      }

      res.send(videoBuffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not retrieve the video.";
      res.status(500).json({ error: message });
    }
  });
  app.post("/api/storyboard", async (req, res) => {
    try {
      const body = req.body ?? {};
      const productName =
        typeof body.productName === "string"
          ? body.productName.trim().slice(0, 80)
          : "";
      if (!productName) {
        res.status(400).json({ error: "productName is required." });
        return;
      }

      const productDescription =
        typeof body.productDescription === "string"
          ? body.productDescription.trim().slice(0, 500)
          : "";
      const offerBadge =
        typeof body.offerBadge === "string"
          ? body.offerBadge.trim().slice(0, 40)
          : "LIMITED OFFER";
      const adAngle: AdAngle = VALID_ANGLES.has(body.adAngle)
        ? body.adAngle
        : "ugc_hook";
      const aspectRatio: AspectRatio = VALID_RATIOS.has(body.aspectRatio)
        ? body.aspectRatio
        : "9:16";
      const imageDataUrl =
        typeof body.imageDataUrl === "string" ? body.imageDataUrl : null;

      const storyboard = await generateStoryboardWithGemini({
        productName,
        productDescription,
        offerBadge,
        adAngle,
        aspectRatio,
        imageDataUrl,
      });

      res.json({ storyboard });
    } catch (err) {
      const { status, message } = getErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });


  app.post("/api/storyboard/scene", async (req, res) => {
    try {
      const body = req.body ?? {};
      const productName =
        typeof body.productName === "string"
          ? body.productName.trim().slice(0, 80)
          : "";
      const adAngle: AdAngle = VALID_ANGLES.has(body.adAngle)
        ? body.adAngle
        : "ugc_hook";
      const scene = body.scene as StoryboardScene | undefined;
      const allScenes = Array.isArray(body.allScenes)
        ? (body.allScenes as StoryboardScene[])
        : [];

      if (!productName || !scene || typeof scene.id !== "string") {
        res.status(400).json({ error: "Invalid scene rewrite payload." });
        return;
      }

      const updatedScene = await regenerateSingleSceneWithGemini({
        productName,
        adAngle,
        scene,
        allScenes,
      });

      res.json({ scene: updatedScene });
    } catch (err) {
      const { status, message } = getErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  app.post("/api/qa", async (req, res) => {
    try {
      const body = req.body ?? {};
      const storyboard = body.storyboard as StoryboardPlan | undefined;
      const aspectRatio: AspectRatio = VALID_RATIOS.has(body.aspectRatio)
        ? body.aspectRatio
        : "9:16";
      const imageDataUrl =
        typeof body.imageDataUrl === "string" ? body.imageDataUrl : null;

      if (!storyboard || !Array.isArray(storyboard.scenes)) {
        res.status(400).json({ error: "Valid storyboard object is required." });
        return;
      }

      const qa = await runVisionQAWithGemini({
        storyboard,
        aspectRatio,
        imageDataUrl,
      });

      res.json({ qa });
    } catch (err) {
      const { status, message } = getErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  app.post("/api/tts", async (req, res) => {
    try {
      const body = req.body ?? {};
      const script =
        typeof body.script === "string" ? body.script.trim().slice(0, 1500) : "";
      const voiceName: VoiceName = VALID_VOICES.has(body.voiceName)
        ? body.voiceName
        : "Kore";
      const styleHint =
        typeof body.styleHint === "string"
          ? body.styleHint.trim().slice(0, 160)
          : undefined;

      const result = await generateVoiceoverWithGeminiTTS({
        script,
        voiceName,
        styleHint,
      });

      res.json(result);
    } catch (err) {
      const { status, message } = getErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  app.get("/api/jobs", (_req, res) => {
    res.json({ jobs: listJobs() });
  });

  app.get("/api/jobs/:id", (req, res) => {
    const job = getJob(req.params.id);
    if (!job) {
      res.status(404).json({ error: "Job not found." });
      return;
    }
    res.json({ job });
  });

  app.get("/api/creative-video-jobs/:id/download", async (req, res) => {
    try {
      const job = await getCreativeVideoJob(req.params.id);
      if (!job) {
        res.status(404).json({ error: "Creative video job not found." });
        return;
      }
      if (job.status !== "completed" || !job.finalVideoPath) {
        res.status(409).json({ error: "The assembled video is not ready yet." });
        return;
      }

      res.download(job.finalVideoPath, `creative-video-${job.id}.mp4`, (error) => {
        if (error && !res.headersSent) {
          res.status(500).json({ error: "Could not download the assembled video." });
        }
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not download the assembled video.";
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/jobs", (req, res) => {
    const body = req.body ?? {};
    const storyboard = body.storyboard as StoryboardPlan | undefined;
    if (
      !storyboard ||
      typeof storyboard.productName !== "string" ||
      !Array.isArray(storyboard.scenes) ||
      storyboard.scenes.length === 0
    ) {
      res.status(400).json({ error: "Valid storyboard is required." });
      return;
    }

    const aspectRatio: AspectRatio = VALID_RATIOS.has(body.aspectRatio)
      ? body.aspectRatio
      : "9:16";
    const adAngle: AdAngle = VALID_ANGLES.has(body.adAngle)
      ? body.adAngle
      : "ugc_hook";
    const voiceName: VoiceName = VALID_VOICES.has(body.voiceName)
      ? body.voiceName
      : "Kore";
    const costTier =
      body.costTier === "hybrid_hook" ? "hybrid_hook" : "free_stack";
    const synthesizeTts = body.synthesizeTts !== false;

    const job = enqueueRenderJob({
      storyboard,
      aspectRatio,
      adAngle,
      voiceName,
      costTier,
      synthesizeTts,
    });

    res.status(201).json({ job });
  });

  app.post("/api/jobs/:id/retry", (req, res) => {
    const synthesizeTts = req.body?.synthesizeTts !== false;
    const job = retryJob(req.params.id, synthesizeTts);
    if (!job) {
      res.status(404).json({ error: "Job not found." });
      return;
    }
    res.json({ job });
  });

  app.delete("/api/jobs/:id", (req, res) => {
    const removed = deleteJob(req.params.id);
    if (!removed) {
      res.status(404).json({ error: "Job not found." });
      return;
    }
    res.json({ ok: true });
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(
      JSON.stringify({
        level: "info",
        event: "server_started",
        port,
        environment: process.env.NODE_ENV || "development",
      })
    );
  });

  const shutdown = () => {
    void beginCreativeJobShutdown().catch((error: unknown) => {
      console.error(
        JSON.stringify({
          level: "error",
          event: "creative_job_shutdown_failed",
          message: error instanceof Error ? error.message : "Unknown shutdown error.",
        })
      );
    });
    server.close(() => {
      console.log(JSON.stringify({ level: "info", event: "http_server_closed" }));
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  process.once("exit", closeDatabase);
}

startServer().catch((err) => {
  console.error("Failed to start ReelForge server:", err);
  process.exit(1);
});







