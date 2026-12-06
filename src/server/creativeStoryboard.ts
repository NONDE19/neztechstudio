import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import {
  buildSceneDurations,
  MAX_SCENE_DURATION_SEC,
  MIN_SCENE_DURATION_SEC,
} from "./videoDuration.ts";
import { parseGeminiJsonResponse } from "./geminiStructuredOutput.ts";

export type CreativeScene = {
  sceneNumber: number;
  title: string;
  action: string;
  visualPrompt: string;
  camera: string;
  dialogue: string;
  durationSec: number;
};

export type CreativeStoryboard = {
  title: string;
  subject: string;
  visualStyle: string;
  aspectRatio: string;
  targetDurationSec: number;
  totalDurationSec: number;
  sceneCount: number;
  scenes: CreativeScene[];
};

export function parseCreativeStoryboardResponse(
  text: string | undefined,
  input: {
    prompt: string;
    durationSec: number;
    visualStyle: string;
    aspectRatio: string;
    sceneDurations: number[];
  }
): CreativeStoryboard {
  const parsed = parseGeminiJsonResponse<{
    title?: unknown;
    scenes?: Array<Partial<CreativeScene>>;
  }>(text, "storyboard");

  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.scenes)) {
    throw new Error("Gemini returned an invalid storyboard structure. Please try again.");
  }

  if (
    parsed.scenes.length !== input.sceneDurations.length ||
    parsed.scenes.some(
      (scene) => !scene || typeof scene !== "object" || Array.isArray(scene)
    )
  ) {
    throw new Error(
      `Gemini returned an incomplete storyboard. Expected ${input.sceneDurations.length} scenes; please try again.`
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

  const scenes: CreativeScene[] = input.sceneDurations.map(
    (sceneDuration, index) => {
      const source = parsed.scenes![index];
      const sceneNumber = index + 1;

      return {
        sceneNumber,
        title: requiredText(source.title, "title", sceneNumber).slice(0, 100),
        action: requiredText(source.action, "action", sceneNumber).slice(0, 600),
        visualPrompt: requiredText(source.visualPrompt, "visual prompt", sceneNumber).slice(
          0,
          2000
        ),
        camera: requiredText(source.camera, "camera direction", sceneNumber).slice(
          0,
          200
        ),
        dialogue:
          typeof source.dialogue === "string" ? source.dialogue.trim().slice(0, 500) : "",
        durationSec: sceneDuration,
      };
    }
  );

  return {
    title:
      typeof parsed.title === "string" && parsed.title.trim()
        ? parsed.title.trim().slice(0, 120)
        : "Creative video storyboard",
    subject: input.prompt,
    visualStyle: input.visualStyle,
    aspectRatio: input.aspectRatio,
    targetDurationSec: input.durationSec,
    totalDurationSec: scenes.reduce(
      (total, scene) => total + scene.durationSec,
      0
    ),
    sceneCount: scenes.length,
    scenes,
  };
}

const ALLOWED_RATIOS = new Set([
  "16:9",
  "9:16",
  "1:1",
  "4:3",
  "3:4",
  "21:9",
]);

export async function createCreativeStoryboard(input: {
  prompt: string;
  durationSec: number;
  visualStyle: string;
  aspectRatio: string;
}): Promise<CreativeStoryboard> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!apiKey) {
    const error = new Error(
      "GEMINI_API_KEY is not configured. Add it to your local .env file."
    ) as Error & { statusCode?: number };

    error.statusCode = 400;
    throw error;
  }

  const prompt = input.prompt.trim().slice(0, 4000);
  const duration = input.durationSec;
  const style = input.visualStyle.trim().slice(0, 120) || "Follow the description";
  const aspectRatio = ALLOWED_RATIOS.has(input.aspectRatio)
    ? input.aspectRatio
    : "9:16";

  if (!prompt) {
    const error = new Error("Please describe the video you want to create.") as
      Error & { statusCode?: number };

    error.statusCode = 400;
    throw error;
  }

  let sceneDurations: number[];
  try {
    sceneDurations = buildSceneDurations(duration);
  } catch (cause) {
    const error = new Error(
      cause instanceof Error ? cause.message : "Invalid video duration."
    ) as Error & { statusCode?: number };

    error.statusCode = 400;
    throw error;
  }

  if (!ALLOWED_RATIOS.has(aspectRatio)) {
    const error = new Error("Unsupported video aspect ratio.") as
      Error & { statusCode?: number };

    error.statusCode = 400;
    throw error;
  }

  const sceneCount = sceneDurations.length;

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion: "v1beta",
      timeout: 90000,
    },
  });

  const plannerPrompt = `Create a high-quality, coherent video storyboard.

VIDEO IDEA:
${prompt}

VISUAL STYLE:
${style}

ASPECT RATIO:
${aspectRatio}

TARGET DURATION:
${duration} seconds

REQUIRED NUMBER OF SCENES:
${sceneCount}

REQUIRED SCENE DURATIONS IN ORDER:
${sceneDurations.join(", ")} seconds

SUBJECT SUPPORT:
The video may involve real or fictional people, animals, characters, products,
objects, vehicles, environments, educational demonstrations, advertisements,
comedy, action, storytelling or any other creative subject.

STORY REQUIREMENTS:
- Make the scenes form one coherent video with a clear beginning, middle and ending.
- Every scene must continue naturally from the preceding scene.
- Maintain consistent character identity, age appearance, clothing, colors,
  body features, accessories and other defining visual traits.
- Keep locations, lighting, props and environmental details consistent when
  scenes share the same setting.
- Describe visible actions clearly and physically.
- Avoid abrupt changes in subject appearance or scene continuity.
- Use suitable camera shots and camera movement.
- Provide a standalone detailed visualPrompt for each scene that can be
  submitted independently to a text-to-video generator.
- Avoid unnecessary text overlays, captions, watermarks and logos.
- Dialogue should be short and natural when needed. Leave dialogue empty
  for scenes without spoken words.
- The final scene should deliver a meaningful ending or conclusion.
- Make the story suitable for general audiences unless the idea itself
  clearly requires another suitable tone.
- Never claim that a still image is a generated video.

DURATION REQUIREMENTS:
- Produce exactly ${sceneCount} scenes.
- Assign scene durations in the exact order listed above.
- Every scene must be between ${MIN_SCENE_DURATION_SEC} and ${MAX_SCENE_DURATION_SEC} seconds.
- Scene durations must total exactly ${duration} seconds.

Return only the requested structured storyboard.`;

  const response = await ai.models.generateContent({
    model: "gemini-3.8-flash",
    contents: plannerPrompt,
    config: {
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.LOW,
      },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          scenes: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                action: { type: Type.STRING },
                visualPrompt: { type: Type.STRING },
                camera: { type: Type.STRING },
                dialogue: { type: Type.STRING },
              },
              required: [
                "title",
                "action",
                "visualPrompt",
                "camera",
                "dialogue",
              ],
            },
          },
        },
        required: ["title", "scenes"],
      },
    },
  });

  return parseCreativeStoryboardResponse(response.text, {
    prompt,
    durationSec: duration,
    visualStyle: style,
    aspectRatio,
    sceneDurations,
  });
}

