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

describe("gates", () => {
  it("converts the authored kph to m/s once, at derive time", () => {
    const track = deriveTrack(THE_BLOCK);
    const [t1, t2, t3, t4] = track.corners;

    expect(t1.gateSpeedMps).toBeCloseTo(18 / 3.6, 10);
    expect(t2.gateSpeedMps).toBeCloseTo(24 / 3.6, 10);
    expect(t3.gateSpeedMps).toBeCloseTo(48 / 3.6, 10);
    expect(t4.gateSpeedMps).toBeCloseTo(27 / 3.6, 10);
  });

  it("carries the authored lead through untouched", () => {
    const [t1, t2, t3, t4] = deriveTrack(THE_BLOCK).corners;
    expect([t1.gateLeadM, t2.gateLeadM, t3.gateLeadM, t4.gateLeadM]).toEqual([95, 55, 25, 30]);
  });

  it("never arms a gate inside the previous corner", () => {
    // The load-bearing invariant of the whole set: an arm point that reached
    // back past the previous exit would put two gates on the road at once.
    const track = deriveTrack(THE_BLOCK);
    track.corners.forEach((corner, i) => {
      const armAtM = corner.entryDistanceM - corner.gateLeadM;
      const previousExitM = i === 0 ? 0 : track.corners[i - 1].exitDistanceM;
      expect(armAtM).toBeGreaterThan(previousExitM);
    });
  });
});
