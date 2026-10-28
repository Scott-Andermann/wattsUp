import { fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";

import { DraftPanel } from "@/components/run/DraftPanel";
import { DRAFT_CARD_MIN_HEIGHT } from "@/constants/hud";
import type { RunCardId, RunState } from "@/utilities/types";

const OFFER: RunCardId[] = ["deepBreath", "steady", "metronome"];

const props = (over: Partial<React.ComponentProps<typeof DraftPanel>> = {}) => ({
  offer: OFFER,
  cards: [] as RunState["cards"],
  picked: null,
  locked: false,
  remainingSec: 90,
  nextRoom: "Room 2 · Hold",
  finishScore: null,
  onPick: jest.fn(),
  onReady: jest.fn(),
  ...over,
});

describe("DraftPanel", () => {
  it("shows the current hand as artwork with duplicates counted once", async () => {
    const view = await render(
      <DraftPanel
        {...props({
          cards: [
            { id: "metronome", consumed: false },
            { id: "steady", consumed: false },
            { id: "metronome", consumed: false },
            { id: "metronome", consumed: false },
            { id: "secondWind", consumed: true },
          ],
        })}
      />,
    );
    const hand = within(view.getByLabelText("Current hand"));
    expect(view.getByLabelText("Current hand").props.horizontal).toBe(true);
    expect(hand.getAllByTestId("hand-artwork")).toHaveLength(2);
    const metronome = within(hand.getByLabelText("Metronome, 3 copies"));
    expect(metronome.getByTestId("hand-artwork").props.source).toContainEqual(
      require("@/assets/images/tarotCards/card_metronome_14.webp"),
    );
    expect(metronome.getByText("×3")).toBeTruthy();
    expect(hand.getByLabelText("Steady, 1 copy")).toBeTruthy();
    expect(hand.queryByText("×1")).toBeNull();
    expect(hand.queryByLabelText(/Second Wind/)).toBeNull();
  });

  it("shows an empty hand before any cards are drafted", async () => {
    const view = await render(<DraftPanel {...props()} />);
    const hand = within(view.getByLabelText("Current hand"));
    expect(hand.getByText("No cards yet")).toBeTruthy();
    expect(hand.queryAllByTestId("hand-artwork")).toHaveLength(0);
  });

  it.each([
    ["metronome", "Metronome", require("@/assets/images/tarotCards/card_metronome_14.webp")],
    ["mountainGoat", "Mountain Goat", require("@/assets/images/tarotCards/card_mountain_goat_15.webp")],
    ["kick", "Kick", require("@/assets/images/tarotCards/card_kick_1.webp")],
    ["snowball", "Snowball", require("@/assets/images/tarotCards/card_snowball_2.webp")],
    ["pyro", "Pyro", require("@/assets/images/tarotCards/card_pyro_3.webp")],
    ["steady", "Steady", require("@/assets/images/tarotCards/card_steady_4.webp")],
    ["secondWind", "Second Wind", require("@/assets/images/tarotCards/card_secondwind_5.webp")],
    ["tailwind", "Tailwind", require("@/assets/images/tarotCards/card_tailwind_6.webp")],
    ["deepBreath", "Deep Breath", require("@/assets/images/tarotCards/card_deepbreath_7.webp")],
    ["allIn", "All In", require("@/assets/images/tarotCards/card_all_in_9.webp")],
    ["glassLegs", "Glass Legs", require("@/assets/images/tarotCards/card_glass_legs_8.webp")],
  ] as const)("shows %s artwork inside its selectable card", async (id, name, source) => {
    const onPick = jest.fn();
    const view = await render(<DraftPanel {...props({ offer: [id], onPick })} />);
    const image = within(view.getByRole("button", { name })).getByTestId("tarot-artwork");
    expect(image.props.source).toContainEqual(source);
    expect(image.props.contentFit).toBe("contain");
    fireEvent.press(image);
    expect(onPick).toHaveBeenCalledWith(id);
  });

  it("lets riders scroll the offered cards horizontally", async () => {
    const view = await render(<DraftPanel {...props()} />);
    expect(view.getByLabelText("Draft cards").props.horizontal).toBe(true);
  });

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

  it("marks the picked card and allows another choice before lock-in", async () => {
    const onPick = jest.fn();
    const view = await render(<DraftPanel {...props({ picked: "steady", onPick })} />);
    expect(view.getByLabelText("Steady").props.accessibilityState).toMatchObject({
      selected: true,
    });
    fireEvent.press(view.getByLabelText("Metronome"));
    expect(onPick).toHaveBeenCalledWith("metronome");
  });

  it("disables all choices and acknowledges Ready with Get ready once locked", async () => {
    const onPick = jest.fn();
    const onReady = jest.fn();
    const view = await render(
      <DraftPanel {...props({ picked: "steady", locked: true, onPick, onReady })} />,
    );
    expect(view.getByLabelText("Steady").props.accessibilityState).toMatchObject({
      selected: true,
      disabled: true,
    });
    expect(view.getByLabelText("Metronome")).toBeDisabled();
    expect(view.getByRole("button", { name: "Get ready" })).toBeDisabled();
    expect(view.getByRole("button", { name: "Get ready" })).toHaveTextContent("Get ready");
    fireEvent.press(view.getByLabelText("Metronome"));
    fireEvent.press(view.getByLabelText("Get ready"));
    expect(onPick).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();
  });

  it("previews only the pending choice in the hand without double-counting after lock-in", async () => {
    const cards: RunState["cards"] = [
      { id: "steady", consumed: false },
      { id: "metronome", consumed: false },
    ];
    const view = await render(<DraftPanel {...props({ cards, picked: "steady" })} />);
    expect(view.getByLabelText("Steady, 2 copies")).toBeTruthy();
    expect(view.getByLabelText("Metronome, 1 copy")).toBeTruthy();

    await view.rerender(<DraftPanel {...props({ cards, picked: "metronome" })} />);
    expect(view.getByLabelText("Steady, 1 copy")).toBeTruthy();
    expect(view.getByLabelText("Metronome, 2 copies")).toBeTruthy();

    await view.rerender(
      <DraftPanel
        {...props({
          cards: [...cards, { id: "metronome", consumed: false }],
          picked: "metronome",
          locked: true,
        })}
      />,
    );
    expect(view.getByLabelText("Metronome, 2 copies")).toBeTruthy();
    expect(view.queryByLabelText("Metronome, 3 copies")).toBeNull();
  });

  it("does not preview a picked one-shot as held: it never joins the hand", async () => {
    const view = await render(<DraftPanel {...props({ picked: "deepBreath" })} />);
    const hand = within(view.getByLabelText("Current hand"));
    expect(hand.queryByLabelText(/Deep Breath/)).toBeNull();
    expect(hand.getByText("No cards yet")).toBeTruthy();
  });

  it("shows the finish banner with the score at finish, and that endless is next", async () => {
    const view = await render(<DraftPanel {...props({ finishScore: 812, nextRoom: "Room 7 · Grind" })} />);
    expect(view.getByText("Finish")).toBeTruthy();
    expect(view.getByLabelText("score at finish")).toHaveTextContent("812");
    expect(view.getByText("Riding on into endless")).toBeTruthy();
  });

  it("shows no finish banner on any other window", async () => {
    const view = await render(<DraftPanel {...props()} />);
    expect(view.queryByText("Finish")).toBeNull();
    expect(view.queryByLabelText("score at finish")).toBeNull();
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
