import { act, renderHook } from '@testing-library/react-native';

const mockPush = jest.fn();
let mockStatus = 'idle';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/hooks/useTrainer', () => ({
  useTrainer: () => ({ status: mockStatus }),
}));

import { useStartRideGate } from '@/hooks/useStartRideGate';

beforeEach(() => {
  mockPush.mockClear();
  mockStatus = 'idle';
});

describe('useStartRideGate', () => {
  it('opens modal and stores params when disconnected', async () => {
    const { result } = await renderHook(() => useStartRideGate());

    await act(() => {
      result.current.requestRide({ mode: 'ftpRamp' });
    });

    expect(result.current.modalVisible).toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('navigates immediately when already connected', async () => {
    mockStatus = 'connected';
    const { result } = await renderHook(() => useStartRideGate());

    await act(() => {
      result.current.requestRide({ id: '2', type: 'featured' });
    });

    expect(result.current.modalVisible).toBe(false);
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/ride',
      params: { id: '2', type: 'featured' },
    });
  });

  it('navigates once with pending params when status becomes connected while modal open', async () => {
    const { result, rerender } = await renderHook(() => useStartRideGate());

    await act(() => {
      result.current.requestRide({ mode: 'ftpRamp' });
    });
    expect(result.current.modalVisible).toBe(true);

    mockStatus = 'connected';
    await rerender(undefined);

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/ride',
      params: { mode: 'ftpRamp' },
    });
    expect(result.current.modalVisible).toBe(false);

    await rerender(undefined);
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('cancel closes modal and does not navigate', async () => {
    const { result } = await renderHook(() => useStartRideGate());

    await act(() => {
      result.current.requestRide({ id: '2', type: 'featured' });
    });
    await act(() => {
      result.current.cancel();
    });

    expect(result.current.modalVisible).toBe(false);
    expect(mockPush).not.toHaveBeenCalled();
  });
});
