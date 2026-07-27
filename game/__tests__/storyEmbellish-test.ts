import { FTP, interval } from "@/game/testing/helpers";
import { embellishStage } from "@/game/storyEmbellish";
import { generateStage } from "@/game/storyGenerator";

// A deliberately small two-landmark stage, so a provider returns exactly two flavors.
const stage = generateStage([interval(60, 150), interval(60, 350)], FTP);

describe("embellishStage", () => {
  it("returns the stage unchanged with no provider", async () => {
    expect(await embellishStage(stage)).toEqual(stage);
  });

  it("applies flavor text from the provider", async () => {
    const result = await embellishStage(stage, async () => ["a", "b"]);
    expect(result.landmarks.map((l) => l.flavor)).toEqual(["a", "b"]);
  });

  it("never mutates the input stage", async () => {
    await embellishStage(stage, async () => ["a", "b"]);
    expect(stage.landmarks[0].flavor).toBeUndefined();
  });

  it("falls back to the plain stage when the provider throws", async () => {
    const result = await embellishStage(stage, async () => {
      throw new Error("offline");
    });
    expect(result).toEqual(stage);
  });

  it("falls back when the provider returns the wrong number of entries", async () => {
    expect(await embellishStage(stage, async () => ["only one"])).toEqual(stage);
  });

  it("falls back when the provider exceeds the timeout", async () => {
    const slow = () => new Promise<string[]>((resolve) => setTimeout(() => resolve(["a", "b"]), 50));
    expect(await embellishStage(stage, slow, { timeoutMs: 5 })).toEqual(stage);
  });
});
