import assert from "node:assert/strict";
import test from "node:test";
import { parseGeneratedAdStoryboardResponse } from "./gemini.ts";
import { parseCreativeStoryboardResponse } from "./creativeStoryboard.ts";

const longVideoInput = {
  prompt: "A hiker discovers a hidden waterfall.",
  durationSec: 180,
  visualStyle: "Cinematic realism",
  aspectRatio: "9:16",
  sceneDurations: Array.from({ length: 15 }, () => 12),
};

const creativeScene = (sceneNumber: number) => ({
  title: `Scene ${sceneNumber}`,
  action: `The hiker continues the journey in scene ${sceneNumber}.`,
  visualPrompt: `Cinematic shot of the same hiker, scene ${sceneNumber}.`,
  camera: "Slow tracking shot",
  dialogue: "",
});

test("long-video planning rejects empty and incomplete model responses", () => {
  assert.throws(
    () => parseCreativeStoryboardResponse("", longVideoInput),
    /returned no storyboard content/
  );
  assert.throws(
    () =>
      parseCreativeStoryboardResponse(
        JSON.stringify({ title: "Short response", scenes: [creativeScene(1)] }),
        longVideoInput
      ),
    /incomplete storyboard/
  );
});

test("long-video planning uses complete generated scene text and backend durations", () => {
  const storyboard = parseCreativeStoryboardResponse(
    JSON.stringify({
      title: "Hidden Waterfall",
      scenes: longVideoInput.sceneDurations.map((_, index) =>
        creativeScene(index + 1)
      ),
    }),
    longVideoInput
  );

  assert.equal(storyboard.scenes.length, 15);
  assert.equal(storyboard.totalDurationSec, 180);
  assert.equal(storyboard.scenes[0].visualPrompt, "Cinematic shot of the same hiker, scene 1.");
  assert.equal(storyboard.scenes[14].durationSec, 12);
});

test("product-ad script generation rejects empty, incomplete, or blank scene output", () => {
  const params = { productName: "Trail Bottle", offerBadge: "20% OFF" };

  assert.throws(
    () => parseGeneratedAdStoryboardResponse("", params),
    /returned no storyboard content/
  );
  assert.throws(
    () =>
      parseGeneratedAdStoryboardResponse(
        JSON.stringify({ scenes: [] }),
        params
      ),
    /incomplete storyboard/
  );

  const scenes = ["hook", "demo", "proof", "cta"].map((role, index) => ({
    role,
    title: `Scene ${index + 1}`,
    headline: `Headline ${index + 1}`,
    subtext: `Supporting text ${index + 1}`,
    voiceover: `Generated voiceover line ${index + 1}.`,
    durationSec: 5,
    cameraPreset: "push_in",
    backdropStyle: "studio_light",
    searchTags: "trail bottle outdoors",
  }));
  scenes[2].voiceover = " ";

  assert.throws(
    () =>
      parseGeneratedAdStoryboardResponse(
        JSON.stringify({ ctaLabel: "Shop Now", scenes }),
        params
      ),
    /omitted the voiceover for scene 3/
  );
});
