export interface FlavorToastSnapshot {
  landmarkIndex: number;
  flavor: string | undefined;
  /** Increments each time a flavor batch is applied to the ride. */
  flavorsVersion: number;
  lastToastedIndex: number | null;
  lastToastedVersion: number;
}

export interface FlavorToastNext {
  landmarkIndex: number;
  flavor: string | undefined;
  flavorsVersion: number;
}

export interface FlavorToastResult {
  toast: string | null;
  lastToastedIndex: number | null;
  lastToastedVersion: number;
}

/**
 * Decides whether to show a flavor-only toast.
 *
 * - Toast when a new flavor batch arrives and the current landmark has flavor.
 * - Toast when entering a different landmark that already has flavor.
 * - Never toast for name-only / missing flavor.
 * - Do not re-toast the same landmark unless a newer batch just landed.
 */
export function nextFlavorToast(
  prev: FlavorToastSnapshot,
  next: FlavorToastNext
): FlavorToastResult {
  const lastToastedIndex = prev.lastToastedIndex;
  const lastToastedVersion = prev.lastToastedVersion;

  if (!next.flavor) {
    return { toast: null, lastToastedIndex, lastToastedVersion };
  }

  const batchArrived = next.flavorsVersion > prev.flavorsVersion;
  if (batchArrived) {
    return {
      toast: next.flavor,
      lastToastedIndex: next.landmarkIndex,
      lastToastedVersion: next.flavorsVersion,
    };
  }

  const enteredNewLandmark = next.landmarkIndex !== prev.landmarkIndex;
  if (enteredNewLandmark && lastToastedIndex !== next.landmarkIndex) {
    return {
      toast: next.flavor,
      lastToastedIndex: next.landmarkIndex,
      lastToastedVersion,
    };
  }

  return { toast: null, lastToastedIndex, lastToastedVersion };
}
