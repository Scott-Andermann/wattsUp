import { gapBetween, lapPosition, nextCorner } from "@/game/lapPosition";
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";

const track = deriveTrack(THE_BLOCK);

describe("lapPosition", () => {
  it("is lap 0 at the line", () => {
    expect(lapPosition(track, 0)).toEqual({ lap: 0, lapLocalM: 0, gradePct: -5 });
  });

  it("wraps rather than expanding", () => {
    const p = lapPosition(track, track.lapDistanceM + 10);
    expect(p.lap).toBe(1);
    expect(p.lapLocalM).toBeCloseTo(10, 6);
    expect(p.gradePct).toBe(-5);
  });

  it("reads the 8% wall on any lap", () => {
    const onTheWall = 900; // inside element 9: 866.7 .. 1016.7
    expect(lapPosition(track, onTheWall).gradePct).toBe(8);
    expect(lapPosition(track, track.lapDistanceM * 4 + onTheWall).gradePct).toBe(8);
  });
});

describe("nextCorner", () => {
  it("looks ahead to T1 from the line", () => {
    const { corner, distanceToEntryM } = nextCorner(track, 0);
    expect(corner.index).toBe(1);
    expect(distanceToEntryM).toBeCloseTo(150, 6);
  });

  it("wraps past the last corner to T1 on the next lap", () => {
    const afterT4 = track.corners[3].exitDistanceM + 1;
    const { corner, distanceToEntryM } = nextCorner(track, afterT4);
    expect(corner.index).toBe(1);
    expect(distanceToEntryM).toBeCloseTo(
      track.lapDistanceM - afterT4 + track.corners[0].entryDistanceM,
      6
    );
  });

  it("returns the corner it is inside, with a zero distance to entry", () => {
    const insideT2 = track.corners[1].entryDistanceM + 1;
    const { corner, distanceToEntryM } = nextCorner(track, insideT2);
    expect(corner.index).toBe(2);
    expect(distanceToEntryM).toBe(0);
  });
});

describe("gapBetween", () => {
  it("measures along the road, not around the lap", () => {
    expect(gapBetween(120, 100)).toBe(20);
  });

  it("clamps overlap to zero — riders may cross", () => {
    expect(gapBetween(100, 105)).toBe(0);
  });
});
