import { GoogleGenAI, Type } from "@google/genai";

export type AnimalScene = {
  title: string;
  action: string;
  visualPrompt: string;
  camera: string;
  dialogue: string;
  durationSec: number;
};

export type AnimalStoryboard = {
  title: string;
  animal: string;
  style: string;
  totalDurationSec: number;
  scenes: AnimalScene[];
};

export async function createAnimalStoryboard(input: {
  animal: string;
  action: string;
  style: string;
  durationSec: number;
  aspectRatio: string;
}): Promise<AnimalStoryboard> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const error = new Error("GEMINI_API_KEY is not configured. Add it to your local .env file.");
    (error as Error & { statusCode?: number }).statusCode = 400;
    throw error;
  }

  const ai = new GoogleGenAI({ apiKey });
  const duration = Math.max(5, Math.min(60, Math.round(input.durationSec || 15)));
  const prompt = `Create a coherent, entertaining AI animal video plan.
Animal: ${input.animal}
Main action: ${input.action}
Visual style: ${input.style}
Target duration: ${duration} seconds
Aspect ratio: ${input.aspectRatio}

Create exactly 4 sequential scenes that together tell one continuous visual story.
For each scene provide:
- title: short scene title
- action: precise visible movement/action the animal performs
- visualPrompt: detailed standalone text-to-video prompt describing the animal, environment, lighting, movement and continuity. Do not include text overlays or logos.
- camera: camera movement such as close-up, tracking shot, wide shot, orbit or low angle
- dialogue: optional short funny spoken line; empty string if not needed
- durationSec: integer duration. Scene durations must total approximately ${duration} seconds.

Keep the animal's species, fur/feather/scale colors, clothing/accessories and appearance consistent in all scenes.
For dancing, describe actual body movement, rhythm, footwork and expressive motion.
Make the result suitable for general audiences. Do not claim that a still image is a generated video.`;

  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: prompt,
    config: {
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
                durationSec: { type: Type.INTEGER }
              },
              required: ["title", "action", "visualPrompt", "camera", "dialogue", "durationSec"]
            }
          }
        },
        required: ["title", "scenes"]
      }
    }
  });

  const parsed = JSON.parse((response.text || "{}").trim()) as {
    title?: string;
    scenes?: Partial<AnimalScene>[];
  };
  const scenes = (parsed.scenes || []).slice(0, 4).map((s, i) => ({
    title: String(s.title || `Scene ${i + 1}`).slice(0, 80),
    action: String(s.action || input.action).slice(0, 500),
    visualPrompt: String(s.visualPrompt || `${input.animal}, ${input.action}, ${input.style}`).slice(0, 1800),
    camera: String(s.camera || "cinematic tracking shot").slice(0, 120),
    dialogue: String(s.dialogue || "").slice(0, 240),
    durationSec: Math.max(2, Math.min(20, Math.round(Number(s.durationSec) || duration / 4)))
  }));
  if (!scenes.length) throw new Error("The AI returned an empty animal storyboard.");

  return {
    title: String(parsed.title || `${input.animal} video`).slice(0, 100),
    animal: input.animal,
    style: input.style,
    totalDurationSec: scenes.reduce((sum, scene) => sum + scene.durationSec, 0),
    scenes
  };
}
