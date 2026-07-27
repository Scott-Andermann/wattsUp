import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect } from 'react';

const KEEP_AWAKE_TAG = 'ride';

/**
 * Prevents the screen from sleeping while a ride is actively running so the
 * JS ride clock and BLE sample path keep ticking. Pause / end release the lock
 * so intentional downtime can still dim the phone.
 */
export function useRideKeepAwake(active: boolean): void {
  useEffect(() => {
    if (!active) {
      deactivateKeepAwake(KEEP_AWAKE_TAG);
      return;
    }

    void activateKeepAwakeAsync(KEEP_AWAKE_TAG);
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG);
    };
  }, [active]);
}
