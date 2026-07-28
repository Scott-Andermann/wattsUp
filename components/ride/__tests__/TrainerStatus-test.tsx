import { render } from "@testing-library/react-native";
import React from "react";

import { MetricTiles } from "@/components/ride/MetricTiles";
import { Tile } from "@/components/ride/Tile";
import { statusColor, TrainerStatus } from "@/components/ride/TrainerStatus";
import { HUD } from "@/constants/hud";

describe("statusColor", () => {
  it("is green when connected, accent while working, and hot otherwise", () => {
    expect(statusColor("connected")).toBe("#4ADE80");
    expect(statusColor("connecting")).toBe(HUD.accent);
    expect(statusColor("scanning")).toBe(HUD.accent);
    expect(statusColor("disconnected")).toBe(HUD.over);
  });
});

describe("TrainerStatus", () => {
  it("shows the device label", async () => {
    const view = await render(
      <TrainerStatus status="connected" label="KICKR CORE" />,
    );
    expect(view.getByText("KICKR CORE")).toBeTruthy();
  });
});

describe("Tile", () => {
  it("shows the label, value and optional sub-line", async () => {
    const view = await render(
      <Tile label="Total time" value="12:30" sub="3:00 left" />,
    );
    expect(view.getByText("Total time")).toBeTruthy();
    expect(view.getByText("12:30")).toBeTruthy();
    expect(view.getByText("3:00 left")).toBeTruthy();
  });

  it("omits the sub-line when there is none", async () => {
    const view = await render(<Tile label="Avg power" value="212" />);
    expect(view.queryByText("3:00 left")).toBeNull();
  });
});

describe("MetricTiles", () => {
  it("rounds cadence and shows one decimal of speed", async () => {
    const view = await render(<MetricTiles cadence={87.6} speedKph={31.44} />);
    expect(view.getByText("88")).toBeTruthy();
    expect(view.getByText("31.4")).toBeTruthy();
  });

  it("shows placeholders when the trainer reports neither", async () => {
    const view = await render(<MetricTiles />);
    expect(view.getAllByText("--")).toHaveLength(2);
  });
});
