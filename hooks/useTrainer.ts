import { useCallback, useEffect, useState } from 'react';

import { bleFeed } from '@/services/ble/bleFeed';
import { isBleSupported } from '@/services/ble/BleManagerProvider';
import { clampWatts } from '@/services/ble/TrainerDevice';
import { SensorRegistry } from '@/services/sensors/SensorRegistry';
import {
  loadLastErgTarget,
  loadMockEnabled,
  saveLastErgTarget,
} from '@/services/sensors/persistence';
import type {
  ConnectionStatus,
  PersistedDevice,
  ScannedDevice,
  SensorTick,
} from '@/utilities/types';

import type { SimulationParameters } from '@/services/ble/ftmsControl';

export function useTrainer() {
  const [status, setStatus] = useState<ConnectionStatus>(
    SensorRegistry.getStatus(),
  );
  const [errorMessage, setErrorMessage] = useState<string | undefined>(
    SensorRegistry.getErrorMessage(),
  );
  const [devices, setDevices] = useState<ScannedDevice[]>(
    SensorRegistry.getScannedDevices(),
  );
  const [connectedDevice, setConnectedDevice] = useState<PersistedDevice | null>(
    SensorRegistry.getConnectedDevice(),
  );
  const [lastTick, setLastTick] = useState<SensorTick | null>(null);
  const [ergEnabled, setErgEnabledState] = useState(false);
  const [targetWatts, setTargetWattsState] = useState(150);
  const [ergError, setErgError] = useState<string | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [mockEnabled, setMockEnabledState] = useState(
    SensorRegistry.isMockEnabled(),
  );

  useEffect(() => {
    const unsubStatus = SensorRegistry.subscribeStatus((next, err) => {
      setStatus(next);
      setErrorMessage(err);
      setConnectedDevice(SensorRegistry.getConnectedDevice());
      setMockEnabledState(SensorRegistry.isMockEnabled());
      if (next !== 'connected') {
        setErgEnabledState(false);
      }
    });
    const unsubDevices = SensorRegistry.subscribeDevices(setDevices);
    const stopFeed = bleFeed(setLastTick);

    loadLastErgTarget().then((saved) => {
      if (saved != null) {
        setTargetWattsState(clampWatts(saved));
        SensorRegistry.getTrainer().setTargetWatts(saved).catch(() => {});
      }
    });

    loadMockEnabled().then((saved) => {
      if (saved && !SensorRegistry.isMockEnabled()) {
        SensorRegistry.setMockEnabled(true).catch(() => {});
      }
    });

    return () => {
      unsubStatus();
      unsubDevices();
      stopFeed();
    };
  }, []);

  useEffect(() => {
    return SensorRegistry.getTrainer().onSimError(setSimError);
  }, [connectedDevice?.deviceId, mockEnabled]);

  const scan = useCallback(async () => {
    await SensorRegistry.startScan();
  }, []);

  const stopScan = useCallback(() => {
    SensorRegistry.stopScan();
  }, []);

  const connect = useCallback(async (deviceId: string, name?: string) => {
    await SensorRegistry.connect(deviceId, name);
  }, []);

  const disconnect = useCallback(async () => {
    setErgEnabledState(false);
    await SensorRegistry.disconnect();
  }, []);

  const forget = useCallback(async () => {
    setErgEnabledState(false);
    await SensorRegistry.forget();
  }, []);

  const autoConnect = useCallback(async () => {
    return SensorRegistry.autoConnectTrainer();
  }, []);

  const reconnect = useCallback(async () => {
    return SensorRegistry.reconnectBurst();
  }, []);

  const setMockEnabled = useCallback(async (enabled: boolean) => {
    await SensorRegistry.setMockEnabled(enabled);
    setMockEnabledState(enabled);
  }, []);

  /**
   * Writes an ERG target. It is remembered for the next session unless
   * `persist` is false, as for targets a game sets rather than the rider.
   */
  const setTargetWatts = useCallback(async (watts: number, { persist = true } = {}) => {
    const next = clampWatts(watts);
    setTargetWattsState(next);
    if (persist) await saveLastErgTarget(next);
    try {
      await SensorRegistry.getTrainer().setTargetWatts(next);
      setErgError(null);
    } catch (e) {
      setErgError(e instanceof Error ? e.message : 'Failed to set target');
    }
  }, []);

  /** Resolves true when the trainer took the change. */
  const setErgEnabled = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      try {
        await SensorRegistry.getTrainer().setErgEnabled(enabled);
        setErgEnabledState(enabled);
        setErgError(null);
        return true;
      } catch (e) {
        setErgEnabledState(false);
        setErgError(
          e instanceof Error ? e.message : 'ERG control rejected by trainer',
        );
        return false;
      }
    },
    [],
  );

  const setSimGrade = useCallback(async (gradePct: number) => {
    try {
      await SensorRegistry.getTrainer().setSimGrade(gradePct);
      setSimError(null);
    } catch (e) {
      if (e instanceof Error && e.name === 'Superseded') return;
      setSimError(
        e instanceof Error ? e.message : 'Simulation rejected by trainer',
      );
    }
  }, []);

  const setDesiredSim = useCallback(async (params: SimulationParameters) => {
    try {
      await SensorRegistry.getTrainer().setDesiredSim(params);
      setSimError(null);
    } catch (e) {
      if (e instanceof Error && e.name === 'Superseded') return;
      setSimError(
        e instanceof Error ? e.message : 'Simulation rejected by trainer',
      );
    }
  }, []);

  /** Release simulation when leaving a course ride; keep GATT connection. */
  const releaseSim = useCallback(async () => {
    try {
      await SensorRegistry.getTrainer().releaseSim();
    } catch {
      // best-effort
    }
    setSimError(null);
  }, []);

  /** Release ERG when leaving the ride screen; keep GATT connection. */
  const releaseErg = useCallback(async () => {
    if (!SensorRegistry.getTrainer().isErgEnabled) {
      setErgEnabledState(false);
      return;
    }
    try {
      await SensorRegistry.getTrainer().setErgEnabled(false);
    } catch {
      // best-effort
    }
    setErgEnabledState(false);
  }, []);

  return {
    supported: isBleSupported() || mockEnabled,
    status,
    errorMessage,
    devices,
    connectedDevice,
    lastTick,
    ergEnabled,
    targetWatts,
    ergError,
    simError,
    mockEnabled,
    setMockEnabled,
    scan,
    stopScan,
    connect,
    disconnect,
    forget,
    autoConnect,
    reconnect,
    setErgEnabled,
    setTargetWatts,
    releaseErg,
    setSimGrade,
    setDesiredSim,
    releaseSim,
  };
}
