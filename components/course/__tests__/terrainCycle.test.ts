import {
  isFollowUseful,
  nextTerrainView,
} from "@/components/course/terrainCycle";

const LONG = 10_000;
const SHORT = 3_000;
const RADIUS = 2_000;

describe("nextTerrainView", () => {
  it("goes profile to route", () => {
    expect(nextTerrainView("profile", true, LONG, RADIUS)).toBe("route");
  });

  it("goes route to follow on a route longer than the window", () => {
    expect(nextTerrainView("route", true, LONG, RADIUS)).toBe("follow");
  });

  it("skips follow when the window would cover the whole route", () => {
    expect(nextTerrainView("route", true, SHORT, RADIUS)).toBe("profile");
  });

  it("treats a route exactly the width of the window as too short", () => {
    expect(nextTerrainView("route", true, RADIUS * 2, RADIUS)).toBe("profile");
  });

  it("goes follow back to profile", () => {
    expect(nextTerrainView("follow", true, LONG, RADIUS)).toBe("profile");
  });

  it("never leaves profile without a route", () => {
    expect(nextTerrainView("profile", false, LONG, RADIUS)).toBe("profile");
  });

  it("returns to profile from a stale view when the route is gone", () => {
    expect(nextTerrainView("follow", false, LONG, RADIUS)).toBe("profile");
  });
});

describe("isFollowUseful", () => {
  it("is useful on a route longer than the window", () => {
    expect(isFollowUseful(LONG, RADIUS)).toBe(true);
  });

  it("is not useful on a route shorter than the window", () => {
    expect(isFollowUseful(SHORT, RADIUS)).toBe(false);
  });

  it("treats a route exactly the width of the window as too short", () => {
    expect(isFollowUseful(RADIUS * 2, RADIUS)).toBe(false);
  });
});
