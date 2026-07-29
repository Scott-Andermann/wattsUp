import { useCallback, useEffect, useState } from 'react';

import { SensorRegistry } from '@/services/sensors/SensorRegistry';

/**
 * Live control over the simulated trainer, for the in-ride dev overlay.
 * `enabled` is false whenever a real trainer (or nothing) is in play.
 */
export function useMockTrainer() {
  const [enabled, setEnabled] = useState(SensorRegistry.isMockEnabled());
  const [biasWatts, setBiasWattsState] = useState(0);
  const [coasting, setCoastingState] = useState(false);

  useEffect(() => {
    // Status changes on every mock swap, so this doubles as the swap signal.
    return SensorRegistry.subscribeStatus(() => {
      const mock = SensorRegistry.getMockTrainer();
      setEnabled(mock !== null);
      setBiasWattsState(mock?.biasWatts ?? 0);
      setCoastingState(mock?.coasting ?? false);
    });
  }, []);

  const setBiasWatts = useCallback((watts: number) => {
    SensorRegistry.getMockTrainer()?.setBiasWatts(watts);
    setBiasWattsState(watts);
  }, []);

  const setCoasting = useCallback((next: boolean) => {
    SensorRegistry.getMockTrainer()?.setCoasting(next);
    setCoastingState(next);
  }, []);

  const drop = useCallback(() => {
    SensorRegistry.getMockTrainer()?.simulateDisconnect();
  }, []);

  return { enabled, biasWatts, coasting, setBiasWatts, setCoasting, drop };
}
