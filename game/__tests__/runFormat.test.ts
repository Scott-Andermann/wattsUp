import {
  MAIN_ROOM_COUNT,
  mixSeed,
  roomBlock,
  roomKindAt,
  RUN_ROOM_KINDS,
} from "@/game/runFormat";

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

describe("mixSeed", () => {
  it("is stable for the same inputs", () => {
    expect(mixSeed(42, "block", 0)).toBe(mixSeed(42, "block", 0));
  });

  it("separates salts and indices", () => {
    expect(mixSeed(42, "block", 0)).not.toBe(mixSeed(42, "block", 1));
    expect(mixSeed(42, "block", 0)).not.toBe(mixSeed(42, "offer", 0));
    expect(mixSeed(42, "block", 0)).not.toBe(mixSeed(43, "block", 0));
  });
});

describe("roomBlock", () => {
  it("draws only the room kinds that exist so far", () => {
    expect(RUN_ROOM_KINDS).toEqual(["hold", "climb", "sprint", "grind"]);
  });

  it("holds a main run's worth of rooms, drawn from those kinds", () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const block = roomBlock(seed, 0);
      expect(block).toHaveLength(MAIN_ROOM_COUNT);
      for (const kind of block) expect(RUN_ROOM_KINDS).toContain(kind);
    }
  });

  it("draws every kind, the Sprint included, over 200 seeds", () => {
    const drawn = new Set(SEEDS.flatMap((seed) => roomBlock(seed, 0)));
    expect([...drawn].sort()).toEqual([...RUN_ROOM_KINDS].sort());
  });

  it("is the same block for the same seed", () => {
    expect(roomBlock(1234, 0)).toEqual(roomBlock(1234, 0));
    expect(roomBlock(1234, 3)).toEqual(roomBlock(1234, 3));
  });

  it("varies with the seed", () => {
    const blocks = new Set(SEEDS.slice(0, 20).map((s) => roomBlock(s, 0).join(",")));
    expect(blocks.size).toBeGreaterThan(1);
  });
});

describe("roomKindAt", () => {
  it("reads 1-based rooms out of consecutive blocks", () => {
    const seed = 99;
    expect(roomKindAt(seed, 1)).toBe(roomBlock(seed, 0)[0]);
    expect(roomKindAt(seed, MAIN_ROOM_COUNT)).toBe(roomBlock(seed, 0)[MAIN_ROOM_COUNT - 1]);
    expect(roomKindAt(seed, MAIN_ROOM_COUNT + 1)).toBe(roomBlock(seed, 1)[0]);
  });

  it("never repeats a kind back to back, across block boundaries too, over 200 seeds", () => {
    for (const seed of SEEDS) {
      for (let room = 2; room <= 3 * MAIN_ROOM_COUNT; room++) {
        expect(roomKindAt(seed, room)).not.toBe(roomKindAt(seed, room - 1));
      }
    }
  });
});
