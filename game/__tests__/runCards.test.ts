import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import {
  ALL_IN_SCORE_MULT,
  CARD_POOL,
  CARD_TEXT,
  crackConfigFor,
  GLASS_LEGS_MULT,
  isOneShot,
  METRONOME_HOLD_MULT,
  offerCards,
  ONE_SHOT_CARDS,
  roomMult,
  roomScore,
} from "@/game/runCards";
import type { RunCardId, RunState } from "@/utilities/types";

const owned = (...ids: RunCardId[]): RunState["cards"] =>
  ids.map((id) => ({ id, consumed: false }));

describe("CARD_POOL", () => {
  it("holds all eleven cards once each", () => {
    expect(CARD_POOL).toHaveLength(11);
    expect(new Set(CARD_POOL).size).toBe(11);
  });

  it("names every card with a one-line effect", () => {
    for (const id of CARD_POOL) {
      expect(CARD_TEXT[id].name.length).toBeGreaterThan(0);
      expect(CARD_TEXT[id].effect.length).toBeGreaterThan(0);
    }
    expect(CARD_TEXT.metronome).toEqual({ name: "Metronome", effect: "+2 mult on Hold rooms" });
  });
});

describe("offerCards", () => {
  it("offers three distinct cards from the pool", () => {
    for (let draft = 0; draft < 50; draft++) {
      const offer = offerCards(7, draft, false);
      expect(offer).toHaveLength(3);
      expect(new Set(offer).size).toBe(3);
      for (const id of offer) expect(CARD_POOL).toContain(id);
    }
  });

  it("is deterministic per seed and draft index", () => {
    expect(offerCards(7, 3, false)).toEqual(offerCards(7, 3, false));
    expect(offerCards(123456, 0, false)).toEqual(offerCards(123456, 0, false));
  });

  it("varies with the draft index and with the seed", () => {
    const byDraft = new Set(Array.from({ length: 5 }, (_, i) => offerCards(7, i, false).join()));
    expect(byDraft.size).toBeGreaterThan(1);
    const bySeed = new Set(Array.from({ length: 5 }, (_, s) => offerCards(s, 0, false).join()));
    expect(bySeed.size).toBeGreaterThan(1);
  });

  it("offers every card in the pool across 500 draft indices", () => {
    const seen = new Set<RunCardId>();
    for (let draft = 0; draft < 500; draft++) offerCards(7, draft, false).forEach((id) => seen.add(id));
    expect([...seen].sort()).toEqual([...CARD_POOL].sort());
  });

  it("never offers Second Wind while an unused one is held, but still offers every other card", () => {
    const seen = new Set<RunCardId>();
    for (let draft = 0; draft < 500; draft++) {
      const offer = offerCards(7, draft, true);
      expect(offer).toHaveLength(3);
      expect(new Set(offer).size).toBe(3);
      offer.forEach((id) => seen.add(id));
    }
    expect([...seen].sort()).toEqual(CARD_POOL.filter((id) => id !== "secondWind").sort());
  });
});

describe("roomScore", () => {
  it("pins Metronome's mult", () => {
    expect(METRONOME_HOLD_MULT).toBe(2);
  });

  it("is the rounded base with no cards", () => {
    expect(roomScore({ basePoints: 240, kind: "hold", cards: [] })).toBe(240);
    expect(roomScore({ basePoints: 239.5, kind: "hold", cards: [] })).toBe(240);
  });

  it("triples a Hold room with Metronome: 240 → 720", () => {
    expect(roomScore({ basePoints: 240, kind: "hold", cards: owned("metronome") })).toBe(720);
  });

  it("gives Metronome no effect on a Climb room: 240 → 240", () => {
    expect(roomScore({ basePoints: 240, kind: "climb", cards: owned("metronome") })).toBe(240);
  });

  it("doubles an All In room after the mults: 240 → 720 → 1440", () => {
    expect(ALL_IN_SCORE_MULT).toBe(2);
    expect(roomScore({ basePoints: 240, kind: "hold", cards: owned("metronome"), allIn: true })).toBe(
      1440,
    );
    expect(roomScore({ basePoints: 240, kind: "hold", cards: [], allIn: false })).toBe(240);
  });

  it("leaves a room alone for cards that have no effect yet", () => {
    const inert = CARD_POOL.filter((id) => id !== "metronome" && id !== "glassLegs");
    expect(roomScore({ basePoints: 240, kind: "hold", cards: owned(...inert) })).toBe(240);
  });
});

describe("crackConfigFor", () => {
  it("is the default detector with no Glass Legs", () => {
    expect(DEFAULT_CRACK_CONFIG).toEqual({ shortfallPct: 0.1, sustainedSec: 30 });
    expect(crackConfigFor([])).toEqual(DEFAULT_CRACK_CONFIG);
    expect(crackConfigFor(owned("metronome", "secondWind"))).toEqual(DEFAULT_CRACK_CONFIG);
  });

  it("halves the sustained time per Glass Legs copy, with no floor", () => {
    expect(crackConfigFor(owned("glassLegs"))).toEqual({ shortfallPct: 0.1, sustainedSec: 15 });
    expect(crackConfigFor(owned("glassLegs", "metronome", "glassLegs")).sustainedSec).toBe(7.5);
    expect(crackConfigFor(owned("glassLegs", "glassLegs", "glassLegs")).sustainedSec).toBe(3.75);
  });
});

describe("roomMult", () => {
  it("is 1 with no cards and 1 + METRONOME_HOLD_MULT with Metronome on Hold", () => {
    expect(roomMult({ kind: "hold", cards: [] })).toBe(1);
    expect(roomMult({ kind: "hold", cards: owned("metronome") })).toBe(1 + METRONOME_HOLD_MULT);
  });

  it("adds GLASS_LEGS_MULT per Glass Legs copy, on every room", () => {
    expect(GLASS_LEGS_MULT).toBe(1.5);
    expect(roomMult({ kind: "hold", cards: owned("glassLegs") })).toBe(2.5);
    expect(roomMult({ kind: "hold", cards: owned("glassLegs", "glassLegs") })).toBe(4);
    expect(roomMult({ kind: "hold", cards: owned("metronome", "glassLegs") })).toBe(4.5);
  });
});

describe("ONE_SHOT_CARDS", () => {
  it("is Tailwind, Deep Breath and All In", () => {
    expect(ONE_SHOT_CARDS).toEqual(["tailwind", "deepBreath", "allIn"]);
    expect(CARD_POOL.filter(isOneShot)).toEqual(["tailwind", "deepBreath", "allIn"]);
  });
});
