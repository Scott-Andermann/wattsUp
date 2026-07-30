import type { FlavorProvider } from "@/game/storyEmbellish";
import { mulberry32, seedFromSignature } from "@/game/storySignature";
import type { LandmarkArchetype, Stage } from "@/utilities/types";

/**
 * FUTURE — LLM / backend proxy integration
 * ----------------------------------------
 * Replace `stubFlavorProvider` (or swap the argument passed into
 * `embellishStage`) with a client that calls a **backend proxy**
 * (Cloud Function / similar). The proxy holds the LLM API key; the app must
 * never ship keys on-device.
 *
 * Suggested request body:
 *   { theme, landmarks: [{ name, archetype, durationSec }] }
 * Suggested response:
 *   string[]  // one flavor line per landmark, same order
 *
 * Keep using `embellishStage` + its timeout/fallback so a slow or offline
 * provider never blocks the ride. Optional later: cache flavors by
 * `workoutSignature`.
 */

export const DEV_STUB_DELAY_MS = 1000;

const LINES: Record<LandmarkArchetype, readonly string[]> = {
  warmup: [
    "Legs wake up on quiet pavement.",
    "Easy spin — the road opens ahead.",
    "Shake out the sleep; save the matches.",
  ],
  climb: [
    "Gradient bites; settle into the grind.",
    "The slope refuses to yield — hold steady.",
    "Push through the long drag; summit waits.",
  ],
  sprint: [
    "Snap the pedals — this one is short.",
    "All in for the jump; then breathe.",
    "Attack now; the gap opens.",
  ],
  tempo: [
    "Hold the false flat; don't fade.",
    "Steady pressure into the headwind.",
    "Rhythm over the rolling plateau.",
  ],
  recovery: [
    "Ease off; refill for the next blow.",
    "Spin soft through the shaded hollow.",
    "Feed zone — take what you need.",
  ],
  cooldown: [
    "Spin home; the hard work is done.",
    "Long descent — let the heart settle.",
    "Cafe stop energy: soft pedals only.",
  ],
};

export interface StubFlavorOptions {
  /** Override delay. Defaults to DEV_STUB_DELAY_MS in __DEV__, else 0. */
  delayMs?: number;
}

/** Pure, deterministic flavor lines for a stage — no async, no delay. */
export function buildStubFlavors(stage: Stage): string[] {
  const rng = mulberry32(seedFromSignature(stage.workoutSignature));
  // Burn one draw so theme selection in generateStage and flavor draws diverge
  // when seeded from the same signature family; flavors still stay stable.
  rng();

  return stage.landmarks.map((landmark) => {
    const pool = LINES[landmark.archetype];
    const line = pool[Math.floor(rng() * pool.length)] as string;
    return `${line} (${stage.theme})`;
  });
}

export function createStubFlavorProvider(
  options: StubFlavorOptions = {}
): FlavorProvider {
  const delayMs =
    options.delayMs ??
    (typeof __DEV__ !== "undefined" && __DEV__ ? DEV_STUB_DELAY_MS : 0);

  return async (stage) => {
    if (delayMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    }
    return buildStubFlavors(stage);
  };
}

/** Default app provider: delayed in __DEV__, instant in release. */
export const stubFlavorProvider: FlavorProvider = createStubFlavorProvider();
