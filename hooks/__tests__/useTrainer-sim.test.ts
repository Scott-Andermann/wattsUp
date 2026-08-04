import { act, renderHook } from '@testing-library/react-native';

import { useTrainer } from '@/hooks/useTrainer';
import { SensorRegistry } from '@/services/sensors/SensorRegistry';

import type { SimulationParameters } from '@/services/ble/ftmsControl';
import type { SimErrorListener, Trainer } from '@/services/types';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const SIM_PARAMS: SimulationParameters = {
  windSpeedMps: 1,
  gradePct: 4.5,
  crr: 0.004,
  cw: 0.4,
};

function superseded(): Error {
  const error = new Error('replaced by a newer grade');
  error.name = 'Superseded';
  return error;
}

describe('useTrainer simulation control', () => {
  let simErrorListener: SimErrorListener | null;
  let trainer: Trainer;

  beforeEach(() => {
    simErrorListener = null;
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
      setRaceSim: jest.fn(async () => {}),
      releaseSim: jest.fn(async () => {}),
      onSimError: jest.fn((listener: SimErrorListener) => {
        simErrorListener = listener;
        return () => {
          simErrorListener = null;
        };
      }),
    };
    jest.spyOn(SensorRegistry, 'getTrainer').mockReturnValue(trainer);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('tracks and clears soft errors emitted by the trainer', async () => {
    const { result } = await renderHook(() => useTrainer());

    await act(async () => simErrorListener?.('Control point timed out'));
    expect(result.current.simError).toBe('Control point timed out');

    await act(async () => simErrorListener?.(null));
    expect(result.current.simError).toBeNull();
  });

  it('sends the full desired simulation parameters', async () => {
    const { result } = await renderHook(() => useTrainer());

    await act(async () => {
      await result.current.setDesiredSim(SIM_PARAMS);
    });

    expect(trainer.setDesiredSim).toHaveBeenCalledWith(SIM_PARAMS);
    expect(result.current.simError).toBeNull();
  });

  it.each([
    ['setSimGrade', () => trainer.setSimGrade],
    ['setDesiredSim', () => trainer.setDesiredSim],
  ] as const)('does not surface Superseded from %s', async (method, getMock) => {
    const error = superseded();
    (getMock() as jest.Mock).mockRejectedValueOnce(error);
    const { result } = await renderHook(() => useTrainer());

    await act(async () => {
      if (method === 'setSimGrade') {
        await result.current.setSimGrade(6);
      } else {
        await result.current.setDesiredSim(SIM_PARAMS);
      }
    });

    expect(result.current.simError).toBeNull();
  });
});
