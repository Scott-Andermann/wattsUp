import { useEffect, useRef, useState } from 'react';

import {
  nextFlavorToast,
  type FlavorToastSnapshot,
} from '@/game/flavorToastTrigger';

export const FLAVOR_TOAST_MS = 2800;

/**
 * Drives flavor-only toasts from landmark + batch version. Auto-dismisses.
 */
export function useFlavorToast(
  landmarkIndex: number,
  flavor: string | undefined,
  flavorsVersion: number
): string | null {
  const [message, setMessage] = useState<string | null>(null);
  const snapRef = useRef<FlavorToastSnapshot>({
    landmarkIndex,
    flavor: undefined,
    flavorsVersion: 0,
    lastToastedIndex: null,
    lastToastedVersion: 0,
  });

  useEffect(() => {
    const result = nextFlavorToast(snapRef.current, {
      landmarkIndex,
      flavor,
      flavorsVersion,
    });
    snapRef.current = {
      landmarkIndex,
      flavor,
      flavorsVersion,
      lastToastedIndex: result.lastToastedIndex,
      lastToastedVersion: result.lastToastedVersion,
    };
    if (result.toast) setMessage(result.toast);
  }, [landmarkIndex, flavor, flavorsVersion]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), FLAVOR_TOAST_MS);
    return () => clearTimeout(timer);
  }, [message]);

  return message;
}
