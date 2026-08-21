import { renderHook } from "@testing-library/react-native";

// Keyed on call order rather than on the required asset: `useGateAudio` calls
// `useAudioPlayer` exactly twice per render, alert first. That holds however
// jest-expo chooses to resolve a `.wav`, which a source-keyed mock does not.
jest.mock("expo-audio", () => {
  const alert = { play: jest.fn(), seekTo: jest.fn() };
  const confirm = { play: jest.fn(), seekTo: jest.fn() };
  let call = 0;
  return {
    __tones: { alert, confirm },
    useAudioPlayer: () => (call++ % 2 === 0 ? alert : confirm),
    setAudioModeAsync: jest.fn(() => Promise.resolve()),
  };
});

import { useGateAudio } from "@/hooks/useGateAudio";

const { alert, confirm } = (
  jest.requireMock("expo-audio") as {
    __tones: {
      alert: { play: jest.Mock; seekTo: jest.Mock };
      confirm: { play: jest.Mock; seekTo: jest.Mock };
    };
  }
).__tones;

const mount = () =>
  renderHook((props: { wallWrite: boolean; gateHeld: boolean }) => useGateAudio(props), {
    initialProps: { wallWrite: false, gateHeld: false },
  });

beforeEach(() => {
  for (const tone of [alert, confirm]) {
    tone.play.mockClear();
    tone.seekTo.mockClear();
  }
});

describe("useGateAudio", () => {
  it("sounds the alert on the rising edge of the wall write, once", async () => {
    const { rerender } = await mount();
    expect(alert.play).not.toHaveBeenCalled();

    await rerender({ wallWrite: true, gateHeld: false });
    expect(alert.play).toHaveBeenCalledTimes(1);

    await rerender({ wallWrite: true, gateHeld: true });
    expect(alert.play).toHaveBeenCalledTimes(1);
  });

  it("seeks to the start so a second lap is not swallowed", async () => {
    const { rerender } = await mount();

    await rerender({ wallWrite: true, gateHeld: false });
    await rerender({ wallWrite: false, gateHeld: false });
    await rerender({ wallWrite: true, gateHeld: false });

    expect(alert.seekTo).toHaveBeenCalledTimes(2);
    expect(alert.play).toHaveBeenCalledTimes(2);
  });

  it("sounds the confirmation when the model clears the gate", async () => {
    const { rerender } = await mount();

    await rerender({ wallWrite: true, gateHeld: true });
    expect(confirm.play).not.toHaveBeenCalled();

    await rerender({ wallWrite: false, gateHeld: false });
    expect(confirm.play).toHaveBeenCalledTimes(1);
  });

  it("stays silent for a free gate — held never rises, so nothing clears", async () => {
    const { rerender } = await mount();

    await rerender({ wallWrite: true, gateHeld: false });
    await rerender({ wallWrite: false, gateHeld: false });
    expect(confirm.play).not.toHaveBeenCalled();
  });
});
