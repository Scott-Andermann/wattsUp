import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

/** Wall time away from the app before we warn that recording may have gaps. */
export const GAP_NOTICE_MS = 15_000;

/**
 * Detects extended background / screen-off gaps during a ride and surfaces a
 * dismissible notice. Does not pause the ride — the existing tick dt clamp
 * already limits how much suspended time is credited.
 */
export function useRideBackgroundGapNotice(rideActive: boolean): {
  visible: boolean;
  dismiss: () => void;
} {
  const [visible, setVisible] = useState(false);
  const leftAtMsRef = useRef<number | null>(null);
  const rideActiveRef = useRef(rideActive);
  rideActiveRef.current = rideActive;

  const dismiss = useCallback(() => setVisible(false), []);

  useEffect(() => {
    if (!rideActive) {
      setVisible(false);
      leftAtMsRef.current = null;
    }
  }, [rideActive]);

  useEffect(() => {
    const onChange = (next: AppStateStatus) => {
      if (next === 'background' || next === 'inactive') {
        if (leftAtMsRef.current == null) {
          leftAtMsRef.current = Date.now();
        }
        return;
      }

      if (next !== 'active') return;

      const leftAt = leftAtMsRef.current;
      leftAtMsRef.current = null;
      if (leftAt == null || !rideActiveRef.current) return;
      if (Date.now() - leftAt > GAP_NOTICE_MS) {
        setVisible(true);
      }
    };

    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, []);

  return { visible, dismiss };
}
