export const MIN_CREATIVE_DURATION_SEC = 180;
export const MAX_CREATIVE_DURATION_SEC = 300;
export const MAX_SCENE_DURATION_SEC = 12;
export const MIN_SCENE_DURATION_SEC = 4;

export function buildSceneDurations(durationSec: number): number[] {
  if (
    !Number.isInteger(durationSec) ||
    durationSec < MIN_CREATIVE_DURATION_SEC ||
    durationSec > MAX_CREATIVE_DURATION_SEC
  ) {
    throw new Error(
      `Video duration must be between ${MIN_CREATIVE_DURATION_SEC} and ${MAX_CREATIVE_DURATION_SEC} seconds.`
    );
  }

  const sceneCount = Math.ceil(durationSec / MAX_SCENE_DURATION_SEC);
  const baseDuration = Math.floor(durationSec / sceneCount);
  const remainder = durationSec % sceneCount;

  return Array.from(
    { length: sceneCount },
    (_, index) => baseDuration + (index < remainder ? 1 : 0)
  );
}
