import { render } from "@testing-library/react-native";
import React from "react";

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
