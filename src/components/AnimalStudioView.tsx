import { useEffect, useState } from "react";
import {
  Download,
  Loader2,
  Sparkles,
  Video,
  MessageSquare,
  RefreshCw
} from "lucide-react";
import { fileToDataUrl } from "../lib/imageUtils.ts";


type CreativeScene = {
  sceneNumber: number;
  title: string;
  action: string;
  visualPrompt: string;
  camera: string;
  dialogue: string;
  durationSec: number;
};

type CreativeStoryboard = {
  title: string;
  subject: string;
  visualStyle: string;
  aspectRatio: string;
  targetDurationSec: number;
  totalDurationSec: number;
  sceneCount: number;
  scenes: CreativeScene[];
};

type CreativeVideoSceneJob = CreativeScene & {
  status: "pending" | "generating" | "completed";
  videoId: string | null;
  error: string | null;
};

type CreativeVideoJob = {
  id: string;
  title: string;
  status: "queued" | "running" | "assembling" | "paused" | "completed";
  approved: boolean;
  aspectRatio: string;
  visualStyle: string;
  targetDurationSec: number;
  totalScenes: number;
  completedScenes: number;
  progress: number;
  error: string | null;
  finalVideoReady: boolean;
  createdAt: string;
  updatedAt: string;
  scenes: CreativeVideoSceneJob[];
};
const wait = (ms: number) =>
  new Promise(resolve => setTimeout(resolve, ms));
const MAX_REFERENCE_IMAGE_SIZE = 4 * 1024 * 1024;

const styles = [
  "Follow my description",
  "Cinematic realism",
  "3D animated",
  "Anime",
  "Funny viral social video",
  "Wildlife documentary",
  "Fantasy",
  "Professional commercial"
];

