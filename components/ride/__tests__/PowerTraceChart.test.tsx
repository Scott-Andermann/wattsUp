import { render } from "@testing-library/react-native";
import React from "react";

import {
  MAX_TRACE_COLUMNS,
  PEAK_HEADROOM,
  PowerTraceChart,
  powerTraceGeometry,
} from "@/components/ride/PowerTraceChart";
import { ZONE_COLORS } from "@/constants/zoneColors";
import type { RideSample } from "@/utilities/types";

const samples = (watts: number[]): RideSample[] =>
  watts.map((w, i) => ({
    tMs: i * 1000,
    watts: w,
    cadence: null,
    speedKph: null,
    hr: null,
    distanceM: 0,
  }));

describe("powerTraceGeometry", () => {
  it("returns nothing for an empty recording", () => {
    const geometry = powerTraceGeometry([], 250, 300, 100);
    expect(geometry.columns).toEqual([]);
    expect(geometry.ftpY).toBeNull();
  });

  it("returns nothing when the rider never produced a watt", () => {
    // Height is scaled off the peak, so an all-zero ride has no scale at all.
    expect(powerTraceGeometry(samples([0, 0, 0]), 250, 300, 100).columns)
      .toEqual([]);
  });

  it("returns one column per sample below the cap", () => {
    const geometry = powerTraceGeometry(samples([100, 200, 300]), 250, 300, 100);
    expect(geometry.columns).toHaveLength(3);
    expect(geometry.columns.map((c) => c.x)).toEqual([0, 100, 200]);
    expect(geometry.columns.every((c) => c.width === 100)).toBe(true);
  });

  it("buckets a long ride down to the column cap", () => {
    const long = samples(Array.from({ length: 3600 }, () => 200));
    expect(powerTraceGeometry(long, 250, 300, 100).columns)
      .toHaveLength(MAX_TRACE_COLUMNS);
  });

  it("averages the watts inside a bucket", () => {
    // 400 alternating samples into 200 columns: every bucket holds one 100 W
    // and one 300 W sample, so every column means 200 W.
    const alternating = samples(
      Array.from({ length: 400 }, (_, i) => (i % 2 === 0 ? 100 : 300)),
    );
    const geometry = powerTraceGeometry(alternating, 250, 200, 100);
    expect(geometry.peakWatts).toBe(200);
    expect(geometry.columns[0].y).toBeCloseTo(
      100 - (200 / (200 * PEAK_HEADROOM)) * 100,
    );
  });

  it("colours each column by its zone against ride FTP", () => {
    // 125 W is 50% of a 250 W FTP (recovery); 300 W is 120% (vo2max).
    const geometry = powerTraceGeometry(samples([125, 300]), 250, 200, 100);
    expect(geometry.columns[0].color).toBe(ZONE_COLORS.recovery);
    expect(geometry.columns[1].color).toBe(ZONE_COLORS.vo2max);
  });

  it("places the FTP line when FTP falls inside the chart", () => {
    const geometry = powerTraceGeometry(samples([100, 400]), 250, 200, 100);
    expect(geometry.ftpY).toBeCloseTo(100 - (250 / (400 * PEAK_HEADROOM)) * 100);
  });

  it("omits the FTP line on a ride that never approached FTP", () => {
    expect(powerTraceGeometry(samples([100, 100]), 250, 200, 100).ftpY).toBeNull();
  });

  it("returns nothing for a nonsense FTP", () => {
    expect(powerTraceGeometry(samples([100]), 0, 200, 100).columns).toEqual([]);
  });
});

describe("PowerTraceChart", () => {
  it("renders nothing without samples", async () => {
    const view = await render(<PowerTraceChart samples={[]} ftp={250} />);
    expect(view.queryByTestId("power-trace-chart")).toBeNull();
  });

  it("renders one rect per column and the FTP line", async () => {
    const view = await render(
      <PowerTraceChart samples={samples([100, 400])} ftp={250} />,
    );
    expect(view.getByTestId("power-trace-chart")).toBeTruthy();
    expect(view.getByTestId("trace-column-0")).toBeTruthy();
    expect(view.getByTestId("trace-column-1")).toBeTruthy();
    expect(view.getByTestId("power-trace-ftp")).toBeTruthy();
  });

  it("omits the FTP line when it falls off the top of the chart", async () => {
    const view = await render(
      <PowerTraceChart samples={samples([100, 100])} ftp={250} />,
    );
    expect(view.queryByTestId("power-trace-ftp")).toBeNull();
  });
});
