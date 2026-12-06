import { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Eye,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import type {
  AspectRatio,
  BrandKit,
  StoryboardPlan,
  VoiceName,
} from "../types.ts";
import {
  exportReelToWebM,
  getCanvasDimensions,
  renderCompositorFrame,
  resolveActiveScene,
  type CompositorAssets,
  type ExportProgressInfo,
} from "../lib/videoCompositor.ts";
import { STUDIO_BACKDROP_URL } from "../data/presets.ts";
import { isolateSubjectCutout, loadImageElement } from "../lib/imageUtils.ts";

interface VideoPreviewStageProps {
  storyboard: StoryboardPlan;
  brandKit: BrandKit;
  aspectRatio: AspectRatio;
  productImageUrl: string;
  isolateProduct: boolean;
  voiceName: VoiceName;
  audioBase64: string | null;
  audioMimeType: string;
  audioTrackName: string | null;
  onSynthesizeAudio: () => Promise<void>;
  onUploadAudio: (file: File) => Promise<void>;
  onClearAudio: () => void;
  isSynthesizingAudio: boolean;
  audioError: string | null;
  exportTriggerCounter: number;
}

export function VideoPreviewStage({
  storyboard,
  brandKit,
  aspectRatio,
  productImageUrl,
  isolateProduct,
  voiceName,
  audioBase64,
  audioMimeType,
  audioTrackName,
  onSynthesizeAudio,
  onUploadAudio,
  onClearAudio,
  isSynthesizingAudio,
  audioError,
  exportTriggerCounter,
}: VideoPreviewStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [showSafeZones, setShowSafeZones] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgressInfo, setExportProgressInfo] =
    useState<ExportProgressInfo>({
      percent: 0,
      phase: "encoding_frames",
      elapsedSec: 0,
      totalSec: 1,
      sceneLabel: "",
    });
  const [exportError, setExportError] = useState<string | null>(null);

  const [productSource, setProductSource] = useState<
    HTMLImageElement | HTMLCanvasElement | null
  >(null);
  const [backdropImage, setBackdropImage] = useState<HTMLImageElement | null>(
    null
  );
  const [logoImage, setLogoImage] = useState<HTMLImageElement | null>(null);

  const totalDuration = useMemo(
    () =>
      Math.max(
        1,
        storyboard.scenes.reduce((sum, s) => sum + s.durationSec, 0)
      ),
    [storyboard.scenes]
  );

  // Load studio backdrop once
  useEffect(() => {
    let active = true;
    loadImageElement(STUDIO_BACKDROP_URL)
      .then((img) => {
        if (active) setBackdropImage(img);
      })
      .catch(() => {
        if (active) setBackdropImage(null);
      });
    return () => {
      active = false;
    };
  }, []);

  // Load product image and apply optional background isolation cutout
  useEffect(() => {
    let active = true;
    if (!productImageUrl) {
      setProductSource(null);
      return;
    }
    loadImageElement(productImageUrl)
      .then((img) => {
        if (!active) return;
        if (isolateProduct) {
          setProductSource(isolateSubjectCutout(img));
        } else {
          setProductSource(img);
        }
      })
      .catch(() => {
        if (active) setProductSource(null);
      });
    return () => {
      active = false;
    };
  }, [productImageUrl, isolateProduct]);

  // Load brand kit logo
  useEffect(() => {
    let active = true;
    if (!brandKit.logoDataUrl) {
      setLogoImage(null);
      return;
    }
    loadImageElement(brandKit.logoDataUrl)
      .then((img) => {
        if (active) setLogoImage(img);
      })
      .catch(() => {
        if (active) setLogoImage(null);
      });
    return () => {
      active = false;
    };
  }, [brandKit.logoDataUrl]);

  // Sync the selected audio track for preview playback.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audioBase64) {
      audio.removeAttribute("src");
      audio.load();
      return;
    }
    audio.src = `data:${audioMimeType};base64,${audioBase64}`;
    audio.muted = isMuted;
  }, [audioBase64, audioMimeType, isMuted]);

  const assets: CompositorAssets = useMemo(
    () => ({
      productSource,
      backdropImage,
      logoImage,
      isCutout: isolateProduct,
    }),
    [productSource, backdropImage, logoImage, isolateProduct]
  );

  const dims = useMemo(
    () => getCanvasDimensions(aspectRatio, "preview"),
    [aspectRatio]
  );

  // Render frame whenever time, storyboard, assets, or aspect ratio updates
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    renderCompositorFrame({
      ctx,
      width: dims.width,
      height: dims.height,
      timeSec: currentTime,
      storyboard,
      brandKit,
      aspectRatio,
      assets,
      showSafeZones,
    });
  }, [
    currentTime,
    dims.width,
    dims.height,
    storyboard,
    brandKit,
    aspectRatio,
    assets,
    showSafeZones,
  ]);

  // Playback animation loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next >= totalDuration) {
          setIsPlaying(false);
          if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.currentTime = 0;
          }
          return 0;
        }
        return next;
      });
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDuration]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (isPlaying) {
      setIsPlaying(false);
      if (audio) audio.pause();
      return;
    }

    if (currentTime >= totalDuration - 0.05) {
      setCurrentTime(0);
      if (audio) audio.currentTime = 0;
    }

    if (audio && audioBase64) {
      audio.currentTime = currentTime;
      audio.muted = isMuted;
      void audio.play().catch(() => {});
    }
    setIsPlaying(true);
  };

  const handleRestart = () => {
    setIsPlaying(false);
    setCurrentTime(0);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  };

  const handleScrub = (nextSec: number) => {
    setCurrentTime(nextSec);
    if (audioRef.current && audioBase64) {
      audioRef.current.currentTime = nextSec;
    }
  };

  const handleExport = async () => {
    if (isExporting) return;
    setIsPlaying(false);
    if (audioRef.current) audioRef.current.pause();
    setExportError(null);
    setExportProgressInfo({
      percent: 0,
      phase: audioBase64 ? "preparing_audio" : "encoding_frames",
      elapsedSec: 0,
      totalSec: totalDuration,
      sceneLabel: storyboard.scenes[0]?.title || "Scene 1",
    });
    setIsExporting(true);

    try {
      const blob = await exportReelToWebM({
        storyboard,
        brandKit,
        aspectRatio,
        assets,
        audioBase64,
        onProgress: (info) => {
          setExportProgressInfo(info);
          if (info.phase === "encoding_frames") {
            setCurrentTime(info.elapsedSec);
          }
        },
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeName = storyboard.productName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      a.href = url;
      a.download = `${safeName || "reelforge-ad"}-${aspectRatio.replace(":", "x")}.webm`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Failed to export video."
      );
    } finally {
      setIsExporting(false);
    }
  };

  // Trigger export from top-bar primary CTA
  const prevTriggerRef = useRef(exportTriggerCounter);
  useEffect(() => {
    if (exportTriggerCounter > prevTriggerRef.current) {
      prevTriggerRef.current = exportTriggerCounter;
      void handleExport();
    }
  });

  const activeInfo = resolveActiveScene(storyboard, currentTime);

  return (
    <aside className="flex flex-col border border-slate-200 bg-white rounded-xl overflow-hidden">
      <audio ref={audioRef} className="hidden" />

      {/* Stage Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Live Compositor Stage
          </h2>
          <p className="text-xs text-slate-500 tabular-nums">
            {aspectRatio} · 30 fps · Scene {activeInfo.sceneIndex + 1}/
            {storyboard.scenes.length}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowSafeZones((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
            showSafeZones
              ? "bg-slate-900 text-white border-slate-900"
              : "bg-white text-slate-600 border-slate-200 hover:text-slate-900"
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          Safe Zone
        </button>
      </div>

      {/* Canvas Viewport */}
      <div className="bg-slate-950 p-4 flex items-center justify-center min-h-[430px]">
        <div
          className="relative shadow-2xl rounded-lg overflow-hidden border border-slate-800 bg-slate-900"
          style={{
            aspectRatio: aspectRatio.replace(":", "/"),
            width:
              aspectRatio === "9:16"
                ? "252px"
                : aspectRatio === "1:1"
                  ? "320px"
                  : "100%",
            maxHeight: "448px",
          }}
        >
          <canvas
            ref={canvasRef}
            width={dims.width}
            height={dims.height}
            className="w-full h-full block"
          />

          {isExporting && (
            <div
              role="status"
              aria-live="polite"
              className="absolute inset-0 bg-slate-950/70 backdrop-blur-[2px] flex flex-col justify-end p-4"
            >
              <div className="bg-slate-900/95 border border-slate-700/80 rounded-lg p-3.5 space-y-2.5 shadow-xl">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white truncate">
                    {exportProgressInfo.phase === "preparing_audio"
                      ? "Mixing voiceover track"
                      : exportProgressInfo.phase === "finalizing"
                        ? "Finalizing WebM video"
                        : "Rendering frames"}
                  </span>
                  <span className="text-xs font-mono font-semibold text-blue-400 tabular-nums shrink-0">
                    {exportProgressInfo.percent}%
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-valuenow={exportProgressInfo.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Browser video rendering progress"
                  className="w-full h-2 bg-slate-800 rounded-full overflow-hidden"
                >
                  <div
                    className="h-full bg-blue-500 rounded-full transition-[width] duration-100 ease-out"
                    style={{ width: `${exportProgressInfo.percent}%` }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                  <span className="truncate">
                    {exportProgressInfo.sceneLabel || "Initializing"}
                  </span>
                  <span className="font-mono tabular-nums shrink-0 text-slate-400">
                    {exportProgressInfo.elapsedSec.toFixed(1)}s /{" "}
                    {exportProgressInfo.totalSec.toFixed(1)}s
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Scrub Timeline & Scene Markers */}
      <div className="px-4 pt-3 pb-4 border-t border-slate-200 space-y-3 bg-white">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 font-mono tabular-nums">
            <span>{currentTime.toFixed(1)}s</span>
            <span className="text-slate-700 font-sans font-medium truncate max-w-[180px]">
              {activeInfo.scene.title}
            </span>
            <span>{totalDuration.toFixed(1)}s</span>
          </div>

          <input
            type="range"
            min={0}
            max={totalDuration}
            step={0.05}
            value={currentTime}
            onChange={(e) => handleScrub(Number(e.target.value))}
            aria-label="Timeline scrub"
            className="w-full accent-blue-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
          />

          {/* Scene Jump Strip */}
          <div className="flex gap-1">
            {storyboard.scenes.map((scene, idx) => {
              const startSec = storyboard.scenes
                .slice(0, idx)
                .reduce((acc, s) => acc + s.durationSec, 0);
              const isActive = idx === activeInfo.sceneIndex;
              return (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => handleScrub(startSec)}
                  style={{ flexGrow: scene.durationSec }}
                  className={`py-1 px-1.5 text-[11px] font-medium rounded border transition-colors truncate ${
                    isActive
                      ? "bg-blue-50 text-blue-700 border-blue-200"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {idx + 1}. {scene.role}
                </button>
              );
            })}
          </div>
        </div>

        {/* Transport Controls */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={togglePlay}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  Preview
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleRestart}
              title="Restart preview"
              aria-label="Restart preview"
              className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              title={isMuted ? "Unmute audio" : "Mute audio"}
              aria-label={isMuted ? "Unmute audio" : "Mute audio"}
              className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
            >
              {isMuted ? (
                <VolumeX className="w-3.5 h-3.5" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={onSynthesizeAudio}
            disabled={isSynthesizingAudio}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {isSynthesizingAudio
              ? "Synthesizing..."
              : audioBase64
                ? `Replace with ${voiceName} VO`
                : `Generate ${voiceName} VO`}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Music2 className="w-4 h-4 shrink-0 text-blue-600" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-800">
                {audioTrackName || "Add your own audio"}
              </p>
              <p className="text-[11px] text-slate-500">
                {audioTrackName
                  ? "Custom track is used for preview and video export."
                  : "Upload a soundtrack or voice recording (up to 25 MB)."}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {audioTrackName && (
              <button
                type="button"
                onClick={onClearAudio}
                aria-label="Remove audio track"
                title="Remove audio track"
                className="rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-white hover:text-slate-900"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">
              <Upload className="w-3.5 h-3.5" />
              {audioTrackName ? "Replace" : "Add audio"}
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                aria-label="Upload audio track"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void onUploadAudio(file);
                }}
              />
            </label>
          </div>
        </div>

        {audioBase64 && (
          <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1.5">
            {audioTrackName?.startsWith("Generated ")
              ? `Gemini TTS WAV ready (${voiceName})`
              : "Audio track ready"}{" "}
            — synced to preview and export.
          </p>
        )}

        {audioError && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
            {audioError}
          </p>
        )}

        {exportError && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-2.5 py-1.5">
            {exportError}
          </p>
        )}

        {/* Export Button */}
        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={isExporting}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors"
        >
          <Download className="w-4 h-4" />
          {isExporting
            ? `Rendering Video... ${exportProgressInfo.percent}%`
            : "Download Video (.webm)"}
        </button>
      </div>
    </aside>
  );
}
