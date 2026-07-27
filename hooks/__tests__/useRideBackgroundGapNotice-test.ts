import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';

import {
  GAP_NOTICE_MS,
  useRideBackgroundGapNotice,
} from '@/hooks/useRideBackgroundGapNotice';

describe('useRideBackgroundGapNotice', () => {
  let listener: ((state: string) => void) | null = null;
  const startMs = 1_000_000;

  beforeEach(() => {
    listener = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, cb) => {
      listener = cb as (state: string) => void;
      return { remove: jest.fn() };
    });
    jest.spyOn(Date, 'now').mockReturnValue(startMs);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function emit(state: string) {
    await act(async () => {
      listener?.(state);
    });
  }

  it('shows the notice when the background gap exceeds the threshold', async () => {
    const { result } = await renderHook(() => useRideBackgroundGapNotice(true));

    await emit('background');
    (Date.now as jest.Mock).mockReturnValue(startMs + GAP_NOTICE_MS + 1);
    await emit('active');

    expect(result.current?.visible).toBe(true);
  });

  it('stays hidden for a short background gap', async () => {
    const { result } = await renderHook(() => useRideBackgroundGapNotice(true));

    await emit('background');
    (Date.now as jest.Mock).mockReturnValue(startMs + GAP_NOTICE_MS - 1);
    await emit('active');

    expect(result.current?.visible).toBe(false);
  });

  it('does not show when the ride is no longer active', async () => {
    const { result } = await renderHook(() => useRideBackgroundGapNotice(false));

    await emit('background');
    (Date.now as jest.Mock).mockReturnValue(startMs + GAP_NOTICE_MS + 1);
    await emit('active');

    expect(result.current?.visible).toBe(false);
  });

  it('clears on dismiss', async () => {
    const { result } = await renderHook(() => useRideBackgroundGapNotice(true));

    await emit('background');
    (Date.now as jest.Mock).mockReturnValue(startMs + GAP_NOTICE_MS + 1);
    await emit('active');
    expect(result.current?.visible).toBe(true);

    await act(async () => {
      result.current?.dismiss();
    });
    expect(result.current?.visible).toBe(false);
  });

  it('clears when the ride ends', async () => {
    const { result, rerender } = await renderHook(
      ({ active }: { active: boolean }) => useRideBackgroundGapNotice(active),
      { initialProps: { active: true } },
    );

    await emit('background');
    (Date.now as jest.Mock).mockReturnValue(startMs + GAP_NOTICE_MS + 1);
    await emit('active');
    expect(result.current?.visible).toBe(true);

    await rerender({ active: false });
    expect(result.current?.visible).toBe(false);
  });
});
