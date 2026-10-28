import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';

import { useTrainer } from '@/hooks/useTrainer';
import { loadLastErgTarget } from '@/services/sensors/persistence';
import { SensorRegistry } from '@/services/sensors/SensorRegistry';

import type { Trainer } from '@/services/types';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

describe('useTrainer ERG control', () => {
  let trainer: Trainer;

  beforeEach(async () => {
    await AsyncStorage.clear();
    trainer = {
      id: 'trainer-1',
      name: 'Trainer',
      isConnected: true,
      isErgEnabled: false,
      currentTargetWatts: 150,
      currentSimGradePct: null,
      onSample: jest.fn(() => () => {}),
      onDisconnected: jest.fn(() => () => {}),
      connect: jest.fn(async () => {}),
      disconnect: jest.fn(async () => {}),
      setTargetWatts: jest.fn(async () => {}),
      setErgEnabled: jest.fn(async () => {}),
      setDesiredSim: jest.fn(async () => {}),
      setSimGrade: jest.fn(async () => {}),
      releaseSim: jest.fn(async () => {}),
      onSimError: jest.fn(() => () => {}),
    };
    jest.spyOn(SensorRegistry, 'getTrainer').mockReturnValue(trainer);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('remembers a target the rider sets', async () => {
    const { result } = await renderHook(() => useTrainer());

    await act(async () => {
      await result.current.setTargetWatts(210);
    });

    expect(trainer.setTargetWatts).toHaveBeenCalledWith(210);
    expect(await loadLastErgTarget()).toBe(210);
  });

  it('writes a target without remembering it when asked not to persist', async () => {
    const { result } = await renderHook(() => useTrainer());

    await act(async () => {
      await result.current.setTargetWatts(210);
      await result.current.setTargetWatts(640, { persist: false });
    });

    expect(trainer.setTargetWatts).toHaveBeenLastCalledWith(640);
    expect(await loadLastErgTarget()).toBe(210);
  });

  it('reports whether the trainer took ERG', async () => {
    const { result } = await renderHook(() => useTrainer());

    let accepted: boolean | undefined;
    await act(async () => {
      accepted = await result.current.setErgEnabled(true);
    });
    expect(accepted).toBe(true);

    (trainer.setErgEnabled as jest.Mock).mockRejectedValueOnce(new Error('rejected'));
    await act(async () => {
      accepted = await result.current.setErgEnabled(true);
    });
    expect(accepted).toBe(false);
    expect(result.current.ergError).toBe('rejected');
  });
});
