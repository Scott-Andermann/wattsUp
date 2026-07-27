import { formatPatternKey } from "@/game/effortSets";

describe("formatPatternKey", () => {
  it("renders whole minutes", () => {
    expect(formatPatternKey("2x240")).toBe("2 x 4:00");
  });

  it("renders minutes and seconds", () => {
    expect(formatPatternKey("1x90")).toBe("1 x 1:30");
  });

  it("renders sub-minute efforts in seconds", () => {
    expect(formatPatternKey("4x30")).toBe("4 x 30s");
  });

  it("passes an unparseable key straight through", () => {
    expect(formatPatternKey("weird-key")).toBe("weird-key");
  });
});
