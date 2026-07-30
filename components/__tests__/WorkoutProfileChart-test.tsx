import { render } from "@testing-library/react-native";
import React from "react";

import { profileBlocks, WorkoutProfileChart } from "@/components/WorkoutProfileChart";
import type { RideInterval } from "@/utilities/types";

const pct = (id: string, duration: number, powerValue: number, powerEndValue?: number): RideInterval => ({
  id,
  duration,
  powerValue,
  powerEndValue: powerEndValue ?? null,
  powerType: "percent",
  targetRpm: null,
});

describe("profileBlocks", () => {
  it("emits one block per interval", () => {
    const blocks = profileBlocks([pct("a", 60, 50), pct("b", 60, 100)], 250, 200, 100);
    expect(blocks.map((b) => b.id)).toEqual(["a", "b"]);
  });

  it("sizes block widths in proportion to duration", () => {
    const blocks = profileBlocks([pct("a", 300, 50), pct("b", 100, 50)], 250, 400, 100);
    expect(blocks[0].width).toBeCloseTo(300, 5);
    expect(blocks[1].width).toBeCloseTo(100, 5);
  });

  it("lays blocks end to end from zero", () => {
    const blocks = profileBlocks([pct("a", 300, 50), pct("b", 100, 50)], 250, 400, 100);
    expect(blocks[0].x).toBe(0);
    expect(blocks[1].x).toBeCloseTo(300, 5);
  });

  it("draws a taller block for a higher target", () => {
    const blocks = profileBlocks([pct("a", 60, 50), pct("b", 60, 100)], 250, 200, 100);
    // y is measured from the top, so a taller bar has a smaller y.
    expect(blocks[1].yStart).toBeLessThan(blocks[0].yStart);
  });

  it("slopes a ramp between its two endpoints", () => {
    const [ramp] = profileBlocks([pct("a", 600, 40, 80)], 250, 200, 100);
    expect(ramp.yStart).toBeGreaterThan(ramp.yEnd);
  });

  it("keeps a constant interval flat", () => {
    const [flat] = profileBlocks([pct("a", 600, 70)], 250, 200, 100);
    expect(flat.yStart).toBe(flat.yEnd);
  });

  it("colours each block by its mean zone", () => {
    const blocks = profileBlocks([pct("a", 60, 50), pct("b", 60, 100)], 250, 200, 100);
    expect(blocks.map((b) => b.zone)).toEqual(["recovery", "threshold"]);
  });

  it("returns nothing for an empty interval list", () => {
    expect(profileBlocks([], 250, 200, 100)).toEqual([]);
  });

  it("returns nothing when every interval has zero duration", () => {
    expect(profileBlocks([pct("a", 0, 50)], 250, 200, 100)).toEqual([]);
  });
});

describe("WorkoutProfileChart", () => {
  it("renders one shape per interval", async () => {
    const { getAllByTestId } = await render(
      <WorkoutProfileChart intervals={[pct("a", 60, 50), pct("b", 60, 100)]} ftp={250} />
    );
    expect(getAllByTestId(/^profile-block-/)).toHaveLength(2);
  });

  it("renders nothing for an empty workout", async () => {
    const { queryByTestId } = await render(<WorkoutProfileChart intervals={[]} ftp={250} />);
    expect(queryByTestId("workout-profile-chart")).toBeNull();
  });
});
