export type AspectRatio = "9:16" | "1:1" | "16:9";

export type AdAngle = "ugc_hook" | "luxury_studio" | "problem_solution";

export type CameraPreset = "push_in" | "orbit_float" | "pan_left" | "cta_reveal";

export type BackdropStyle =
  | "sunlit_travertine"
  | "studio_light"
  | "moody_slate"
  | "sage_mist";

export type VoiceName = "Kore" | "Puck" | "Fenrir" | "Zephyr" | "Charon";

export type SceneRole = "hook" | "demo" | "proof" | "cta";

export interface StoryboardScene {
  id: string;
  role: SceneRole;
  title: string;
  headline: string;
  subtext: string;
  voiceover: string;
  durationSec: number;
  cameraPreset: CameraPreset;
  backdropStyle: BackdropStyle;
  searchTags: string;
}

export interface StoryboardPlan {
  productName: string;
  offerBadge: string;
  ctaLabel: string;
  totalDurationSec: number;
  scenes: StoryboardScene[];
}

export interface VisionQACheck {
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface VisionQAResult {
  overallStatus: "pass" | "needs_review";
  summary: string;
  checks: VisionQACheck[];
}

export interface BrandKit {
  id: string;
  name: string;
  primaryColor: string;
  surfaceColor: string;
  textColor: string;
  defaultOffer: string;
  defaultCta: string;
  logoDataUrl: string | null;
}

export interface ProductPreset {
  id: string;
  name: string;
  category: string;
  description: string;
  offerBadge: string;
  imageUrl: string;
  defaultAngle: AdAngle;
  defaultBackdrop: BackdropStyle;
  brandKitId: string;
  scenes: StoryboardScene[];
}

export type JobStepStatus = "pending" | "running" | "completed" | "failed";

export interface JobStep {
  key: "storyboard" | "tts_audio" | "scene_staging" | "compositor";
  label: string;
  status: JobStepStatus;
  durationMs: number | null;
  detail: string;
}

export interface RenderJob {
  id: string;
  productName: string;
  aspectRatio: AspectRatio;
  adAngle: AdAngle;
  voiceName: VoiceName;
  costTier: "free_stack" | "hybrid_hook";
  estimatedCostUsd: number;
  status: "queued" | "processing" | "completed" | "failed";
  attempts: number;
  createdAt: string;
  updatedAt: string;
  error: string | null;
  audioBase64: string | null;
  storyboard: StoryboardPlan;
  steps: JobStep[];
}
