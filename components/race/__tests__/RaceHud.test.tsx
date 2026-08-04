import { render } from "@testing-library/react-native";
import React from "react";

import { RaceHud } from "@/components/race/RaceHud";

const props = {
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
};

describe("RaceHud", () => {
  it("holds both gaps still in the HUD rather than on the map", async () => {
    const { getByText } = await render(
      <RaceHud {...props} gapLeaderS={4.2} gapAheadS={1.3} />,
    );

    expect(getByText("LEADER +4.2")).toBeTruthy();
    expect(getByText("AHEAD +1.3")).toBeTruthy();
  });

  it("keeps the readouts in place when there is nobody up the road", async () => {
    const { getByText } = await render(<RaceHud {...props} position={1} />);

    expect(getByText("LEADER —")).toBeTruthy();
    expect(getByText("AHEAD —")).toBeTruthy();
  });
});
