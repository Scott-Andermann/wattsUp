import { render } from "@testing-library/react-native";
import React from "react";

import { GateCue } from "@/components/race/GateCue";
import { HUD } from "@/constants/hud";

const colourOf = (node: { props: Record<string, unknown> }): string | undefined =>
  ([] as { color?: string }[])
    .concat(node.props.style as { color?: string }[])
    .reduce<string | undefined>((found, s) => s?.color ?? found, undefined);

describe("GateCue", () => {
  it("shows the gate and the current speed, both whole kph", async () => {
    const { getByText } = await render(<GateCue targetKph={18} speedKph={31.4} />);
    expect(getByText("18")).toBeTruthy();
    expect(getByText("31")).toBeTruthy();
  });

  it("burns the current speed while the rider is over the gate", async () => {
    const { getByText } = await render(<GateCue targetKph={18} speedKph={31.4} />);
    expect(colourOf(getByText("31"))).toBe(HUD.over);
  });

  it("turns it to the accent once the gate is met", async () => {
    // 17 against an 18 gate, so the two figures stay distinguishable by text.
    const { getByText } = await render(<GateCue targetKph={18} speedKph={17} />);
    expect(colourOf(getByText("17"))).toBe(HUD.accent);
  });
});
