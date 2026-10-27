import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { RunResults } from "@/components/run/RunResults";
import type { RunResult } from "@/utilities/types";

const result = (overrides: Partial<RunResult> = {}): RunResult => ({
  seed: 1,
  score: 640,
  scoreAtFinish: null,
  roomsRidden: 4,
  roomsCleared: 3,
  endCause: "rider-ended",
  cards: [],
  rooms: [],
  ...overrides,
});

describe("RunResults", () => {
  it("shows the final score, rooms cleared of ridden and the personal best", async () => {
    const { getByLabelText } = await render(
      <RunResults result={result()} personalBest={900} onDone={jest.fn()} />,
    );
    expect(getByLabelText("final score")).toHaveTextContent("640");
    expect(getByLabelText("rooms cleared")).toHaveTextContent("3/4");
    expect(getByLabelText("personal best")).toHaveTextContent("900");
  });

  it("shows the score at the finish only when the finish was reached", async () => {
    const short = await render(
      <RunResults result={result()} personalBest={null} onDone={jest.fn()} />,
    );
    expect(short.queryByLabelText("score at finish")).toBeNull();

    const finished = await render(
      <RunResults result={result({ scoreAtFinish: 600 })} personalBest={null} onDone={jest.fn()} />,
    );
    expect(finished.getByLabelText("score at finish")).toHaveTextContent("600");
  });

  it("shows a dash for the personal best when there are no runs yet", async () => {
    const { getByLabelText } = await render(
      <RunResults result={result()} personalBest={null} onDone={jest.fn()} />,
    );
    expect(getByLabelText("personal best")).toHaveTextContent("—");
  });

  it("flags a new best only when the score beats the personal best", async () => {
    const beat = await render(
      <RunResults result={result({ score: 901 })} personalBest={900} onDone={jest.fn()} />,
    );
    expect(beat.getByText("NEW BEST")).toBeTruthy();

    const tied = await render(
      <RunResults result={result({ score: 900 })} personalBest={900} onDone={jest.fn()} />,
    );
    expect(tied.queryByText("NEW BEST")).toBeNull();

    const none = await render(
      <RunResults result={result({ score: 900 })} personalBest={null} onDone={jest.fn()} />,
    );
    expect(none.queryByText("NEW BEST")).toBeNull();
  });

  it("lists the cards drafted", async () => {
    const { getByLabelText } = await render(
      <RunResults
        result={result({ cards: ["metronome", "metronome"] })}
        personalBest={null}
        onDone={jest.fn()}
      />,
    );
    expect(getByLabelText("cards")).toHaveTextContent("metronome, metronome");
  });

  it("Done calls back", async () => {
    const onDone = jest.fn();
    const { getByLabelText } = await render(
      <RunResults result={result()} personalBest={null} onDone={onDone} />,
    );
    await fireEvent.press(getByLabelText("Done"));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
