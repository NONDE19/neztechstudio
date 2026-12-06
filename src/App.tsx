type NavTab = "studio" | "animal" | "queue" | "brands" | "cost";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Image as ImageIcon,
  Layers,
  Loader2,
  LogOut,
  RefreshCw,
  Scissors,
  ShieldCheck,
  Sparkles,
  Upload,
  XCircle,
} from "lucide-react";
import {
  DEFAULT_BRAND_KITS,
  PRODUCT_PRESETS,
} from "./data/presets.ts";
import { fileToDataUrl, imageUrlToCompactDataUrl } from "./lib/imageUtils.ts";
import type {
  AdAngle,
  AspectRatio,
  BackdropStyle,
  BrandKit,
  CameraPreset,
  RenderJob,
  StoryboardPlan,
  StoryboardScene,
  VisionQAResult,
  VoiceName,
} from "./types.ts";
import { VideoPreviewStage } from "./components/VideoPreviewStage.tsx";
import { JobQueueView } from "./components/JobQueueView.tsx";
import { BrandKitsView } from "./components/BrandKitsView.tsx";
import { CostBlueprintView } from "./components/CostBlueprintView.tsx";
import { AnimalStudioView } from "./components/AnimalStudioView.tsx";
export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("studio");
  const [authStatus, setAuthStatus] = useState<
    "loading" | "authenticated" | "unauthenticated"
  >("loading");
  const [loginPassword, setLoginPassword] = useState("");
  const [isLoginPasswordVisible, setIsLoginPasswordVisible] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/session")
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not verify the current session.");
        const data = (await res.json()) as { authenticated?: boolean };
        if (active) {
          setAuthStatus(data.authenticated ? "authenticated" : "unauthenticated");
        }
      })
      .catch(() => {
        if (active) setAuthStatus("unauthenticated");
      });
    return () => {
      active = false;
    };
  }, []);

  // Brand Kits
  const [brandKits, setBrandKits] = useState<BrandKit[]>(DEFAULT_BRAND_KITS);
  const [activeBrandKitId, setActiveBrandKitId] = useState<string>(
    PRODUCT_PRESETS[0].brandKitId
  );

  const activeBrandKit = useMemo(
    () => brandKits.find((k) => k.id === activeBrandKitId) ?? brandKits[0],
    [brandKits, activeBrandKitId]
  );

  // Product & Brief State
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    PRODUCT_PRESETS[0].id
  );
  const [productName, setProductName] = useState(PRODUCT_PRESETS[0].name);
  const [productDescription, setProductDescription] = useState(
    PRODUCT_PRESETS[0].description
  );
  const [offerBadge, setOfferBadge] = useState(PRODUCT_PRESETS[0].offerBadge);
  const [productImageUrl, setProductImageUrl] = useState(
    PRODUCT_PRESETS[0].imageUrl
  );
  const [isolateProduct, setIsolateProduct] = useState(true);
  const [adAngle, setAdAngle] = useState<AdAngle>(
    PRODUCT_PRESETS[0].defaultAngle
  );
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("9:16");
  const [voiceName, setVoiceName] = useState<VoiceName>("Kore");
  const [costTier, setCostTier] = useState<"free_stack" | "hybrid_hook">(
    "free_stack"
  );

  // Storyboard State
  const [storyboard, setStoryboard] = useState<StoryboardPlan>(() => ({
    productName: PRODUCT_PRESETS[0].name,
    offerBadge: PRODUCT_PRESETS[0].offerBadge,
    ctaLabel: DEFAULT_BRAND_KITS[0].defaultCta,
    totalDurationSec: PRODUCT_PRESETS[0].scenes.reduce(
      (s, x) => s + x.durationSec,
      0
    ),
    scenes: PRODUCT_PRESETS[0].scenes,
  }));
  const [expandedSceneId, setExpandedSceneId] = useState<string>("scene-1");

  // Async AI & Pipeline States
  const [isGeneratingStoryboard, setIsGeneratingStoryboard] = useState(false);
  const [regeneratingSceneId, setRegeneratingSceneId] = useState<string | null>(
    null
  );
  const [studioError, setStudioError] = useState<string | null>(null);

  const [isRunningQA, setIsRunningQA] = useState(false);
  const [qaResult, setQaResult] = useState<VisionQAResult | null>(null);

  const [audioBase64, setAudioBase64] = useState<string | null>(null);
  const [audioMimeType, setAudioMimeType] = useState("audio/wav");
  const [audioTrackName, setAudioTrackName] = useState<string | null>(null);
  const [isSynthesizingAudio, setIsSynthesizingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  // Server Job Queue State
  const [jobs, setJobs] = useState<RenderJob[]>([]);
  const [isLoadingJobs, setIsLoadingJobs] = useState(false);
  const [isQueueingJob, setIsQueueingJob] = useState(false);
  const [exportTriggerCounter, setExportTriggerCounter] = useState(0);

  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Sync offer & CTA when user edits productName/offerBadge directly
  useEffect(() => {
    setStoryboard((prev) => ({
      ...prev,
      productName,
      offerBadge,
      totalDurationSec: prev.scenes.reduce((s, x) => s + x.durationSec, 0),
    }));
  }, [productName, offerBadge]);

  const fetchJobs = useCallback(async () => {
    try {
      const res = await fetch("/api/jobs");
      if (!res.ok) return;
      const data = (await res.json()) as { jobs?: RenderJob[] };
      if (Array.isArray(data.jobs)) {
        setJobs(data.jobs);
      }
    } catch {
      // ignore transient network errors on background poll
    }
  }, []);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    setIsLoadingJobs(true);
    void fetchJobs().finally(() => setIsLoadingJobs(false));
  }, [authStatus, fetchJobs]);

  // Poll while any job is active
  useEffect(() => {
    const hasActive = jobs.some(
      (j) => j.status === "queued" || j.status === "processing"
    );
    if (!hasActive) return;
    const timer = setInterval(() => {
      void fetchJobs();
    }, 900);
    return () => clearInterval(timer);
  }, [jobs, fetchJobs]);

  const handleSelectPreset = (presetId: string) => {
    const preset = PRODUCT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedPresetId(preset.id);
    setProductName(preset.name);
    setProductDescription(preset.description);
    setOfferBadge(preset.offerBadge);
    setProductImageUrl(preset.imageUrl);
    setAdAngle(preset.defaultAngle);
    setActiveBrandKitId(preset.brandKitId);
    const matchingKit =
      brandKits.find((k) => k.id === preset.brandKitId) ?? brandKits[0];
    setStoryboard({
      productName: preset.name,
      offerBadge: preset.offerBadge,
      ctaLabel: matchingKit.defaultCta,
      totalDurationSec: preset.scenes.reduce((s, x) => s + x.durationSec, 0),
      scenes: preset.scenes,
    });
    setQaResult(null);
    setAudioBase64(null);
    setAudioTrackName(null);
    setStudioError(null);
    setAudioError(null);
  };

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoginError(null);
    setIsLoggingIn(true);
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: loginPassword }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Login failed.");
      setLoginPassword("");
      setAuthStatus("authenticated");
    } catch (error) {
      setLoginError(
        error instanceof Error ? error.message : "Login failed."
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    setLoginError(null);
    try {
      const res = await fetch("/api/logout", { method: "POST" });
      if (!res.ok) throw new Error("Could not end the current session.");
      setAuthStatus("unauthenticated");
      setJobs([]);
    } catch (error) {
      setLoginError(
        error instanceof Error ? error.message : "Logout failed."
      );
    }
  };

  const handleProductUpload = async (file: File | undefined) => {
    if (!file) return;
    setStudioError(null);
    if (!file.type.startsWith("image/")) {
      setStudioError("Please upload a PNG, JPEG, or WebP product image.");
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      setSelectedPresetId("custom");
      setProductImageUrl(dataUrl);
      setQaResult(null);
    } catch {
      setStudioError("Failed to read uploaded product image.");
    }
  };

  const handleGenerateStoryboard = async () => {
    setStudioError(null);
    setQaResult(null);
    setIsGeneratingStoryboard(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 100_000);

    try {
      const compactImg = await imageUrlToCompactDataUrl(productImageUrl, 640);
      const res = await fetch("/api/storyboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productName,
          productDescription,
          offerBadge,
          adAngle,
          aspectRatio,
          imageDataUrl: compactImg,
        }),
        signal: controller.signal,
      });

      const responseText = await res.text();
      let data: {
        storyboard?: StoryboardPlan;
        error?: string;
      };

      try {
        data = responseText.trim()
          ? JSON.parse(responseText)
          : {};
      } catch {
        throw new Error(
          `Storyboard service returned invalid JSON (HTTP ${res.status}).`
        );
      }

      if (!responseText.trim()) {
        throw new Error(
          `Storyboard service returned an empty response (HTTP ${res.status}).`
        );
      }

      if (!res.ok || !data.storyboard) {
        throw new Error(data.error || "Failed to generate storyboard.");
      }
      setStoryboard(data.storyboard);
      setAudioBase64(null);
      setAudioTrackName(null);
      setExpandedSceneId(data.storyboard.scenes[0]?.id ?? "scene-1");
    } catch (err) {
      setStudioError(
        err instanceof Error && err.name === "AbortError"
          ? "Storyboard generation timed out. Gemini may be busy; please try again."
          : err instanceof Error
            ? err.message
            : "Storyboard generation failed."
      );
    } finally {
      clearTimeout(timeoutId);
      setIsGeneratingStoryboard(false);
    }
  };

  const handleRegenerateScene = async (scene: StoryboardScene) => {
    setStudioError(null);
    setRegeneratingSceneId(scene.id);
    try {
      const res = await fetch("/api/storyboard/scene", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productName,
          adAngle,
          scene,
          allScenes: storyboard.scenes,
        }),
      });
      const data = (await res.json()) as {
        scene?: StoryboardScene;
        error?: string;
      };
      if (!res.ok || !data.scene) {
        throw new Error(data.error || "Failed to rewrite scene.");
      }
      setStoryboard((prev) => ({
        ...prev,
        scenes: prev.scenes.map((s) => (s.id === scene.id ? data.scene! : s)),
      }));
      setAudioBase64(null);
      setAudioTrackName(null);
    } catch (err) {
      setStudioError(
        err instanceof Error ? err.message : "Scene rewrite failed."
      );
    } finally {
      setRegeneratingSceneId(null);
    }
  };

  const handleRunQA = async () => {
    setStudioError(null);
    setIsRunningQA(true);
    try {
      const compactImg = await imageUrlToCompactDataUrl(productImageUrl, 640);
      const res = await fetch("/api/qa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storyboard,
          aspectRatio,
          imageDataUrl: compactImg,
        }),
      });
      const data = (await res.json()) as {
        qa?: VisionQAResult;
        error?: string;
      };
      if (!res.ok || !data.qa) {
        throw new Error(data.error || "Vision QA failed.");
      }
      setQaResult(data.qa);
    } catch (err) {
      setStudioError(
        err instanceof Error ? err.message : "Vision QA audit failed."
      );
    } finally {
      setIsRunningQA(false);
    }
  };

  const handleSynthesizeAudio = async () => {
    setAudioError(null);
    setIsSynthesizingAudio(true);
    try {
      const fullScript = storyboard.scenes
        .map((s) => s.voiceover.trim())
        .filter(Boolean)
        .join(" ");
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          script: fullScript,
          voiceName,
        }),
      });
      const data = (await res.json()) as {
        audioBase64?: string;
        error?: string;
      };
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || "TTS voiceover failed.");
      }
      setAudioBase64(data.audioBase64);
      setAudioMimeType("audio/wav");
      setAudioTrackName(`Generated ${voiceName} voiceover`);
    } catch (err) {
      setAudioError(
        err instanceof Error ? err.message : "Failed to synthesize voiceover."
      );
    } finally {
      setIsSynthesizingAudio(false);
    }
  };

  const handleAudioUpload = async (file: File) => {
    setAudioError(null);
    if (!file.type.startsWith("audio/")) {
      setAudioError("Choose a supported audio file.");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setAudioError("Audio files must be 25 MB or smaller.");
      return;
    }

    try {
      const dataUrl = await fileToDataUrl(file);
      const separator = dataUrl.indexOf(",");
      if (separator < 0 || !dataUrl.slice(0, separator).includes(";base64")) {
        throw new Error("The selected audio file could not be encoded.");
      }
      setAudioBase64(dataUrl.slice(separator + 1));
      setAudioMimeType(file.type);
      setAudioTrackName(file.name);
    } catch (err) {
      setAudioError(
        err instanceof Error ? err.message : "Could not read the audio file."
      );
    }
  };

  const handleClearAudio = () => {
    setAudioBase64(null);
    setAudioTrackName(null);
    setAudioError(null);
  };

  const handleQueueRenderJob = async () => {
    setStudioError(null);
    setIsQueueingJob(true);
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storyboard,
          aspectRatio,
          adAngle,
          voiceName,
          costTier,
          synthesizeTts: true,
        }),
      });
      const data = (await res.json()) as { job?: RenderJob; error?: string };
      if (!res.ok || !data.job) {
        throw new Error(data.error || "Could not enqueue render job.");
      }
      setJobs((prev) => [data.job!, ...prev]);
      setActiveTab("queue");
    } catch (err) {
      setStudioError(
        err instanceof Error ? err.message : "Failed to enqueue render job."
      );
    } finally {
      setIsQueueingJob(false);
    }
  };

  const handleRetryJob = async (id: string) => {
    const res = await fetch(`/api/jobs/${encodeURIComponent(id)}/retry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ synthesizeTts: true }),
    });
    if (res.ok) {
      void fetchJobs();
    }
  };

  const handleDeleteJob = async (id: string) => {
    const res = await fetch(`/api/jobs/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setJobs((prev) => prev.filter((j) => j.id !== id));
    }
  };

  const handleLoadJobIntoStudio = (job: RenderJob) => {
    setStoryboard(job.storyboard);
    setProductName(job.storyboard.productName);
    setOfferBadge(job.storyboard.offerBadge);
    setAspectRatio(job.aspectRatio);
    setAdAngle(job.adAngle);
    setVoiceName(job.voiceName);
    if (job.audioBase64) {
      setAudioBase64(job.audioBase64);
      setAudioMimeType("audio/wav");
      setAudioTrackName(`Generated ${job.voiceName} voiceover`);
    } else {
      setAudioBase64(null);
      setAudioTrackName(null);
    }
    setActiveTab("studio");
  };

  const updateSceneField = <K extends keyof StoryboardScene>(
    sceneId: string,
    field: K,
    value: StoryboardScene[K]
  ) => {
    setStoryboard((prev) => {
      const nextScenes = prev.scenes.map((s) =>
        s.id === sceneId ? { ...s, [field]: value } : s
      );
      return {
        ...prev,
        scenes: nextScenes,
        totalDurationSec: nextScenes.reduce((sum, s) => sum + s.durationSec, 0),
      };
    });
  };

  const handleTopBarExport = () => {
    if (activeTab !== "studio") {
      setActiveTab("studio");
    }
    setExportTriggerCounter((c) => c + 1);
  };

  if (authStatus !== "authenticated") {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[#080d18] px-4 text-slate-100">
        <form
          onSubmit={(event) => void handleLogin(event)}
          className="w-full max-w-sm space-y-5 rounded-2xl border border-slate-700 bg-[#111c2d] p-8 shadow-2xl"
        >
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-blue-400">
              Neztech AI Studio
            </p>
            <h1 className="mt-2 text-2xl font-bold text-white">Sign in</h1>
            <p className="mt-2 text-sm text-slate-400">
              Enter the workspace password to access this studio.
            </p>
          </div>
          <label className="block space-y-2 text-sm font-medium">
            Workspace password
            <div className="relative">
              <input
                type={isLoginPasswordVisible ? "text" : "password"}
                autoComplete="current-password"
                value={loginPassword}
                onChange={(event) => setLoginPassword(event.target.value)}
                className="w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2.5 pr-16 text-white"
                required
                disabled={authStatus === "loading" || isLoggingIn}
              />
              <button
                type="button"
                aria-label={isLoginPasswordVisible ? "Hide password" : "Show password"}
                aria-pressed={isLoginPasswordVisible}
                onClick={() => setIsLoginPasswordVisible((visible) => !visible)}
                className="absolute inset-y-0 right-3 text-xs font-semibold text-slate-300 hover:text-white"
              >
                {isLoginPasswordVisible ? "Hide" : "Show"}
              </button>
            </div>
          </label>
          {loginError && (
            <p role="alert" className="text-sm text-red-300">{loginError}</p>
          )}
          <button
            type="submit"
            disabled={authStatus === "loading" || isLoggingIn || !loginPassword}
            className="w-full rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {authStatus === "loading"
              ? "Checking session..."
              : isLoggingIn
                ? "Signing in..."
                : "Sign in"}
          </button>
        </form>
      </main>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#080d18] text-slate-100">
      <aside className="app-sidebar w-[76px] lg:w-[250px] shrink-0 min-h-screen flex flex-col border-r border-slate-800/80 bg-[#0c1423]">
        <div className="h-[82px] px-4 lg:px-6 flex items-center gap-3 border-b border-slate-800/80">
          <div className="w-10 h-10 shrink-0 rounded-xl bg-blue-600 flex items-center justify-center shadow-lg shadow-blue-600/20">
            <Sparkles size={21} className="text-white" />
          </div>
          <div className="hidden lg:block min-w-0">
            <div className="text-[15px] font-bold tracking-tight text-white">Neztech</div>
            <div className="text-[10px] tracking-[0.18em] uppercase text-blue-400 font-semibold">AI Studio</div>
          </div>
        </div>

        <div className="px-3 lg:px-5 pt-8 pb-3">
          <p className="hidden lg:block text-[10px] uppercase tracking-[0.2em] font-semibold text-slate-500 mb-3">Workspace</p>
          <nav className="space-y-2">
            {([
              { id: "studio", label: "Product Studio" },
              { id: "queue", label: "Job Queue" },
              { id: "brands", label: "Brand Kits" },
              { id: "cost", label: "Pipeline Cost" },
              { id: "animal", label: "Creative Studio" },
            ] as const).map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  onClick={() => setActiveTab(item.id)}
                  className={`sidebar-link w-full flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-medium transition-all ${
                    active
                      ? "bg-blue-600/15 text-blue-300 border border-blue-500/20"
                      : "text-slate-400 border border-transparent hover:text-white hover:bg-slate-800/70"
                  }`}
                >
                  
                  <span className="hidden lg:inline flex-1 text-left">{item.label}</span>
                  {item.id === "queue" && jobs.length > 0 && (
                    <span className="hidden lg:inline text-[10px] rounded-full bg-blue-500/20 text-blue-300 px-2 py-0.5">
                      {jobs.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="mt-auto p-3 lg:p-5">
          <div className="hidden lg:block rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              Studio workspace
            </div>
            <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">
              Create, manage and export your AI video projects.
            </p>
          </div>
          <div className="hidden lg:block text-[10px] text-slate-600 mt-5 text-center">
            NEZTECH AI STUDIO
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1 flex flex-col">
        <header className="app-topbar sticky top-0 z-30 h-[82px] px-5 lg:px-8 flex items-center justify-between gap-4 border-b border-slate-800/80 bg-[#0b1220]/95 backdrop-blur-xl">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.2em] text-blue-400 font-semibold">Neztech workspace</p>
            <h1 className="text-lg lg:text-xl font-bold text-white tracking-tight mt-1">
              {({
                studio: "Product Studio",
                queue: "Job Queue",
                brands: "Brand Kits",
                cost: "Pipeline Cost",
                animal: "Creative Studio",
              } as const)[activeTab]}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            {loginError && (
              <span role="alert" className="hidden md:inline text-xs text-red-300">
                {loginError}
              </span>
            )}
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-400 border border-slate-800 rounded-full px-3 py-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              Workspace ready
            </div>
            <button
              type="button"
              onClick={handleTopBarExport}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white px-4 py-2.5 text-sm font-semibold shadow-lg shadow-blue-600/20 transition-all"
            >
              <Upload size={16} />
              <span className="hidden sm:inline">Export Video</span>
              <span className="sm:hidden">Export</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Sign out"
              aria-label="Sign out"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 px-3 py-2.5 text-sm font-semibold text-slate-300 hover:bg-slate-800"
            >
              <LogOut size={16} />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>
      {/* Main Content */}
      <main className="flex-1">
        {activeTab === "studio" && (
          <div className="max-w-[1440px] mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LEFT COLUMN: Product & Brief */}
            <section className="lg:col-span-3 border border-slate-200 bg-white rounded-xl p-4 space-y-5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  1. Product &amp; Brief
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Anchor renders on your exact product photo so labels stay
                  sharp.
                </p>
              </div>

              {/* Sample SKU Selector */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-700">
                  Sample Studio SKUs
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {PRODUCT_PRESETS.map((preset) => {
                    const isSelected = selectedPresetId === preset.id;
                    const failed = failedImages[preset.id];
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectPreset(preset.id)}
                        className={`p-1.5 rounded-lg border text-left transition-colors ${
                          isSelected
                            ? "border-blue-600 bg-blue-50/50"
                            : "border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <div className="aspect-square w-full rounded bg-slate-100 overflow-hidden mb-1 flex items-center justify-center">
                          {failed ? (
                            <ImageIcon className="w-5 h-5 text-slate-400" />
                          ) : (
                            <img
                              src={preset.imageUrl}
                              alt={preset.name}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedImages((prev) => ({
                                  ...prev,
                                  [preset.id]: true,
                                }))
                              }
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                        <div className="text-[11px] font-medium text-slate-800 truncate">
                          {preset.name.split(" ")[0]}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Upload Custom Photo + Subject Cutout Toggle */}
                <div className="flex items-center gap-2 pt-1">
                  <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    Upload Photo
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) =>
                        void handleProductUpload(e.target.files?.[0])
                      }
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => setIsolateProduct((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      isolateProduct
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    {isolateProduct ? "Cutout On" : "Cutout Off"}
                  </button>
                </div>
              </div>

              {/* Form Fields */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Product Name
                  </label>
                  <input
                    type="text"
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Key Benefits &amp; Claims
                  </label>
                  <textarea
                    rows={3}
                    value={productDescription}
                    onChange={(e) => setProductDescription(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs leading-relaxed rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Offer Badge
                    </label>
                    <input
                      type="text"
                      value={offerBadge}
                      onChange={(e) => setOfferBadge(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Brand Kit
                    </label>
                    <select
                      value={activeBrandKitId}
                      onChange={(e) => setActiveBrandKitId(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    >
                      {brandKits.map((kit) => (
                        <option key={kit.id} value={kit.id}>
                          {kit.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Creative Angle
                    </label>
                    <select
                      value={adAngle}
                      onChange={(e) => setAdAngle(e.target.value as AdAngle)}
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                    >
                      <option value="ugc_hook">UGC Hook</option>
                      <option value="luxury_studio">Luxury Studio</option>
                      <option value="problem_solution">
                        Problem -&gt; Solution
                      </option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Voiceover
                    </label>
                    <select
                      value={voiceName}
                      onChange={(e) =>
                        setVoiceName(e.target.value as VoiceName)
                      }
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                    >
                      <option value="Kore">Kore (Warm)</option>
                      <option value="Puck">Puck (Energetic)</option>
                      <option value="Fenrir">Fenrir (Deep)</option>
                      <option value="Zephyr">Zephyr (Bright)</option>
                      <option value="Charon">Charon (Editorial)</option>
                    </select>
                  </div>
                </div>

                {/* Aspect Ratio & Pipeline Tier */}
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Output Format
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                    {(["9:16", "1:1", "16:9"] as const).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => setAspectRatio(ratio)}
                        className={`py-1.5 text-xs font-mono font-medium rounded-md transition-colors ${
                          aspectRatio === ratio
                            ? "bg-white text-slate-900 shadow-sm"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {ratio}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Execution Mode
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setCostTier("free_stack")}
                      className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors ${
                        costTier === "free_stack"
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      $0 Free Stack
                    </button>
                    <button
                      type="button"
                      onClick={() => setCostTier("hybrid_hook")}
                      className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors ${
                        costTier === "hybrid_hook"
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      $0.28 Hybrid
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleGenerateStoryboard()}
                disabled={isGeneratingStoryboard}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors"
              >
                {isGeneratingStoryboard ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {isGeneratingStoryboard
                  ? "Drafting with Gemini..."
                  : "Generate AI Storyboard"}
              </button>
            </section>

            {/* CENTER COLUMN: Storyboard Approval Gate & Vision QA */}
            <section className="lg:col-span-5 border border-slate-200 bg-white rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    2. Storyboard &amp; QA Gate
                  </h2>
                  <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                    {storyboard.scenes.length} scenes |{" "}
                    {storyboard.totalDurationSec}s total | Est. COGS $
                    {costTier === "hybrid_hook" ? "0.28" : "0.00"}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRunQA()}
                    disabled={isRunningQA}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    {isRunningQA ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    )}
                    {isRunningQA ? "Auditing..." : "Vision QA"}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleQueueRenderJob()}
                    disabled={isQueueingJob}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    {isQueueingJob ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Layers className="w-3.5 h-3.5" />
                    )}
                    Generate Video
                  </button>
                </div>
              </div>

              {studioError && (
                <div className="mx-5 mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{studioError}</span>
                </div>
              )}

              {qaResult && (
                <div className="mx-5 mt-4 p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      {qaResult.overallStatus === "pass" ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                      )}
                      Gemini Vision QA:{" "}
                      {qaResult.overallStatus === "pass"
                        ? "Ready to Render"
                        : "Review Suggested"}
                    </div>
                    <button
                      type="button"
                      onClick={() => setQaResult(null)}
                      className="text-xs text-slate-500 hover:text-slate-900"
                    >
                      Dismiss
                    </button>
                  </div>
                  <p className="text-xs text-slate-600">{qaResult.summary}</p>
                  <div className="divide-y divide-slate-200 border-t border-slate-200 pt-1">
                    {qaResult.checks.map((c, idx) => (
                      <div
                        key={idx}
                        className="py-2 flex items-start gap-2 text-xs"
                      >
                        {c.status === "pass" && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        )}
                        {c.status === "warn" && (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        )}
                        {c.status === "fail" && (
                          <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <span className="font-medium text-slate-800">
                            {c.label}:{" "}
                          </span>
                          <span className="text-slate-600">{c.detail}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 4-Scene Editable Hairline List */}
              <div className="divide-y divide-slate-200">
                {storyboard.scenes.map((scene, idx) => {
                  const isExpanded = expandedSceneId === scene.id;
                  const isRewriting = regeneratingSceneId === scene.id;
                  return (
                    <div key={scene.id} className="p-5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSceneId(isExpanded ? "" : scene.id)
                          }
                          className="text-left flex-1 min-w-0"
                        >
                          <div className="text-xs text-slate-500 font-mono tabular-nums">
                            0{idx + 1}. {scene.role.toUpperCase()} |{" "}
                            {scene.durationSec}s | {scene.cameraPreset}
                          </div>
                          <div className="text-sm font-semibold text-slate-900 mt-0.5 truncate">
                            {scene.headline}
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5 line-clamp-1">
                            {scene.voiceover}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleRegenerateScene(scene)}
                          disabled={isRewriting}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          {isRewriting ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          Rewrite
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="pt-3 border-t border-slate-100 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-slate-600">
                                On-Screen Headline
                              </label>
                              <input
                                type="text"
                                value={scene.headline}
                                onChange={(e) =>
                                  updateSceneField(
                                    scene.id,
                                    "headline",
                                    e.target.value
                                  )
                                }
                                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 focus:outline-none focus:border-blue-600"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-slate-600">
                                Subtext Overlay
                              </label>
                              <input
                                type="text"
                                value={scene.subtext}
                                onChange={(e) =>
                                  updateSceneField(
                                    scene.id,
                                    "subtext",
                                    e.target.value
                                  )
                                }
                                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 focus:outline-none focus:border-blue-600"
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label className="block text-[11px] font-medium text-slate-600">
                              Voiceover &amp; Captions Script
                            </label>
                            <textarea
                              rows={2}
                              value={scene.voiceover}
                              onChange={(e) =>
                                updateSceneField(
                                  scene.id,
                                  "voiceover",
                                  e.target.value
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 focus:outline-none focus:border-blue-600"
                            />
                          </div>

                          <div className="grid grid-cols-3 gap-2.5">
                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-slate-600">
                                Duration ({scene.durationSec}s)
                              </label>
                              <input
                                type="range"
                                min={3}
                                max={8}
                                step={1}
                                value={scene.durationSec}
                                onChange={(e) =>
                                  updateSceneField(
                                    scene.id,
                                    "durationSec",
                                    Number(e.target.value)
                                  )
                                }
                                className="w-full accent-blue-600 mt-1"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-slate-600">
                                Camera Motion
                              </label>
                              <select
                                value={scene.cameraPreset}
                                onChange={(e) =>
                                  updateSceneField(
                                    scene.id,
                                    "cameraPreset",
                                    e.target.value as CameraPreset
                                  )
                                }
                                className="w-full px-2 py-1 text-xs rounded-md border border-slate-200 bg-white"
                              >
                                <option value="push_in">Push In</option>
                                <option value="orbit_float">Float Orbit</option>
                                <option value="pan_left">Pan Left</option>
                                <option value="cta_reveal">CTA Reveal</option>
                              </select>
                            </div>

                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-slate-600">
                                Studio Backdrop
                              </label>
                              <select
                                value={scene.backdropStyle}
                                onChange={(e) =>
                                  updateSceneField(
                                    scene.id,
                                    "backdropStyle",
                                    e.target.value as BackdropStyle
                                  )
                                }
                                className="w-full px-2 py-1 text-xs rounded-md border border-slate-200 bg-white"
                              >
                                <option value="sunlit_travertine">
                                  Sunlit Travertine
                                </option>
                                <option value="studio_light">
                                  Studio Light
                                </option>
                                <option value="moody_slate">Moody Slate</option>
                                <option value="sage_mist">Sage Mist</option>
                              </select>
                            </div>
                          </div>

                          {scene.role === "cta" && (
                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-slate-600">
                                Final CTA Button Label
                              </label>
                              <input
                                type="text"
                                value={storyboard.ctaLabel}
                                onChange={(e) =>
                                  setStoryboard((prev) => ({
                                    ...prev,
                                    ctaLabel: e.target.value,
                                  }))
                                }
                                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 focus:outline-none focus:border-blue-600"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* RIGHT COLUMN: Live Canvas Compositor & Export */}
            <div className="lg:col-span-4 lg:sticky lg:top-20">
              <VideoPreviewStage
                storyboard={storyboard}
                brandKit={activeBrandKit}
                aspectRatio={aspectRatio}
                productImageUrl={productImageUrl}
                isolateProduct={isolateProduct}
                voiceName={voiceName}
                audioBase64={audioBase64}
                audioMimeType={audioMimeType}
                audioTrackName={audioTrackName}
                onSynthesizeAudio={handleSynthesizeAudio}
                onUploadAudio={handleAudioUpload}
                onClearAudio={handleClearAudio}
                isSynthesizingAudio={isSynthesizingAudio}
                audioError={audioError}
                exportTriggerCounter={exportTriggerCounter}
              />
            </div>
          </div>
        )}
        {activeTab === "animal" && <AnimalStudioView />}
        {activeTab === "queue" && (
          <JobQueueView
            jobs={jobs}
            isLoading={isLoadingJobs}
            onRetryJob={(id) => void handleRetryJob(id)}
            onDeleteJob={(id) => void handleDeleteJob(id)}
            onLoadJobIntoStudio={handleLoadJobIntoStudio}
            onCreateNewJob={() => void handleQueueRenderJob()}
          />
        )}

        {activeTab === "brands" && (
          <BrandKitsView
            brandKits={brandKits}
            activeBrandKitId={activeBrandKitId}
            onSelectBrandKit={(id) => setActiveBrandKitId(id)}
            onSaveBrandKit={(kit) =>
              setBrandKits((prev) => [kit, ...prev])
            }
          />
        )}

        {activeTab === "cost" && <CostBlueprintView />}
      </main>
      </div>
    </div>
  );
}




