import { generateStage } from "@/game/storyGenerator";
import {
  buildStubFlavors,
  createStubFlavorProvider,
} from "@/game/stubFlavorProvider";
import { FTP, interval } from "@/game/testing/helpers";

const stage = generateStage(
  [interval(60, 150), interval(60, 350), interval(60, 150)],
  FTP
);

describe("buildStubFlavors", () => {
  it("returns one non-empty string per landmark", () => {
    const flavors = buildStubFlavors(stage);
    expect(flavors).toHaveLength(stage.landmarks.length);
    for (const flavor of flavors) {
      expect(flavor.length).toBeGreaterThan(0);
    }
  });

  it("is deterministic for the same stage", () => {
    expect(buildStubFlavors(stage)).toEqual(buildStubFlavors(stage));
  });

  it("varies with the theme / signature", () => {
    const other = generateStage(
      [interval(120, 150), interval(300, 250), interval(120, 150)],
      FTP
    );
    expect(buildStubFlavors(other)).not.toEqual(buildStubFlavors(stage));
  });
});

describe("createStubFlavorProvider", () => {
  it("resolves to buildStubFlavors with no delay", async () => {
    const provider = createStubFlavorProvider({ delayMs: 0 });
    await expect(provider(stage)).resolves.toEqual(buildStubFlavors(stage));
  });

  it("honors an injected delay", async () => {
    jest.useFakeTimers();
    const provider = createStubFlavorProvider({ delayMs: 250 });
    const pending = provider(stage);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });

    await jest.advanceTimersByTimeAsync(249);
    expect(settled).toBe(false);

    await jest.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual(buildStubFlavors(stage));
    expect(settled).toBe(true);
    jest.useRealTimers();
  });
});
