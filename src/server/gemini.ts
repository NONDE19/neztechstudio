import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type {
  AdAngle,
  AspectRatio,
  StoryboardPlan,
  StoryboardScene,
  VisionQAResult,
  VoiceName,
} from "../types.ts";
import { parseGeminiJsonResponse } from "./geminiStructuredOutput.ts";

const ALLOWED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);

function getAiClient(timeoutMs?: number): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Add your key in Settings > Secrets to enable live Gemini storyboard, Vision QA, and TTS generation."
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion: "v1beta",
      ...(timeoutMs ? { timeout: timeoutMs } : {}),
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export function parseDataUrlImage(dataUrl?: string | null): {
  mimeType: string;
  data: string;
} | null {
  if (!dataUrl || typeof dataUrl !== "string") return null;
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
    dataUrl.trim()
  );
  if (!match) return null;
  const mimeType = match[1];
  const data = match[2];
  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) return null;
  // Cap raw base64 payload at ~6MB
  if (data.length > 8_000_000) return null;
  return { mimeType, data };
}

export async function generateStoryboardWithGemini(params: {
  productName: string;
  productDescription: string;
  offerBadge: string;
  adAngle: AdAngle;
  aspectRatio: AspectRatio;
  imageDataUrl?: string | null;
}): Promise<StoryboardPlan> {
  const ai = getAiClient(90_000);

  const angleDescriptions: Record<AdAngle, string> = {
    ugc_hook:
      "Fast-paced UGC direct-response hook: open with a relatable frustration or surprising visual claim in the first 3 seconds, show quick tactile proof, close with urgency.",
    luxury_studio:
      "Minimalist editorial luxury showcase: calm confident pacing, sensory ingredient/material cues, elevated typography, subtle scarcity CTA.",
    problem_solution:
      "Problem -> Agitation -> Product Reveal -> Proof -> Offer: clear conversion funnel tailored for Meta and TikTok cold traffic.",
  };

  const promptText = `Create a tight 4-scene direct-response product video ad storyboard for "${params.productName}".
Product details: ${params.productDescription || "Consumer DTC physical product."}
Offer badge: "${params.offerBadge || "LIMITED OFFER"}"
Target aspect ratio: ${params.aspectRatio}
Creative angle: ${angleDescriptions[params.adAngle]}

Rules:
- Exactly 4 scenes in order with roles: "hook", "demo", "proof", "cta".
- Headlines must be crisp (2 to 5 words max) so they fit safely inside ${params.aspectRatio} mobile safe zones without wrapping awkwardly.
- Subtext must be 4 to 9 words max.
- Each voiceover line must be natural, spoken in 3 to 6 seconds (~8 to 16 words).
- durationSec must be between 3 and 7 seconds per scene (integer).
- Choose cameraPreset from: "push_in", "orbit_float", "pan_left", "cta_reveal" (use "cta_reveal" for the final cta scene).
- Choose backdropStyle from: "sunlit_travertine", "studio_light", "moody_slate", "sage_mist".
- Provide 2-3 stock B-roll search keywords in searchTags for deterministic fallback staging.`;

  const imagePart = parseDataUrlImage(params.imageDataUrl);
  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];
  if (imagePart) {
    parts.push({ inlineData: imagePart });
  }
  parts.push({ text: promptText });

  const response = await ai.models.generateContent({
    model: "gemini-3.8-flash",
    contents: { parts },
    config: {
      systemInstruction:
        "You are an expert DTC performance creative director. Output strictly valid JSON matching the requested schema.",
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      maxOutputTokens: 4096,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          ctaLabel: {
            type: Type.STRING,
            description: "Short 2-3 word CTA button text like Shop Now or Claim 25% Off",
          },
          scenes: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                role: { type: Type.STRING },
                title: { type: Type.STRING },
                headline: { type: Type.STRING },
                subtext: { type: Type.STRING },
                voiceover: { type: Type.STRING },
                durationSec: { type: Type.INTEGER },
                cameraPreset: { type: Type.STRING },
                backdropStyle: { type: Type.STRING },
                searchTags: { type: Type.STRING },
              },
              required: [
                "role",
                "title",
                "headline",
                "subtext",
                "voiceover",
                "durationSec",
                "cameraPreset",
                "backdropStyle",
                "searchTags",
              ],
            },
          },
        },
        required: ["ctaLabel", "scenes"],
      },
    },
  });

  return parseGeneratedAdStoryboardResponse(response.text, {
    productName: params.productName,
    offerBadge: params.offerBadge,
  });
}

