import {
  PLAYER_ID,
  RACE_DURATION_SEC,
  RACE_LAPS,
  raceSampleAt,
  RIDER_IDS,
} from "@/components/race/prototype/cannedRace";
import { trackPolyline } from "@/tracks/geometry";
import { THE_BLOCK } from "@/tracks/theBlock";

const geometry = trackPolyline(THE_BLOCK);
const at = (t: number) => raceSampleAt(geometry, t);
const find = (t: number, id: string) => at(t).find((r) => r.id === id)!;

describe("raceSampleAt", () => {
  it("fields eight riders including the player", () => {
    expect(RIDER_IDS).toHaveLength(8);
    expect(RIDER_IDS).toContain(PLAYER_ID);
    expect(at(0)).toHaveLength(8);
  });

  it("starts everyone on the line", () => {
    for (const rider of at(0)) expect(rider.distanceM).toBeCloseTo(0, 6);
  });

  it("never moves a rider backwards", () => {
    for (const id of RIDER_IDS) {
      let prev = -1;
      for (let t = 0; t <= RACE_DURATION_SEC; t += 5) {
        const d = find(t, id).distanceM;
        expect(d).toBeGreaterThanOrEqual(prev);
        prev = d;
      }
    }
  });

  it("finishes the full distance inside the scripted duration", () => {
    const lapDistanceM = geometry.lapDistanceM;
    const leader = Math.max(
      ...at(RACE_DURATION_SEC).map((r) => r.distanceM),
    );
    expect(leader).toBeGreaterThanOrEqual(lapDistanceM * RACE_LAPS);
  });

  it("is deterministic", () => {
    expect(at(217)).toEqual(at(217));
  });

  describe("the set-pieces really happen", () => {
    it("holds the pack together early", () => {
      const spread = at(60).map((r) => r.distanceM);
      expect(Math.max(...spread) - Math.min(...spread)).toBeLessThan(20);
    });

    it("sends one rider clear, marked as attacking", () => {
      const sample = at(190);
      const attacker = sample.find((r) => r.state === "attacking");
      expect(attacker).toBeDefined();

      const others = sample.filter((r) => r.id !== attacker!.id);
      const lead = attacker!.distanceM - Math.max(...others.map((r) => r.distanceM));
      expect(lead).toBeGreaterThan(20);
    });

    it("brings the attack back", () => {
      const sample = at(280);
      const spread = sample.map((r) => r.distanceM);
      expect(Math.max(...spread) - Math.min(...spread)).toBeLessThan(40);
      expect(sample.some((r) => r.state === "attacking")).toBe(false);
    });

    it("cracks a rider, who loses places and stays lost", () => {
      const early = at(290);
      const late = at(400);
      const cracked = late.find((r) => r.state === "cracked");
      expect(cracked).toBeDefined();

      const placeAt = (sample: typeof early, id: string) =>
        [...sample].sort((a, b) => b.distanceM - a.distanceM).findIndex((r) => r.id === id);

      expect(placeAt(late, cracked!.id)).toBeGreaterThan(placeAt(early, cracked!.id));
      expect(placeAt(at(RACE_DURATION_SEC), cracked!.id)).toBe(7);
    });

    it("puts the player mid-pack at the start", () => {
      const order = [...at(60)].sort((a, b) => b.distanceM - a.distanceM);
      const place = order.findIndex((r) => r.id === PLAYER_ID);
      expect(place).toBeGreaterThan(0);
      expect(place).toBeLessThan(7);
    });

    it("slows the field on the wall and lets it run on the descent", () => {
      // Sampled across a lap, the slowest moment is uphill and the fastest is down.
      let slowest = { speedMps: Infinity, gradePct: 0 };
      let fastest = { speedMps: -Infinity, gradePct: 0 };
      for (let t = 40; t < 160; t += 2) {
        const you = find(t, PLAYER_ID);
        if (you.speedMps < slowest.speedMps) slowest = you;
        if (you.speedMps > fastest.speedMps) fastest = you;
      }
      expect(slowest.gradePct).toBeGreaterThan(0);
      expect(fastest.gradePct).toBeLessThan(0);
    });
  });
});
