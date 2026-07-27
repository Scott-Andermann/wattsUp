import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { renderHook } from '@testing-library/react-native';

import { useRideKeepAwake } from '@/hooks/useRideKeepAwake';

jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: jest.fn(),
}));

describe('useRideKeepAwake', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('activates keep-awake while the ride is running', async () => {
    await renderHook(() => useRideKeepAwake(true));
    expect(activateKeepAwakeAsync).toHaveBeenCalledWith('ride');
  });

  it('deactivates when the ride is paused or ended', async () => {
    const { rerender } = await renderHook(
      ({ active }: { active: boolean }) => useRideKeepAwake(active),
      { initialProps: { active: true } },
    );

    await rerender({ active: false });
    expect(deactivateKeepAwake).toHaveBeenCalledWith('ride');
  });

  it('deactivates on unmount', async () => {
    const { unmount } = await renderHook(() => useRideKeepAwake(true));
    await unmount();
    expect(deactivateKeepAwake).toHaveBeenCalledWith('ride');
  });
});
