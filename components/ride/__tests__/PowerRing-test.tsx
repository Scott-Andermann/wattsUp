import { render } from "@testing-library/react-native";
import React from "react";

import { PowerRing } from "@/components/ride/PowerRing";
import { intensityColor } from "@/game/intensityColor";

describe("PowerRing", () => {
  it("shows the target beneath the number in target mode", async () => {
    const view = await render(
      <PowerRing watts={210} scale={{ kind: "target", target: 250 }} />,
    );

    expect(view.getByText("target 250 W")).toBeTruthy();
    expect(view.getByText("210")).toBeTruthy();
  });

  it("shows the zone instead of a target in intensity mode", async () => {
    const view = await render(
      <PowerRing watts={260} scale={{ kind: "intensity", ftp: 250 }} />,
    );

    expect(view.getByText("VO2")).toBeTruthy();
    expect(view.queryByText(/target/)).toBeNull();
  });

  it("colours the zone label by intensity", async () => {
    const view = await render(
      <PowerRing watts={125} scale={{ kind: "intensity", ftp: 250 }} />,
    );

    const label = view.getByText("Endurance");
    expect(JSON.stringify(label.props.style)).toContain(
      intensityColor(125, 250),
    );
  });

  it("renders a placeholder rather than a number when not live", async () => {
    const view = await render(
      <PowerRing watts={0} scale={{ kind: "intensity", ftp: 250 }} live={false} />,
    );

    expect(view.getByText("--")).toBeTruthy();
  });
});
