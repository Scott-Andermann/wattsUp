import { render } from "@testing-library/react-native";
import React from "react";

import { RaceHud } from "@/components/race/RaceHud";

const baseProps = {
  lap: 3,
  laps: 6,
  position: 4,
  fieldSize: 8,
  watts: 260,
  speedKph: 41.2,
  gradePct: 1.4,
  shelter: 0.5,
  gapLeaderS: null as number | null,
  gapAheadS: null as number | null,
  attackBanner: null as string | null,
  neutralRemainingSec: null as number | null,
};

const props = (overrides: Partial<typeof baseProps> = {}) => ({
  ...baseProps,
  ...overrides,
});

describe("RaceHud", () => {
  it("holds both gaps still in the HUD rather than on the map", async () => {
    const { getByText } = await render(
      <RaceHud {...props({ gapLeaderS: 4.2, gapAheadS: 1.3 })} />,
    );

    expect(getByText("LEADER +4.2")).toBeTruthy();
    expect(getByText("AHEAD +1.3")).toBeTruthy();
  });

  it("keeps the readouts in place when there is nobody up the road", async () => {
    const { getByText } = await render(<RaceHud {...props({ position: 1 })} />);

    expect(getByText("LEADER —")).toBeTruthy();
    expect(getByText("AHEAD —")).toBeTruthy();
  });
});

describe("while neutral", () => {
  it("counts down to the line instead of naming a lap and a position", async () => {
    const view = await render(<RaceHud {...props({ neutralRemainingSec: 23 })} />);
    expect(view.getByText("NEUTRAL 00:23")).toBeTruthy();
    expect(view.queryByText(/^LAP /)).toBeNull();
    expect(view.queryByText(/^P /)).toBeNull();
  });

  it("blanks the gaps — a pinned formation has none to report", async () => {
    const view = await render(
      <RaceHud
        {...props({ neutralRemainingSec: 5, gapLeaderS: 2.4, gapAheadS: 0.8 })}
      />,
    );
    expect(view.queryByText(/LEADER/)).toBeNull();
    expect(view.queryByText(/AHEAD/)).toBeNull();
  });

  it("goes back to lap and position once racing", async () => {
    const view = await render(
      <RaceHud {...props({ neutralRemainingSec: null })} />,
    );
    expect(view.getByText(/^LAP /)).toBeTruthy();
    expect(view.queryByText(/NEUTRAL/)).toBeNull();
  });
});