export function parseGeneratedAdStoryboardResponse(
  text: string | undefined,
  params: { productName: string; offerBadge: string }
): StoryboardPlan {
  const parsed = parseGeminiJsonResponse<{
    ctaLabel?: unknown;
    scenes?: Array<Partial<StoryboardScene>>;
  }>(text, "storyboard");

  const roles: StoryboardScene["role"][] = ["hook", "demo", "proof", "cta"];
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.scenes)) {
    throw new Error("Gemini returned an invalid storyboard structure. Please try again.");
  }

  if (
    parsed.scenes.length !== roles.length ||
    parsed.scenes.some(
      (scene) => !scene || typeof scene !== "object" || Array.isArray(scene)
    )
  ) {
    throw new Error(
      `Gemini returned an incomplete storyboard. Expected ${roles.length} scenes; please try again.`
    );
  }

  const requiredText = (value: unknown, field: string, sceneNumber: number) => {
    if (typeof value !== "string" || !value.trim()) {
      throw new Error(
        `Gemini omitted the ${field} for scene ${sceneNumber}. Please try again.`
      );
    }

    return value.trim();
  };
  const validCameras = new Set(["push_in", "orbit_float", "pan_left", "cta_reveal"]);
  const validBackdrops = new Set([
    "sunlit_travertine",
    "studio_light",
    "moody_slate",
    "sage_mist",
  ]);
  const normalizedScenes: StoryboardScene[] = roles.map((fallbackRole, idx) => {
    const sceneNumber = idx + 1;
    const scene = parsed.scenes![idx];
    const duration = Number(scene.durationSec);

    return {
      id: `scene-${sceneNumber}`,
      role: roles.includes(scene.role as StoryboardScene["role"])
        ? (scene.role as StoryboardScene["role"])
        : fallbackRole,
      title: requiredText(scene.title, "title", sceneNumber).slice(0, 40),
      headline: requiredText(scene.headline, "headline", sceneNumber).slice(0, 48),
      subtext: requiredText(scene.subtext, "subtext", sceneNumber).slice(0, 80),
      voiceover: requiredText(scene.voiceover, "voiceover", sceneNumber).slice(0, 220),
      durationSec: Math.min(8, Math.max(3, Math.round(duration || 4))),
      cameraPreset: validCameras.has(String(scene.cameraPreset))
        ? (scene.cameraPreset as StoryboardScene["cameraPreset"])
        : idx === 3
          ? "cta_reveal"
          : "push_in",
      backdropStyle: validBackdrops.has(String(scene.backdropStyle))
        ? (scene.backdropStyle as StoryboardScene["backdropStyle"])
        : "sunlit_travertine",
      searchTags: String(scene.searchTags || "minimalist studio product").slice(0, 60),
    };
  });

  return {
    productName: params.productName,
    offerBadge: params.offerBadge,
    ctaLabel:
      typeof parsed.ctaLabel === "string" && parsed.ctaLabel.trim()
        ? parsed.ctaLabel.trim().slice(0, 24)
        : "Shop Now",
    totalDurationSec: normalizedScenes.reduce(
      (sum, scene) => sum + scene.durationSec,
      0
    ),
    scenes: normalizedScenes,
  };
}

export async function regenerateSingleSceneWithGemini(params: {
  productName: string;
  adAngle: AdAngle;
  scene: StoryboardScene;
  allScenes: StoryboardScene[];
}): Promise<StoryboardScene> {
  const ai = getAiClient(90_000);

  const prompt = `Rewrite ONLY scene "${params.scene.role}" (${params.scene.title}) for product "${params.productName}" (${params.adAngle} angle).
Current scene:
- Headline: ${params.scene.headline}
- Subtext: ${params.scene.subtext}
- Voiceover: ${params.scene.voiceover}
Other scenes in this ad for continuity:
${params.allScenes
  .map((s) => `[${s.role}] ${s.headline} â€” "${s.voiceover}"`)
  .join("\n")}

Produce a fresher, punchier alternative variation while keeping headline <= 5 words and voiceover 8-16 words.`;

  const response = await ai.models.generateContent({
    model: "gemini-3.8-flash",
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          headline: { type: Type.STRING },
          subtext: { type: Type.STRING },
          voiceover: { type: Type.STRING },
          cameraPreset: { type: Type.STRING },
          backdropStyle: { type: Type.STRING },
          searchTags: { type: Type.STRING },
        },
        required: [
          "headline",
          "subtext",
          "voiceover",
          "cameraPreset",
          "backdropStyle",
          "searchTags",
        ],
      },
    },
  });

  const parsed = parseGeminiJsonResponse<Partial<StoryboardScene>>(
    response.text,
    "scene rewrite"
  );
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Gemini returned an invalid scene rewrite. Please try again.");
  }
  const requiredText = (value: unknown, field: string) => {
    if (typeof value !== "string" || !value.trim()) {
      throw new Error(`Gemini omitted the rewritten scene ${field}. Please try again.`);
    }

    return value.trim();
  };
  const headline = requiredText(parsed.headline, "headline");
  const subtext = requiredText(parsed.subtext, "subtext");
  const voiceover = requiredText(parsed.voiceover, "voiceover");
  const validCameras = new Set(["push_in", "orbit_float", "pan_left", "cta_reveal"]);
  const validBackdrops = new Set([
    "sunlit_travertine",
    "studio_light",
    "moody_slate",
    "sage_mist",
  ]);

  return {
    ...params.scene,
    headline: headline.slice(0, 48),
    subtext: subtext.slice(0, 80),
    voiceover: voiceover.slice(0, 220),
    cameraPreset: validCameras.has(String(parsed.cameraPreset))
      ? (parsed.cameraPreset as StoryboardScene["cameraPreset"])
      : params.scene.cameraPreset,
    backdropStyle: validBackdrops.has(String(parsed.backdropStyle))
      ? (parsed.backdropStyle as StoryboardScene["backdropStyle"])
      : params.scene.backdropStyle,
    searchTags: String(parsed.searchTags || params.scene.searchTags).slice(0, 60),
  };
}

