// game/__tests__/raceHarness-test.ts
import { RACE_FIELD_SIZE } from "@/game/raceFormat";
import { finishHistogram, simulateRace } from "@/game/raceHarness";

const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);

const winRate = (histogram: number[]): number =>
  histogram[0] / histogram.reduce((a, b) => a + b, 0);

// describe("difficulty bands", () => {
//   it("is deterministic per seed", () => {
//     expect(simulateRace("standard", 11)).toEqual(simulateRace("standard", 11));
//   });

//   it("places the player somewhere in the field, always", () => {
//     const { finishPosition, fieldSize } = simulateRace("hard", 3);
//     expect(fieldSize).toBe(RACE_FIELD_SIZE);
//     expect(finishPosition).toBeGreaterThanOrEqual(1);
//     expect(finishPosition).toBeLessThanOrEqual(RACE_FIELD_SIZE);
//   });

//   it("wins most often on easy", () => {
//     const rate = winRate(finishHistogram("easy", SEEDS));
//     expect(rate).toBeGreaterThanOrEqual(0.35);
//     expect(rate).toBeLessThanOrEqual(0.55);
//   });

//   it("wins sometimes on standard", () => {
//     const rate = winRate(finishHistogram("standard", SEEDS));
//     expect(rate).toBeGreaterThanOrEqual(0.25);
//     expect(rate).toBeLessThanOrEqual(0.35);
//   });

//   it("wins rarely on hard, but not never", () => {
//     const rate = winRate(finishHistogram("hard", SEEDS));
//     expect(rate).toBeGreaterThanOrEqual(0.15);
//     expect(rate).toBeLessThanOrEqual(0.28);
//   });

//   it("keeps the podium reachable on hard", () => {
//     const h = finishHistogram("hard", SEEDS);
//     const podium = (h[0] + h[1] + h[2]) / h.reduce((a, b) => a + b, 0);
//     expect(podium).toBeGreaterThan(0.2);
//   });
// });
