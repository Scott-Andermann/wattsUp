import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";

import { DraftPanel } from "@/components/run/DraftPanel";
import { DRAFT_CARD_MIN_HEIGHT } from "@/constants/hud";
import type { RunCardId } from "@/utilities/types";

const OFFER: RunCardId[] = ["deepBreath", "steady", "metronome"];

const props = (over: Partial<React.ComponentProps<typeof DraftPanel>> = {}) => ({
  offer: OFFER,
  picked: null,
  remainingSec: 90,
  nextRoom: "Room 2 · Hold",
  onPick: jest.fn(),
  onReady: jest.fn(),
  ...over,
});

describe("DraftPanel", () => {
  it("shows each offered card's name and one-line effect", async () => {
    const view = await render(<DraftPanel {...props()} />);
    expect(view.getByText("Metronome")).toBeTruthy();
    expect(view.getByText("+2 mult on Hold rooms")).toBeTruthy();
    expect(view.getByText("Deep Breath")).toBeTruthy();
    expect(view.getByText("Steady")).toBeTruthy();
  });

  it("picks a card with one tap", async () => {
    const onPick = jest.fn();
    const view = await render(<DraftPanel {...props({ onPick })} />);
    fireEvent.press(view.getByLabelText("Metronome"));
    expect(onPick).toHaveBeenCalledWith("metronome");
  });

  it("draws every card tile at least 88 pt tall", async () => {
    expect(DRAFT_CARD_MIN_HEIGHT).toBe(88);
    const view = await render(<DraftPanel {...props()} />);
    for (const name of ["Deep Breath", "Steady", "Metronome"]) {
      const style = StyleSheet.flatten(view.getByLabelText(name).props.style);
      expect(style.minHeight).toBeGreaterThanOrEqual(88);
    }
  });

  it("counts the window down", async () => {
    const view = await render(<DraftPanel {...props({ remainingSec: 64.2 })} />);
    expect(view.getByText("01:05")).toBeTruthy();
  });

  it("previews the next room", async () => {
    const view = await render(<DraftPanel {...props()} />);
    expect(view.getByText("Next: Room 2 · Hold")).toBeTruthy();
  });

  it("marks the picked card and takes no further taps", async () => {
    const onPick = jest.fn();
    const view = await render(<DraftPanel {...props({ picked: "steady", onPick })} />);
    expect(view.getByLabelText("Steady").props.accessibilityState).toMatchObject({
      selected: true,
    });
    fireEvent.press(view.getByLabelText("Metronome"));
    expect(onPick).not.toHaveBeenCalled();
  });

  it("hides Ready before a pick", async () => {
    const view = await render(<DraftPanel {...props()} />);
    expect(view.queryByLabelText("Ready")).toBeNull();
  });

  it("shows Ready after a pick, and a tap calls onReady", async () => {
    const onReady = jest.fn();
    const view = await render(<DraftPanel {...props({ picked: "steady", onReady })} />);
    fireEvent.press(view.getByLabelText("Ready"));
    expect(onReady).toHaveBeenCalledTimes(1);
  });
});
