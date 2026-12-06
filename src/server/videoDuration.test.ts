import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSceneDurations,
  MAX_CREATIVE_DURATION_SEC,
  MAX_SCENE_DURATION_SEC,
  MIN_CREATIVE_DURATION_SEC,
  MIN_SCENE_DURATION_SEC,
} from "./videoDuration.ts";

test("builds a 180-second storyboard from provider-sized clips", () => {
  const durations = buildSceneDurations(180);

  assert.equal(durations.length, 15);
  assert.equal(durations.reduce((sum, duration) => sum + duration, 0), 180);
  assert.ok(durations.every(
    (duration) =>
      duration >= MIN_SCENE_DURATION_SEC &&
      duration <= MAX_SCENE_DURATION_SEC
  ));
});

test("supports the maximum storyboard duration without exceeding clip limits", () => {
  const durations = buildSceneDurations(MAX_CREATIVE_DURATION_SEC);

  assert.equal(durations.reduce((sum, duration) => sum + duration, 0), 300);
  assert.ok(durations.every((duration) => duration <= MAX_SCENE_DURATION_SEC));
});

test("rejects durations below three minutes or above the configured maximum", () => {
  assert.throws(() => buildSceneDurations(MIN_CREATIVE_DURATION_SEC - 1));
  assert.throws(() => buildSceneDurations(MAX_CREATIVE_DURATION_SEC + 1));
  assert.throws(() => buildSceneDurations(180.5));
});
