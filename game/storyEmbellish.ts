import type { Stage } from "@/utilities/types";

/**
 * Supplies one flavor string per landmark, in order. The only impure seam in
 * `/game`. Deliberately injected so this module stays testable and the app
 * works with no provider at all.
 *
 * FUTURE: production should pass a provider that calls a backend proxy (LLM
 * key server-side). See `stubFlavorProvider.ts` for the contract and notes.
 * Never put API keys in the app binary.
 */
export type FlavorProvider = (stage: Stage) => Promise<string[]>;

export interface EmbellishOptions {
  timeoutMs: number;
}

export const DEFAULT_EMBELLISH_OPTIONS: EmbellishOptions = { timeoutMs: 4000 };

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("embellish timeout")), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/**
 * Optionally decorate a stage with flavor text. This is never on the critical
 * path: any failure, timeout, or malformed response yields the original stage,
 * so a ride is always playable offline.
 */
export async function embellishStage(
  stage: Stage,
  provider?: FlavorProvider,
  options: EmbellishOptions = DEFAULT_EMBELLISH_OPTIONS
): Promise<Stage> {
  if (!provider) return stage;

  try {
    const flavors = await withTimeout(provider(stage), options.timeoutMs);
    if (!Array.isArray(flavors) || flavors.length !== stage.landmarks.length) {
      return stage;
    }
    return {
      ...stage,
      landmarks: stage.landmarks.map((landmark, index) => ({
        ...landmark,
        flavor: flavors[index],
      })),
    };
  } catch {
    return stage;
  }
}
