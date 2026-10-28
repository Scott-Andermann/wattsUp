import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import {
  ALL_IN_SCORE_MULT,
  CARD_POOL,
  CARD_TEXT,
  crackConfigFor,
  GLASS_LEGS_MULT,
  isOneShot,
  KICK_SPRINT_XMULT,
  METRONOME_HOLD_MULT,
  MOUNTAIN_GOAT_CLIMB_MULT,
  offerCards,
  ONE_SHOT_CARDS,
  PYRO_MULT_PER_MATCH,
  roomMult,
  type RoomCardsInput,
  roomScore,
  SNOWBALL_MULT_PER_ROOM,
  STEADY_XMULT,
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

/** A room with no shortfall, first of the run, nothing burned; override what the case needs. */
const room = (overrides: Partial<RoomCardsInput> = {}): RoomCardsInput => ({
  kind: "hold",
  cards: [],
  shortfallSec: 0,
  roomsClearedBefore: 0,
  matchesBurned: 0,
  allIn: false,
  ...overrides,
});

describe("roomScore", () => {
  it("pins every score card's number", () => {
    expect(METRONOME_HOLD_MULT).toBe(2);
    expect(MOUNTAIN_GOAT_CLIMB_MULT).toBe(2);
    expect(SNOWBALL_MULT_PER_ROOM).toBe(0.25);
    expect(PYRO_MULT_PER_MATCH).toBe(0.5);
    expect(KICK_SPRINT_XMULT).toBe(1.5);
    expect(STEADY_XMULT).toBe(1.5);
  });

  it("is the rounded base with no cards", () => {
    expect(roomScore({ ...room(), basePoints: 240 })).toBe(240);
    expect(roomScore({ ...room(), basePoints: 239.5 })).toBe(240);
  });

  it("triples a Hold room with Metronome: 240 → 720", () => {
    expect(roomScore({ ...room({ cards: owned("metronome") }), basePoints: 240 })).toBe(720);
  });

  it("gives Metronome no effect on a Climb room: 240 → 240", () => {
    const climb = room({ kind: "climb", cards: owned("metronome") });
    expect(roomScore({ ...climb, basePoints: 240 })).toBe(240);
  });

  it("triples a Climb room with Mountain Goat, and leaves a Hold alone", () => {
    const goat = owned("mountainGoat");
    expect(roomScore({ ...room({ kind: "climb", cards: goat }), basePoints: 240 })).toBe(720);
    expect(roomScore({ ...room({ kind: "hold", cards: goat }), basePoints: 240 })).toBe(240);
  });

  it("adds Snowball's mult per room cleared before: Metronome + Snowball, 4 cleared, on Hold: 240 → 960", () => {
    const input = room({ cards: owned("metronome", "snowball"), roomsClearedBefore: 4 });
    expect(roomScore({ ...input, basePoints: 240 })).toBe(960);
  });

  it("stacks additive copies: two Metronomes on Hold: 240 → 1200", () => {
    expect(roomScore({ ...room({ cards: owned("metronome", "metronome") }), basePoints: 240 })).toBe(1200);
  });

  it("compounds multiplicative copies: two Kicks on a Sprint scoring 200 → 450", () => {
    // Shortfall present so Steady could not be what is multiplying.
    const sprint = room({ kind: "sprint", cards: owned("kick", "kick"), shortfallSec: 3 });
    expect(roomScore({ ...sprint, basePoints: 200 })).toBe(450);
  });

  it("gives Kick no effect off a Sprint", () => {
    expect(roomScore({ ...room({ cards: owned("kick"), shortfallSec: 3 }), basePoints: 200 })).toBe(200);
  });

  it("compounds Steady with Kick on a clean Sprint: 200 → 450", () => {
    const sprint = room({ kind: "sprint", cards: owned("steady", "kick") });
    expect(roomScore({ ...sprint, basePoints: 200 })).toBe(450);
  });

  it("gives Steady nothing once the room has any shortfall seconds", () => {
    expect(roomScore({ ...room({ cards: owned("steady"), shortfallSec: 1 }), basePoints: 200 })).toBe(200);
    expect(roomScore({ ...room({ cards: owned("steady") }), basePoints: 200 })).toBe(300);
  });

  it("adds Pyro's mult per match burned: 3 matches on 100 base → 250", () => {
    expect(roomScore({ ...room({ cards: owned("pyro"), matchesBurned: 3 }), basePoints: 100 })).toBe(250);
  });

  it("applies multiplicative cards to the summed additive mult", () => {
    // Kick is off-room, so only the additive term applies.
    expect(roomScore({ ...room({ cards: owned("metronome", "kick") }), basePoints: 100 })).toBe(300);
    // Metronome + Steady on a clean Hold: (1 + 2) × 1.5.
    expect(roomScore({ ...room({ cards: owned("metronome", "steady") }), basePoints: 100 })).toBe(450);
  });

  it("leaves a room alone for cards that do not score", () => {
    const inert = owned("secondWind", "tailwind", "deepBreath", "allIn");
    expect(roomScore({ ...room({ cards: inert, shortfallSec: 2 }), basePoints: 240 })).toBe(240);
  });

  it("doubles an All In room after every other mult", () => {
    expect(ALL_IN_SCORE_MULT).toBe(2);
    // Metronome + Steady on a clean Hold: (1 + 2) × 1.5 × 2.
    const allIn = room({ cards: owned("metronome", "steady"), allIn: true });
    expect(roomMult(allIn)).toBe(9);
    expect(roomScore({ ...allIn, basePoints: 100 })).toBe(900);
    expect(roomScore({ ...room({ allIn: true }), basePoints: 240 })).toBe(480);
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
    expect(roomMult(room())).toBe(1);
    expect(roomMult(room({ cards: owned("metronome") }))).toBe(1 + METRONOME_HOLD_MULT);
  });

  it("adds GLASS_LEGS_MULT per Glass Legs copy, on every room", () => {
    expect(GLASS_LEGS_MULT).toBe(1.5);
    expect(roomMult(room({ cards: owned("glassLegs") }))).toBe(2.5);
    expect(roomMult(room({ cards: owned("glassLegs", "glassLegs") }))).toBe(4);
    expect(roomMult(room({ cards: owned("metronome", "glassLegs") }))).toBe(4.5);
  });

  it("is the whole mult, multiplicative cards included", () => {
    expect(roomMult(room({ kind: "sprint", cards: owned("kick", "steady") }))).toBe(2.25);
  });
});

describe("ONE_SHOT_CARDS", () => {
  it("is Tailwind, Deep Breath and All In", () => {
    expect(ONE_SHOT_CARDS).toEqual(["tailwind", "deepBreath", "allIn"]);
    expect(CARD_POOL.filter(isOneShot)).toEqual(["tailwind", "deepBreath", "allIn"]);
  });
});
