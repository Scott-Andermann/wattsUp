import { act, renderHook } from '@testing-library/react-native';

const mockPush = jest.fn();
const mockAutoConnect = jest.fn().mockResolvedValue(undefined);
let mockStatus = 'idle';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/hooks/useTrainer', () => ({
  useTrainer: () => ({ status: mockStatus, autoConnect: mockAutoConnect }),
}));

import { useStartRideGate } from '@/hooks/useStartRideGate';

beforeEach(() => {
  jest.useFakeTimers();
  mockPush.mockClear();
  mockAutoConnect.mockClear();
  mockStatus = 'idle';
});

afterEach(() => {
  jest.useRealTimers();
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

  it('calls autoConnect once when opening the modal on the disconnected path', async () => {
    const { result } = await renderHook(() => useStartRideGate());

    await act(() => {
      result.current.requestRide({ mode: 'ftpRamp' });
    });
    expect(mockAutoConnect).toHaveBeenCalledTimes(1);

    // A second request while the modal is already open should not spam
    // another autoConnect attempt.
    await act(() => {
      result.current.requestRide({ mode: 'ftpRamp' });
    });
    expect(mockAutoConnect).toHaveBeenCalledTimes(1);
  });

  it('allows autoConnect again after cancel and a fresh open', async () => {
    const { result } = await renderHook(() => useStartRideGate());

    await act(() => {
      result.current.requestRide({ mode: 'ftpRamp' });
    });
    expect(mockAutoConnect).toHaveBeenCalledTimes(1);

    await act(() => {
      result.current.cancel();
    });
    await act(() => {
      result.current.requestRide({ mode: 'ftpRamp' });
    });
    expect(mockAutoConnect).toHaveBeenCalledTimes(2);
  });

  it('does not stack navigations on a rapid double-tap of the connected path', async () => {
    mockStatus = 'connected';
    const { result } = await renderHook(() => useStartRideGate());

    await act(() => {
      result.current.requestRide({ id: '2', type: 'featured' });
      result.current.requestRide({ id: '2', type: 'featured' });
    });

    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('allows navigating again once the debounce window elapses', async () => {
    mockStatus = 'connected';
    const { result } = await renderHook(() => useStartRideGate());

    await act(() => {
      result.current.requestRide({ id: '2', type: 'featured' });
    });
    expect(mockPush).toHaveBeenCalledTimes(1);

    await act(() => {
      jest.advanceTimersByTime(1000);
    });

    await act(() => {
      result.current.requestRide({ id: '2', type: 'featured' });
    });
    expect(mockPush).toHaveBeenCalledTimes(2);
  });

  it('pushes an explicit destination when given one', async () => {
    mockStatus = 'connected';
    const { result } = await renderHook(() => useStartRideGate());

    await act(() => {
      result.current.requestRide({}, '/freeRide');
    });

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/freeRide',
      params: {},
    });
  });

  it('remembers the destination across the connect modal', async () => {
    const { result, rerender } = await renderHook(() => useStartRideGate());

    await act(() => {
      result.current.requestRide({}, '/freeRide');
    });
    expect(result.current.modalVisible).toBe(true);

    mockStatus = 'connected';
    await rerender(undefined);

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/freeRide',
      params: {},
    });
  });
});