export async function runVisionQAWithGemini(params: {
  storyboard: StoryboardPlan;
  aspectRatio: AspectRatio;
  imageDataUrl?: string | null;
}): Promise<VisionQAResult> {
  const ai = getAiClient();
  const imagePart = parseDataUrlImage(params.imageDataUrl);

  const prompt = `Audit this ${params.aspectRatio} product ad storyboard for production readiness, safe-zone legibility, SKU label preservation, and FTC/ad-policy compliance.
Product: ${params.storyboard.productName}
Offer: ${params.storyboard.offerBadge}
Scenes:
${params.storyboard.scenes
  .map(
    (s, i) =>
      `${i + 1}. [${s.role}] (${s.durationSec}s, ${s.cameraPreset}): Headline="${s.headline}" | Sub="${s.subtext}" | VO="${s.voiceover}"`
  )
  .join("\n")}

Evaluate 4 concise checks:
1. SKU & Label Legibility (based on image clarity/framing or product description)
2. Mobile Safe-Zone Copy Length (whether headlines/subtext fit without truncation)
3. Direct-Response Hook Pacing (whether scene 1 hooks within 3-4s)
4. Ad Policy & Claims Safety (no unsubstantiated medical/deceptive fake testimonial claims)`;

  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];
  if (imagePart) {
    parts.push({ inlineData: imagePart });
  }
  parts.push({ text: prompt });

  const response = await ai.models.generateContent({
    model: "gemini-3.8-flash",
    contents: { parts },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          overallStatus: { type: Type.STRING },
          summary: { type: Type.STRING },
          checks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
                status: { type: Type.STRING },
                detail: { type: Type.STRING },
              },
              required: ["label", "status", "detail"],
            },
          },
        },
        required: ["overallStatus", "summary", "checks"],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? "{}").trim()) as Partial<VisionQAResult>;
  const checks = (Array.isArray(parsed.checks) ? parsed.checks : []).map((c) => ({
    label: String(c.label || "Check"),
    status: (c.status === "pass" || c.status === "warn" || c.status === "fail"
      ? c.status
      : "pass") as "pass" | "warn" | "fail",
    detail: String(c.detail || ""),
  }));

  return {
    overallStatus:
      parsed.overallStatus === "needs_review" ||
      checks.some((c) => c.status === "fail")
        ? "needs_review"
        : "pass",
    summary: String(parsed.summary || "Storyboard QA completed."),
    checks,
  };
}

export async function generateVoiceoverWithGeminiTTS(params: {
  script: string;
  voiceName: VoiceName;
  styleHint?: string;
}): Promise<{ audioBase64: string; mimeType: string }> {
  const ai = getAiClient();
  const cleanScript = params.script.trim().slice(0, 1500);

  if (!cleanScript) {
    const err = new Error("Voiceover script cannot be empty.") as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const interaction = await ai.interactions.create({
    model: "gemini-3.8-flash-lite-tts",
    input: [
      {
        type: "user_input",
        content: [
          {
            type: "text",
            text: cleanScript,
            annotations: [
              {
                type: "speech_metadata",
                style:
                  params.styleHint ||
                  "Crisp, confident, natural modern product ad narrator",
              },
            ],
          },
        ],
      },
    ],
    response_format: {
      type: "audio",
    },
    generation_config: {
      speech_config: [
        {
          voice: params.voiceName || "Kore",
        },
      ],
    },
  });

  const audio = interaction.output_audio;

  if (!audio?.data) {
    const err = new Error(
      "Gemini TTS returned no audio data for this script."
    ) as Error & { statusCode?: number };
    err.statusCode = 502;
    throw err;
  }

  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || "audio/wav",
  };
}