export function AnimalStudioView() {
  const [prompt, setPrompt] = useState("");
  const [referenceImage, setReferenceImage] = useState<{
    dataUrl: string;
    fileName: string;
  } | null>(null);
  const [referenceImageError, setReferenceImageError] = useState("");
  const [dialogue, setDialogue] = useState("");
  const [style, setStyle] = useState(styles[0]);
  const [seconds, setSeconds] = useState(4);
  const [aspectRatio, setAspectRatio] = useState("9:16");

  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState("");
  const [queueFull, setQueueFull] = useState(false);
  const [videoStatus, setVideoStatus] = useState("");
  const [videoProgress, setVideoProgress] = useState(0);

  const [jobId, setJobId] = useState("");
  const [activeVideoId, setActiveVideoId] = useState("");
  const [storyboardDuration, setStoryboardDuration] = useState(180);
  const [storyboard, setStoryboard] = useState<CreativeStoryboard | null>(null);
  const [storyboardLoading, setStoryboardLoading] = useState(false);
  const [storyboardError, setStoryboardError] = useState("");
  const [storyboardApproved, setStoryboardApproved] = useState(false);

  const [creativeVideoJob, setCreativeVideoJob] =
    useState<CreativeVideoJob | null>(null);
  const [creativeJobLoading, setCreativeJobLoading] = useState(false);
  const [creativeJobError, setCreativeJobError] = useState("");
  const [confirmCreativeGeneration, setConfirmCreativeGeneration] =
    useState(false);

  async function handleReferenceImageChange(file: File | undefined) {
    if (!file) return;

    setReferenceImageError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setReferenceImageError("Choose a JPEG, PNG, or WebP image.");
      return;
    }

    if (file.size > MAX_REFERENCE_IMAGE_SIZE) {
      setReferenceImageError("Reference images must be 4 MB or smaller.");
      return;
    }

    try {
      setReferenceImage({
        dataUrl: await fileToDataUrl(file),
        fileName: file.name,
      });
    } catch (error) {
      setReferenceImageError(
        error instanceof Error ? error.message : "Could not read the image."
      );
    }
  }

  useEffect(() => {
    let active = true;
    void fetch("/api/creative-video-jobs")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Could not restore saved video jobs.");
        }
        if (active && Array.isArray(data.jobs) && data.jobs[0]) {
          setCreativeVideoJob(data.jobs[0] as CreativeVideoJob);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setCreativeJobError(
            error instanceof Error ? error.message : "Could not restore saved video jobs."
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function monitorJob(id: string) {
    for (let attempt = 0; attempt < 40; attempt++) {
      await wait(10000);

      try {
        const response = await fetch(
          `/api/animal-video/${encodeURIComponent(id)}`
        );

        if (!response.ok) {
          setVideoStatus("Provider temporarily unavailable. Retrying...");
          continue;
        }

        const data = await response.json();
        const status = String(data.status || "processing").toLowerCase();

        setVideoStatus(
          status === "in_progress" ? "Generating video..." : status
        );

        setVideoProgress(
          Math.min(100, Math.max(0, Number(data.progress ?? 0)))
        );

        if (status === "completed" && data.videoUrl) {
          setActiveVideoId(id);
          setVideoProgress(100);
          setVideoStatus("Completed");
          setVideoError("");
          return true;
        }

        if (status === "failed" || status === "error") {
          throw new Error(
            data.error || "The video provider reported a failure."
          );
        }
      } catch (error) {
        if (
          error instanceof Error &&
          error.message !== "Failed to fetch" &&
          error.message !== "NetworkError when attempting to fetch resource."
        ) {
          throw error;
        }

        setVideoStatus("Connection issue. Retrying...");
      }
    }

    setVideoStatus("Still processing");
    setVideoError(
      "The job has not completed yet. Your previous video is preserved. You can check this job again without generating another video."
    );
    return false;
  }

  async function generateVideo() {
    if (videoLoading) return;

    if (!prompt.trim()) {
      setVideoError("Please describe the video you want to create.");
      return;
    }

    setVideoLoading(true);
    setVideoError("");
    setQueueFull(false);
    setVideoProgress(0);
    setVideoStatus("Submitting your video request...");

    try {
      let finalPrompt = prompt.trim();

      if (referenceImage) {
        finalPrompt =
          `Use <Picture 1> as the visual reference for the main character. Preserve their identity and appearance.\n${finalPrompt}`;
      }

      if (style !== "Follow my description") {
        finalPrompt += ` Visual style: ${style}.`;
      }

      if (dialogue.trim()) {
        finalPrompt +=
          ` Spoken dialogue: The character says exactly: "${dialogue.trim()}".` +
          " Include audible natural speech and synchronize the visible mouth movements with the spoken words. Do not paraphrase the dialogue.";
      }

      finalPrompt +=
        " Create coherent, natural motion, consistent character appearance, " +
        "clear subject visibility, suitable camera movement and professional composition.";

      const response = await fetch("/api/animal-video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: finalPrompt,
          seconds,
          aspectRatio,
          referenceImageDataUrl: referenceImage?.dataUrl,
        })
      });

      const responseText = await response.text();

      let data: { error?: string; videoId?: string };

      try {
        data = responseText.trim()
          ? JSON.parse(responseText)
          : {};
      } catch {
        throw new Error(
          `Server returned invalid JSON (HTTP ${response.status}). Response: ${responseText.slice(0, 300) || "(empty response)"}`
        );
      }

      if (!response.ok) {
        throw new Error(
          data.error ||
          `Could not submit the video generation request. HTTP ${response.status}. Server response: ${responseText.slice(0, 500) || "(empty response)"}`
        );
      }

      if (!data.videoId) {
        throw new Error("The provider did not return a video job ID.");
      }

      setJobId(data.videoId);
      setVideoStatus("Video queued");

      await monitorJob(data.videoId);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Video generation failed.";

      const isQueueFull =
        /queue.{0,30}full|full.{0,30}queue|provider.*capacity|currently at capacity/i.test(message);

      setQueueFull(isQueueFull);
      setVideoStatus(isQueueFull ? "Provider queue full" : "Generation failed");

      setVideoError(
        isQueueFull
          ? `Agnes video queue is currently full. Your prompt and settings have been preserved. Wait a little, then use Retry Video Generation. Provider detail: ${message}`
          : message
      );
    } finally {
      setVideoLoading(false);
    }
  }

  async function checkExistingJob() {
    if (!jobId || videoLoading) return;

    setVideoLoading(true);
    setVideoError("");
    setVideoStatus("Checking your existing job...");

    try {
      await monitorJob(jobId);
    } catch (error) {
      setVideoError(
        error instanceof Error ? error.message : "Could not check this job."
      );
      setVideoStatus("Status check failed");
    } finally {
      setVideoLoading(false);
    }
  }


  async function planCreativeStoryboard() {
    if (storyboardLoading || !prompt.trim()) {
      return;
    }

    setStoryboardLoading(true);
    setStoryboardError("");
    setStoryboardApproved(false);
    setStoryboard(null);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 100000);

    try {
      const response = await fetch("/api/creative-storyboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: prompt.trim(),
          durationSec: storyboardDuration,
          visualStyle: style,
          aspectRatio
        }),
        signal: controller.signal
      });

      const responseText = await response.text();

      let data: {
        error?: string;
        storyboard?: CreativeStoryboard;
      };

      try {
        data = responseText.trim() ? JSON.parse(responseText) : {};
      } catch {
        throw new Error(
          `Invalid storyboard response (HTTP ${response.status}).`
        );
      }

      if (!response.ok) {
        throw new Error(
          data.error || `Storyboard planning failed (HTTP ${response.status}).`
        );
      }

      if (
        !data.storyboard ||
        !Array.isArray(data.storyboard.scenes) ||
        data.storyboard.scenes.length === 0
      ) {
        throw new Error("The planner returned an invalid or empty storyboard.");
      }

      const total = data.storyboard.scenes.reduce(
        (sum, scene) => sum + Number(scene.durationSec),
        0
      );

      if (
        data.storyboard.scenes.some(
          scene =>
            !Number.isFinite(scene.durationSec) ||
            scene.durationSec < 4 ||
            scene.durationSec > 12
        ) ||
        total !== storyboardDuration ||
        data.storyboard.totalDurationSec !== storyboardDuration
      ) {
        throw new Error(
          "Storyboard duration validation failed. Please generate the plan again."
        );
      }

      setStoryboard(data.storyboard);
    } catch (error) {
      const timedOut =
        error instanceof Error && error.name === "AbortError";

      setStoryboardError(
        timedOut
          ? "Storyboard planning timed out after 100 seconds. Gemini may be busy. Please try again."
          : error instanceof Error
            ? error.message
            : "Could not create the storyboard."
      );
    } finally {
      clearTimeout(timeoutId);
      setStoryboardLoading(false);
    }
  }

  function updateStoryboardScene(
    sceneNumber: number,
    field: keyof CreativeScene,
    value: string
  ) {
    setStoryboard(current => {
      if (!current) return current;

      return {
        ...current,
        scenes: current.scenes.map(scene =>
          scene.sceneNumber === sceneNumber
            ? {
                ...scene,
                [field]:
                  field === "durationSec" ? Number(value) : value
              }
            : scene
        )
      };
    });

    setStoryboardApproved(false);
  }

  function approveCreativeStoryboard() {
    if (!storyboard) return;

    const total = storyboard.scenes.reduce(
      (sum, scene) => sum + scene.durationSec,
      0
    );

    const valid = storyboard.scenes.every(
      scene =>
        Number.isFinite(scene.durationSec) &&
        scene.durationSec >= 4 &&
        scene.durationSec <= 12 &&
        scene.title.trim() &&
        scene.visualPrompt.trim()
    );

    if (!valid || total !== storyboardDuration) {
      setStoryboardApproved(false);
      setStoryboardError(
        "Every scene must have a title, visual prompt and duration between 4 and 12 seconds. Scene durations must add up to the target duration."
      );
      return;
    }

    setStoryboard({
      ...storyboard,
      totalDurationSec: total,
      sceneCount: storyboard.scenes.length
    });

    setStoryboardError("");
    setStoryboardApproved(true);
  }
    async function monitorCreativeVideoJob(id: string) {
    for (let attempt = 0; attempt < 720; attempt++) {
      await wait(10000);

      const response = await fetch(
        `/api/creative-video-jobs/${encodeURIComponent(id)}`
      );

      const data = await response.json();

      if (!response.ok || !data.job) {
        throw new Error(data.error || "Could not retrieve creative job status.");
      }

      const job = data.job as CreativeVideoJob;
      setCreativeVideoJob(job);

      if (job.status === "completed" || job.status === "paused") {
        return;
      }
    }

    setCreativeJobError(
      "Status monitoring reached its time limit. The server job may still be running. Check its status before taking further action."
    );
  }

  async function startCreativeGeneration() {
    if (!storyboard || !storyboardApproved || creativeJobLoading) return;

    setCreativeJobLoading(true);
    setCreativeJobError("");
    setConfirmCreativeGeneration(false);

    try {
      const response = await fetch("/api/creative-video-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storyboard,
          approved: true,
          referenceImageDataUrl: referenceImage?.dataUrl,
        })
      });

      const data = await response.json();

      if (!response.ok || !data.job) {
        throw new Error(
          data.error || "Could not start the creative video job."
        );
      }

      const job = data.job as CreativeVideoJob;
      setCreativeVideoJob(job);

      await monitorCreativeVideoJob(job.id);
    } catch (error) {
      setCreativeJobError(
        error instanceof Error
          ? error.message
          : "An unexpected error occurred while starting video generation."
      );
    } finally {
      setCreativeJobLoading(false);
    }
  }

  async function resumeCreativeGeneration() {
    if (!creativeVideoJob || creativeJobLoading) return;

    setCreativeJobLoading(true);
    setCreativeJobError("");

    try {
      const response = await fetch(
        `/api/creative-video-jobs/${encodeURIComponent(creativeVideoJob.id)}/resume`,
        { method: "POST" }
      );

      const data = await response.json();

      if (!response.ok || !data.job) {
        throw new Error(data.error || "Could not resume this creative job.");
      }

      setCreativeVideoJob(data.job as CreativeVideoJob);

      await monitorCreativeVideoJob(creativeVideoJob.id);
    } catch (error) {
      setCreativeJobError(
        error instanceof Error
          ? error.message
          : "Could not resume the creative video job."
      );
    } finally {
      setCreativeJobLoading(false);
    }
  }

  const streamUrl = activeVideoId
    ? `/api/animal-video/${encodeURIComponent(activeVideoId)}/stream`
    : "";

  const downloadUrl = activeVideoId
    ? `/api/animal-video/${encodeURIComponent(activeVideoId)}/download`
    : "";

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      <header>
        <div className="flex items-center gap-2 text-blue-700 text-sm font-semibold">
          <Video size={18} />
          NEZTECH AI STUDIO
        </div>

        <h1 className="text-3xl font-bold mt-2">
          AI Video Studio
        </h1>

        <p className="text-sm text-slate-500 mt-2">
        Create a quick 4-12 second clip or plan and assemble a 3-5 minute
        multi-scene video.
        </p>
      </header>

      <section
        id="creative-storyboard-planner"
        className="scroll-mt-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <Sparkles size={19} />
              Storyboard Planner
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              Plan longer videos scene by scene before generating any clips.
            </p>
          </div>

          <span className="text-xs rounded-full bg-blue-50 text-blue-700 px-3 py-1">
            Gemini planning
          </span>
        </div>

        <p className="text-sm text-slate-600">
          Enter your idea and optional reference photo in the video form below.
          <a
            href="#video-idea"
            className="ml-1 font-semibold text-blue-700 underline"
          >
            Go to video details
          </a>
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label
              htmlFor="creative-video-duration"
              className="block text-sm font-medium mb-2"
            >
              Target video duration
            </label>
            <select
              id="creative-video-duration"
              className="w-full border border-slate-300 rounded-lg p-2.5 text-sm"
              value={storyboardDuration}
              onChange={e => {
                setStoryboardDuration(Number(e.target.value));
                setStoryboard(null);
                setStoryboardApproved(false);
                setStoryboardError("");
              }}
              disabled={storyboardLoading}
            >
              {[180, 240, 300].map(value => (
                <option key={value} value={value}>
                  {value} seconds
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2 flex items-end">
            <button
              type="button"
              onClick={planCreativeStoryboard}
              disabled={storyboardLoading || !prompt.trim()}
              className="w-full rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white font-semibold py-2.5 flex items-center justify-center gap-2"
            >
              {storyboardLoading ? (
                <>
                  <Loader2 size={17} className="animate-spin" />
                  Planning scenes...
                </>
              ) : (
                <>
                  <Sparkles size={17} />
                  Plan Storyboard
                </>
              )}
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-500">
          Long videos are assembled from 4-12 second provider clips. Choose
          180-300 seconds (3-5 minutes); 180 seconds uses at least 15 clips.
          Planning uses Gemini text generation only and does not submit clips.
        </p>

        {storyboardError && (
          <div className="rounded-lg border border-red-200 bg-red-50 text-red-700 p-3 text-sm">
            {storyboardError}
          </div>
        )}

        {storyboard && (
          <div className="space-y-4">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-4">
              <h3 className="font-semibold text-lg">{storyboard.title}</h3>
              <p className="text-sm text-slate-600 mt-1">
                {storyboard.subject}
              </p>
              <div className="flex flex-wrap gap-3 mt-3 text-xs text-slate-500">
                <span>{storyboard.scenes.length} scenes</span>
                <span>{Math.floor(storyboardDuration / 60)} min target</span>
                <span>{aspectRatio} format</span>
              </div>
            </div>

            {storyboard.scenes.map(scene => (
              <article
                key={scene.sceneNumber}
                className="border border-slate-200 rounded-lg p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold">
                    Scene {scene.sceneNumber}: {scene.title}
                  </h3>
                  <span className="text-xs text-slate-500">
                    {scene.durationSec}s
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">
                    Scene title
                  </label>
                  <input
                    className="w-full border border-slate-300 rounded-lg p-2 text-sm"
                    value={scene.title}
                    onChange={e =>
                      updateStoryboardScene(
                        scene.sceneNumber,
                        "title",
                        e.target.value
                      )
                    }
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">
                    Action
                  </label>
                  <textarea
                    rows={3}
                    className="w-full border border-slate-300 rounded-lg p-2 text-sm"
                    value={scene.action}
                    onChange={e =>
                      updateStoryboardScene(
                        scene.sceneNumber,
                        "action",
                        e.target.value
                      )
                    }
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">
                    Visual generation prompt
                  </label>
                  <textarea
                    rows={5}
                    className="w-full border border-slate-300 rounded-lg p-2 text-sm"
                    value={scene.visualPrompt}
                    onChange={e =>
                      updateStoryboardScene(
                        scene.sceneNumber,
                        "visualPrompt",
                        e.target.value
                      )
                    }
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">
                    Camera direction
                  </label>
                  <textarea
                    rows={2}
                    className="w-full border border-slate-300 rounded-lg p-2 text-sm"
                    value={scene.camera}
                    onChange={e =>
                      updateStoryboardScene(
                        scene.sceneNumber,
                        "camera",
                        e.target.value
                      )
                    }
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Dialogue
                    </label>
                    <textarea
                      rows={2}
                      className="w-full border border-slate-300 rounded-lg p-2 text-sm"
                      value={scene.dialogue}
                      onChange={e =>
                        updateStoryboardScene(
                          scene.sceneNumber,
                          "dialogue",
                          e.target.value
                        )
                      }
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Duration (4-12 seconds)
                    </label>
                    <select
                      className="w-full border border-slate-300 rounded-lg p-2 text-sm"
                      value={scene.durationSec}
                      onChange={e =>
                        updateStoryboardScene(
                          scene.sceneNumber,
                          "durationSec",
                          e.target.value
                        )
                      }
                    >
                      {[4, 5, 6, 7, 8, 9, 10, 11, 12].map(value => (
                        <option key={value} value={value}>
                          {value} seconds
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </article>
            ))}

            <div className="rounded-lg border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium">Total planned duration</span>
                <span className="font-semibold tabular-nums">
                  {storyboard.scenes.reduce(
                    (sum, scene) => sum + scene.durationSec,
                    0
                  )} / {storyboardDuration} seconds
                </span>
              </div>

              <button
                type="button"
                onClick={approveCreativeStoryboard}
                className="w-full rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold py-3"
              >
                Approve Storyboard
              </button>

              {storyboardApproved && (
                <p className="text-sm text-emerald-700 font-medium">
                  Storyboard approved. No video clips have been submitted yet.
                </p>
              )}

              {!storyboardApproved && (
                <p className="text-xs text-slate-500">
                  Review all scenes and approve the final plan. Any subsequent
                  edits will require approval again.
                </p>
              )}
            </div>

            {storyboardApproved &&
              (!creativeVideoJob || creativeVideoJob.status === "completed") && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-3">
                <h3 className="font-semibold text-blue-900">
                  Generate your complete video
                </h3>

                <p className="text-sm text-blue-900">
                  Your approved storyboard contains{" "}
                  <strong>{storyboard.scenes.length} clips</strong>,
                  totalling{" "}
                  <strong>
                    {Math.floor(storyboard.targetDurationSec / 60)} minutes
                    {" "}({storyboard.targetDurationSec} seconds)
                  </strong>.
                </p>

                <p className="text-xs text-blue-800">
                  Estimated Agnes video-generation submissions:{" "}
                  <strong>{storyboard.scenes.length}</strong>.
                  Each scene is submitted separately. Provider usage,
                  availability and charges depend on your Agnes account.
                </p>

                {!confirmCreativeGeneration ? (
                  <button
                    type="button"
                    disabled={creativeJobLoading}
                    onClick={() => setConfirmCreativeGeneration(true)}
                    className="w-full rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-semibold py-3"
                  >
                    Generate all scenes
                  </button>
                ) : (
                  <div className="rounded-lg border border-blue-300 bg-white p-3 space-y-3">
                    <p className="text-sm font-semibold text-slate-900">
                      Confirm video generation
                    </p>

                    <p className="text-xs text-slate-600">
                      This will submit {storyboard.scenes.length} individual
                      clip requests to Agnes. Generation may take time.
                      Completed clips will be saved and skipped if the job
                      needs to be resumed.
                    </p>

                    <button
                      type="button"
                      disabled={creativeJobLoading}
                      onClick={startCreativeGeneration}
                      className="w-full rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold py-3"
                    >
                      {creativeJobLoading
                        ? "Starting generation..."
                        : "Confirm and generate video"}
                    </button>

                    <button
                      type="button"
                      disabled={creativeJobLoading}
                      onClick={() => setConfirmCreativeGeneration(false)}
                      className="w-full rounded-lg border border-slate-300 py-2 text-sm"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            )}

            {creativeVideoJob && (
              <div className="rounded-lg border border-slate-200 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">
                    Multi-scene generation
                  </h3>

                  <span className="text-xs font-semibold rounded-full bg-slate-100 px-3 py-1">
                    {creativeVideoJob.status.toUpperCase()}
                  </span>
                </div>

                <p className="text-sm text-slate-600">
                  {creativeVideoJob.title}
                </p>

                <div className="flex justify-between text-sm">
                  <span>Completed clips</span>
                  <strong>
                    {creativeVideoJob.completedScenes} / {creativeVideoJob.totalScenes}
                  </strong>
                </div>

                <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all duration-500"
                    style={{
                      width: `${Math.min(100, Math.max(0, creativeVideoJob.progress))}%`
                    }}
                  />
                </div>

                <p className="text-xs text-slate-500">
                  {creativeVideoJob.progress}% complete
                </p>

                <div className="space-y-2">
                  {creativeVideoJob.scenes.map(scene => (
                    <div
                      key={scene.sceneNumber}
                      className="rounded-lg border border-slate-200 p-3"
                    >
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="text-sm font-medium">
                          Scene {scene.sceneNumber}: {scene.title}
                        </span>

                        <span className="text-xs font-semibold">
                          {scene.status === "completed"
                            ? "Completed"
                            : scene.status === "generating"
                              ? "Generating"
                              : "Pending"}
                        </span>
                      </div>

                      <p className="text-xs text-slate-500 mt-1">
                        {scene.durationSec} seconds
                      </p>

                      {scene.error && (
                        <p className="text-xs text-red-600 mt-2">
                          {scene.error}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                {creativeVideoJob.error && (
                  <p className="text-sm text-amber-700">
                    {creativeVideoJob.error}
                  </p>
                )}

                {creativeVideoJob.status === "completed" && (
                  <p className="text-sm text-emerald-700 font-semibold">
                    Your complete video has been assembled and saved.
                  </p>
                )}

                {creativeVideoJob.status === "assembling" && (
                  <p className="text-sm text-blue-700 font-medium">
                    All clips are ready. Stitching and validating the final MP4...
                  </p>
                )}

                {creativeVideoJob.status === "completed" &&
                  creativeVideoJob.finalVideoReady && (
                    <a
                      href={`/api/creative-video-jobs/${encodeURIComponent(creativeVideoJob.id)}/download`}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-3 font-semibold text-white hover:bg-emerald-800"
                    >
                      <Download size={17} />
                      Download assembled video
                    </a>
                  )}

                {creativeVideoJob.status !== "completed" && (
                  <button
                    type="button"
                    disabled={creativeJobLoading}
                    onClick={resumeCreativeGeneration}
                    className="w-full rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-semibold py-3"
                  >
                    {creativeJobLoading
                      ? "Resuming..."
                      : creativeVideoJob.status === "running" ||
                          creativeVideoJob.status === "assembling"
                        ? "Check existing generation"
                        : "Resume remaining scenes"}
                  </button>
                )}
              </div>
            )}

            {creativeJobError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {creativeJobError}
              </div>
            )}
          </div>
        )}
      </section>
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="font-semibold text-lg">Describe your video</h2>
            <p className="text-xs text-slate-500 mt-1">
              Be specific about the characters, actions, setting and camera.
            </p>
          </div>

          <div>
            <label
              htmlFor="video-idea"
              className="block text-sm font-medium mb-2"
            >
              Your video idea
            </label>

            <textarea
              id="video-idea"
              className="w-full border border-slate-300 rounded-lg p-3 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
              rows={7}
              maxLength={4000}
              placeholder="Example: A realistic young African man standing in a modern office, looking into the camera and explaining why technology matters. He speaks confidently, gestures naturally and smiles. Cinematic lighting and a professional camera shot..."
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
            />

            <p className="text-right text-xs text-slate-400 mt-1">
              {prompt.length}/4000
            </p>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="person-reference-image"
              className="block text-sm font-medium"
            >
              Person reference image (optional)
            </label>
            <input
              id="person-reference-image"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onClick={event => {
                event.currentTarget.value = "";
              }}
              onChange={event => {
                void handleReferenceImageChange(event.target.files?.[0]);
              }}
              className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:font-semibold file:text-blue-700"
            />
            <p className="text-xs text-slate-500">
              JPEG, PNG, or WebP up to 4 MB. Agnes uses it as a visual
              reference; the generated person may not be an exact likeness.
              Reference URLs expire after 7 days. Image references require a
              public HTTPS APP_URL; Agnes cannot fetch files from localhost.
            </p>
            {referenceImage && (
              <div className="flex items-center gap-3 rounded-lg border border-slate-200 p-2">
                <img
                  src={referenceImage.dataUrl}
                  alt="Person reference preview"
                  className="h-16 w-16 rounded-md object-cover"
                />
                <span className="min-w-0 flex-1 truncate text-sm text-slate-600">
                  {referenceImage.fileName}
                </span>
                <button
                  type="button"
                  onClick={() => setReferenceImage(null)}
                  className="text-sm font-semibold text-red-700 hover:text-red-900"
                >
                  Remove
                </button>
              </div>
            )}
            {referenceImageError && (
              <p role="alert" className="text-sm text-red-700">
                {referenceImageError}
              </p>
            )}
          </div>

          <div>
            <label className="flex items-center gap-2 text-sm font-medium mb-2">
              <MessageSquare size={16} />
              Dialogue (optional)
            </label>

            <textarea
              className="w-full border border-slate-300 rounded-lg p-3 text-sm"
              rows={3}
              placeholder='Example: "Hello everyone! Welcome to Neztech AI Studio."'
              value={dialogue}
              onChange={e => setDialogue(e.target.value)}
            />

            <p className="text-xs text-slate-500 mt-1">
              Specify the exact words you want the character to say.
              Audible speech and lip-sync depend on provider support.
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium mb-2">
              Visual style
            </label>

            <select
              className="w-full border border-slate-300 rounded-lg p-2.5 text-sm"
              value={style}
              onChange={e => setStyle(e.target.value)}
            >
              {styles.map(item => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium mb-2">
                Quick clip duration (max 12 seconds)
              </label>

              <select
                className="w-full border border-slate-300 rounded-lg p-2.5 text-sm"
                value={seconds}
                onChange={e => setSeconds(Number(e.target.value))}
              >
                {[4, 5, 6, 8, 10, 12].map(value => (
                  <option key={value} value={value}>
                    {value} seconds
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">
                Format
              </label>

              <select
                className="w-full border border-slate-300 rounded-lg p-2.5 text-sm"
                value={aspectRatio}
                onChange={e => setAspectRatio(e.target.value)}
              >
                <option value="9:16">Portrait</option>
                <option value="16:9">Landscape</option>
                <option value="1:1">Square</option>
                <option value="4:3">4:3</option>
                <option value="3:4">3:4</option>
                <option value="21:9">21:9</option>
              </select>
            </div>
          </div>

          <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-900">
            Need a final video of at least 3 minutes? Use the
            <a
              href="#creative-storyboard-planner"
              className="ml-1 font-semibold underline"
            >
              3–5 minute Storyboard Planner
            </a>
            . Agnes clips are assembled into the longer video.
          </div>

          <button
            onClick={generateVideo}
            disabled={videoLoading || !prompt.trim()}
            className="w-full rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-semibold py-3 flex items-center justify-center gap-2"
          >
            {videoLoading ? (
              <>
                <Loader2 size={18} className="animate-spin" />
                Creating your video...
              </>
            ) : (
              <>
                <Sparkles size={18} />
                {activeVideoId ? "Generate a new version" : "Generate AI Video"}
              </>
            )}
          </button>

          {jobId && !videoLoading && videoStatus !== "Completed" && (
            <button
              onClick={checkExistingJob}
              className="w-full rounded-lg border border-blue-200 text-blue-700 hover:bg-blue-50 font-medium py-2.5 flex items-center justify-center gap-2"
            >
              <RefreshCw size={16} />
              Check existing generation
            </button>
          )}

          <p className="text-xs text-slate-500">
            Uses Agnes Video 2.5 Flash. Generation time and availability
            depend on the provider's queue and free quota. No paid model
            fallback is configured.
          </p>

          {videoError && (
            <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
              {videoError}
              {jobId && (
                <p className="mt-2 text-xs break-all">
                  Job ID: {jobId}
                </p>
              )}
            </div>
          )}

          {queueFull && (
            <button
              type="button"
              onClick={generateVideo}
              disabled={videoLoading || !prompt.trim()}
              className="w-full rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 disabled:opacity-50 font-semibold py-2.5 flex items-center justify-center gap-2"
            >
              <RefreshCw size={16} />
              Retry Video Generation
            </button>
          )}
        </section>

        <section className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 min-h-96 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold flex items-center gap-2">
              <Video size={19} />
              Video preview
            </h2>

            {videoStatus && (
              <span className="text-xs bg-blue-50 text-blue-700 rounded-full px-3 py-1">
                {videoStatus}
              </span>
            )}
          </div>

          {videoLoading && (
            <div className="space-y-3">
              <div className="flex justify-between text-sm">
                <span>Processing your request...</span>
                <span>{videoProgress}%</span>
              </div>

              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 rounded-full transition-all"
                  style={{ width: `${videoProgress}%` }}
                />
              </div>

              <p className="text-xs text-slate-500">
                Your previous completed video remains available while
                this new version is being generated.
              </p>
            </div>
          )}

          {activeVideoId ? (
            <div className="space-y-4">
              <video
                key={activeVideoId}
                src={streamUrl}
                controls
                playsInline
                preload="metadata"
                className="w-full max-h-[550px] bg-black rounded-xl"
              />

              <div className="flex flex-wrap gap-3">
                <a
                  href={downloadUrl}
                  className="inline-flex items-center gap-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg px-4 py-2.5 text-sm font-semibold"
                >
                  <Download size={17} />
                  Download video
                </a>
              </div>

              <p className="text-xs text-slate-400 break-all">
                Video job: {activeVideoId}
              </p>
            </div>
          ) : (
            !videoLoading && (
              <div className="min-h-64 border border-dashed rounded-xl flex flex-col items-center justify-center text-center text-slate-400 p-6">
                <Video size={40} />
                <p className="font-medium mt-3">
                  Your video will appear here
                </p>
                <p className="text-sm mt-1">
                  Describe your idea and generate your first video.
                </p>
              </div>
            )
          )}

          {!activeVideoId && videoLoading && (
            <div className="min-h-40 flex items-center justify-center text-slate-400">
              <Loader2 size={32} className="animate-spin" />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}





