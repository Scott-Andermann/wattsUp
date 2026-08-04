import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";
import type { AuthoredTrack } from "@/tracks/types";

describe("deriveTrack", () => {
  it("lays segments end to end from the start/finish line", () => {
    const track = deriveTrack(THE_BLOCK);
    // First 3: 150 m at -5 %, corner arc at 0 %, 286 m at 0 %
    expect(track.segments[0]).toEqual({ startM: 0, lengthM: 150, gradePct: -5 });
    expect(track.segments[1].startM).toBeCloseTo(150, 6);
    expect(track.segments[2].startM).toBeCloseTo(150 + (90 * Math.PI * 8) / 180, 6);
  });

  it("sums element lengths into lapDistanceM", () => {
    expect(deriveTrack(THE_BLOCK).lapDistanceM).toBeCloseTo(1200.5, 1);
  });

  it("numbers corners from 1 and records entry, exit and arc", () => {
    const [t1] = deriveTrack(THE_BLOCK).corners;
    expect(t1.index).toBe(1);
    expect(t1.entryDistanceM).toBe(150);
    expect(t1.arcLengthM).toBeCloseTo((90 * Math.PI * 8) / 180, 6);
    expect(t1.exitDistanceM).toBeCloseTo(150 + (90 * Math.PI * 8) / 180, 6);
    expect(t1.radiusM).toBe(8);
    expect(t1.turnDeg).toBe(90);
    expect(t1.gradePct).toBe(0);
  });

  it("derives The Block's four corners with their authored radii", () => {
    const track = deriveTrack(THE_BLOCK);
    expect(track.corners.map((c) => c.radiusM)).toEqual([8, 18, 40, 12]);
    expect(track.lapDistanceM).toBeCloseTo(1200.5, 1);
  });

  it("counts elevation gain from positive-grade segments only", () => {
    expect(deriveTrack(THE_BLOCK).elevationGainM).toBeCloseTo(12, 6);
  });

  it("throws on a track that does not close", () => {
    const open: AuthoredTrack = {
      slug: "open",
      name: "Open",
      description: "",
      elements: [{ kind: "straight", m: 100, pct: 0 }],
    };
    expect(() => deriveTrack(open)).toThrow(/does not close/i);
  });
});
