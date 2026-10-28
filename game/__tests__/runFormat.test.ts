import {
  BOSS_ROOM_KIND,
  ENDLESS_INTENSITY_STEP,
  EXTRA_ROOM_KINDS,
  isEndless,
  MAIN_ROOM_COUNT,
  mixSeed,
  REGULAR_ROOM_KINDS,
  roomBlock,
  roomIntensity,
  roomKindAt,
} from "@/game/runFormat";
import type { RunRoomKind } from "@/utilities/types";

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

const count = (rooms: RunRoomKind[], kind: RunRoomKind) =>
  rooms.filter((room) => room === kind).length;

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
  it("pins the composition", () => {
    expect(REGULAR_ROOM_KINDS).toEqual(["hold", "climb", "sprint", "grind"]);
    expect(EXTRA_ROOM_KINDS).toEqual(["hold", "climb", "grind"]);
    expect(BOSS_ROOM_KIND).toBe("ramp");
    expect(MAIN_ROOM_COUNT).toBe(6);
  });

  it("closes every block with the Ramp, over 200 seeds", () => {
    for (const seed of SEEDS) {
      const block = roomBlock(seed, 0);
      expect(block).toHaveLength(MAIN_ROOM_COUNT);
      expect(block[MAIN_ROOM_COUNT - 1]).toBe("ramp");
      expect(roomBlock(seed, 1)[MAIN_ROOM_COUNT - 1]).toBe("ramp");
    }
  });

  it("rides each regular kind once plus one extra Hold, Climb or Grind before it, over 200 seeds", () => {
    for (const seed of SEEDS) {
      const rooms = roomBlock(seed, 0).slice(0, MAIN_ROOM_COUNT - 1);
      expect(count(rooms, "sprint")).toBe(1);
      expect(count(rooms, "ramp")).toBe(0);
      const doubled = (["hold", "climb", "grind"] as const).filter((k) => count(rooms, k) === 2);
      const single = (["hold", "climb", "grind"] as const).filter((k) => count(rooms, k) === 1);
      expect(doubled).toHaveLength(1);
      expect(single).toHaveLength(2);
    }
  });

  it("draws each extra kind over 200 seeds", () => {
    const extras = new Set(
      SEEDS.map((seed) => {
        const rooms = roomBlock(seed, 0);
        return (["hold", "climb", "grind"] as const).find((k) => count(rooms, k) === 2);
      }),
    );
    expect([...extras].sort()).toEqual(["climb", "grind", "hold"]);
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
    expect(roomKindAt(seed, MAIN_ROOM_COUNT)).toBe("ramp");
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

describe("endless", () => {
  it("pins the intensity step at 4 % a room", () => {
    expect(ENDLESS_INTENSITY_STEP).toBe(0.04);
  });

  it("holds intensity at 1 through the main run's six rooms", () => {
    for (let room = 1; room <= 6; room++) expect(roomIntensity(room)).toBe(1);
  });

  it("raises it 4 % a room past the finish, uncapped: 1.04 at room 7, 1.24 at room 12", () => {
    expect(roomIntensity(7)).toBe(1.04);
    expect(roomIntensity(12)).toBe(1.24);
    expect(roomIntensity(56)).toBe(3);
  });

  it("starts with room 7", () => {
    expect(isEndless(6)).toBe(false);
    expect(isEndless(7)).toBe(true);
    expect(isEndless(1)).toBe(false);
  });
});
