import { FTP, interval } from "@/game/testing/helpers";
import { classifyArchetypes, generateStage } from "@/game/storyGenerator";
import type { RideInterval } from "@/utilities/types";

// warmup 10min @150, 4 x (2min @325 / 2min @125), cooldown 5min @125
const classicWorkout: RideInterval[] = [
  interval(600, 150),
  interval(120, 325),
  interval(120, 125),
  interval(120, 325),
  interval(120, 125),
  interval(120, 325),
  interval(120, 125),
  interval(120, 325),
  interval(300, 125),
];

describe("classifyArchetypes", () => {
  it("marks a short supra-threshold effort as a sprint", () => {
    expect(classifyArchetypes([interval(60, 325)], FTP)).toEqual(["sprint"]);
  });

  it("marks a long supra-threshold effort as a climb", () => {
    expect(classifyArchetypes([interval(300, 325)], FTP)).toEqual(["climb"]);
  });

  it("marks a near-threshold effort as a climb", () => {
    expect(classifyArchetypes([interval(300, 240)], FTP)).toEqual(["climb"]);
  });

  it("marks a sub-threshold effort as tempo", () => {
    expect(classifyArchetypes([interval(300, 200)], FTP)).toEqual(["tempo"]);
  });

  it("promotes the leading easy block to warmup", () => {
    expect(classifyArchetypes(classicWorkout, FTP)[0]).toBe("warmup");
  });

  it("promotes the trailing easy block to cooldown", () => {
    const result = classifyArchetypes(classicWorkout, FTP);
    expect(result[result.length - 1]).toBe("cooldown");
  });

  it("leaves interior easy blocks as recovery", () => {
    expect(classifyArchetypes(classicWorkout, FTP)[2]).toBe("recovery");
  });

  it("resolves percentage targets against FTP", () => {
    expect(classifyArchetypes([interval(60, 130, "percent")], FTP)).toEqual(["sprint"]);
  });

  it("handles an all-easy workout without crashing", () => {
    const result = classifyArchetypes([interval(600, 120), interval(600, 120)], FTP);
    expect(result).toEqual(["warmup", "warmup"]);
  });
});

describe("generateStage", () => {
  it("produces one landmark per interval", () => {
    expect(generateStage(classicWorkout, FTP).landmarks).toHaveLength(9);
  });

  it("sums total duration", () => {
    expect(generateStage(classicWorkout, FTP).totalDurationSec).toBe(1740);
  });

  it("resolves target watts onto each landmark", () => {
    expect(generateStage(classicWorkout, FTP).landmarks[1].targetWatts).toBe(325);
  });

  it("flags work landmarks", () => {
    const { landmarks } = generateStage(classicWorkout, FTP);
    expect(landmarks[1].isWork).toBe(true);
    expect(landmarks[2].isWork).toBe(false);
    expect(landmarks[0].isWork).toBe(false);
  });

  it("is fully deterministic for the same workout", () => {
    expect(generateStage(classicWorkout, FTP)).toEqual(generateStage(classicWorkout, FTP));
  });

  it("tells a different story for a different workout", () => {
    const other = [interval(600, 150), interval(480, 260), interval(300, 125)];
    expect(generateStage(other, FTP).workoutSignature).not.toBe(
      generateStage(classicWorkout, FTP).workoutSignature
    );
  });

  it("numbers repeated landmarks of the same archetype", () => {
    const names = generateStage(classicWorkout, FTP)
      .landmarks.filter((l) => l.archetype === "sprint")
      .map((l) => l.name);
    expect(names).toHaveLength(4);
    expect(new Set(names).size).toBe(4);
    expect(names[3]).toMatch(/ 4$/);
  });

  it("does not number a landmark that appears once", () => {
    const stage = generateStage(classicWorkout, FTP);
    expect(stage.landmarks[0].name).not.toMatch(/ \d+$/);
  });

  it("assigns a theme", () => {
    expect(generateStage(classicWorkout, FTP).theme.length).toBeGreaterThan(0);
  });

  it("handles an empty workout", () => {
    const stage = generateStage([], FTP);
    expect(stage.landmarks).toEqual([]);
    expect(stage.totalDurationSec).toBe(0);
  });
});
