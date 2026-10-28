import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import { mixSeed } from "@/game/runFormat";
import { mulberry32 } from "@/game/storySignature";
import type { CrackConfig, RunCardId, RunRoomKind, RunState } from "@/utilities/types";

/**
 * Cards: what a draft can offer, how drafted cards change a room's score, and
 * how they change the crack detector. Every copy applies: additive mults add,
 * multiplicative ones compound. One-shots never sit in `cards`; All In reaches
 * the mult through the room it was drafted for.
 */

/** Every card, in a fixed order the offer draw shuffles from. */
export const CARD_POOL: readonly RunCardId[] = [
  "metronome",
  "mountainGoat",
  "kick",
  "snowball",
  "pyro",
  "steady",
  "secondWind",
  "tailwind",
  "deepBreath",
  "allIn",
  "glassLegs",
];

/**
 * Cards that act once, on the next room or draft window, and are never held:
 * a pick sets the run's pending flag instead of joining `cards`.
 */
export const ONE_SHOT_CARDS: readonly RunCardId[] = ["tailwind", "deepBreath", "allIn"];

export function isOneShot(id: RunCardId): boolean {
  return ONE_SHOT_CARDS.includes(id);
}

/** Seconds Deep Breath adds to the next draft window. */
export const DEEP_BREATH_SEC = 30;

/** All In: the room's score × this, after every other mult. */
export const ALL_IN_SCORE_MULT = 2;

/** Cards in one draft window's offer. */
export const OFFER_SIZE = 3;

/** Additive mult Metronome adds to a Hold room, per copy. */
export const METRONOME_HOLD_MULT = 2;

/** Additive mult Mountain Goat adds to a Climb room, per copy. */
export const MOUNTAIN_GOAT_CLIMB_MULT = 2;

/** Additive mult Snowball adds per room cleared before the one scored, per copy. */
export const SNOWBALL_MULT_PER_ROOM = 0.25;

/** Additive mult Pyro adds per match of the run's peak burn, per copy. */
export const PYRO_MULT_PER_MATCH = 0.5;

/** Additive mult Glass Legs adds to every room, per copy: the pay for cracking sooner. */
export const GLASS_LEGS_MULT = 1.5;

/** Multiplicative mult Kick applies to a Sprint room, per copy. */
export const KICK_SPRINT_XMULT = 1.5;

/** Multiplicative mult Steady applies to a room with no shortfall seconds, per copy. */
export const STEADY_XMULT = 1.5;

/** Tile copy: the card's name and its effect in one line. */
export const CARD_TEXT: Record<RunCardId, { name: string; effect: string }> = {
  metronome: { name: "Metronome", effect: "+2 mult on Hold rooms" },
  mountainGoat: { name: "Mountain Goat", effect: "+2 mult on Climb rooms" },
  kick: { name: "Kick", effect: "×1.5 on Sprint rooms" },
  snowball: { name: "Snowball", effect: "+0.25 mult per room cleared" },
  pyro: { name: "Pyro", effect: "+0.5 mult per match burned" },
  steady: { name: "Steady", effect: "×1.5 on a room with no shortfall" },
  secondWind: { name: "Second Wind", effect: "Forgives one crack" },
  tailwind: { name: "Tailwind", effect: "Next room: grade −1 % or target −5 %" },
  deepBreath: { name: "Deep Breath", effect: "Next draft window +30 s" },
  allIn: { name: "All In", effect: "Next room: target +10 %, score ×2" },
  glassLegs: { name: "Glass Legs", effect: "Cracks come twice as fast; +1.5 mult" },
};

/**
 * The offer for draft window `draftIndex` (0-based): OFFER_SIZE distinct
 * cards, the same every time for a seed, index and filter. The only ownership
 * filter: Second Wind never stacks, so it is left out while an unused one is
 * held.
 */
export function offerCards(
  seed: number,
  draftIndex: number,
  holdsUnusedSecondWind: boolean,
): RunCardId[] {
  const rng = mulberry32(mixSeed(seed, "offer", draftIndex));
  const deck = CARD_POOL.filter((id) => !(holdsUnusedSecondWind && id === "secondWind"));
  // Partial Fisher–Yates: the first OFFER_SIZE slots are a uniform draw.
  for (let i = 0; i < OFFER_SIZE; i++) {
    const j = i + Math.floor(rng() * (deck.length - i));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck.slice(0, OFFER_SIZE);
}

/**
 * The crack detector a run's rooms use: the default, with its sustained time
 * halved once per Glass Legs copy owned. No floor — that is the gamble.
 */
export function crackConfigFor(cards: RunState["cards"]): CrackConfig {
  const glassLegs = cards.filter((card) => card.id === "glassLegs").length;
  return {
    ...DEFAULT_CRACK_CONFIG,
    sustainedSec: DEFAULT_CRACK_CONFIG.sustainedSec / 2 ** glassLegs,
  };
}

export interface RoomCardsInput {
  kind: RunRoomKind;
  cards: RunState["cards"];
  /** Seconds of the room spent short of its crack floor. */
  shortfallSec: number;
  /** Rooms of this run cleared before the one being scored. */
  roomsClearedBefore: number;
  /** Whole matches of the run's peak burn. */
  matchesBurned: number;
  /** The room took All In from the draft before it. */
  allIn: boolean;
}

/**
 * The mult drafted cards give a room: (1 + every copy's additive mult) times
 * every copy's multiplicative mult, the latter in drafted order, then
 * ALL_IN_SCORE_MULT for an All In room.
 */
export function roomMult(input: RoomCardsInput): number {
  const { kind, cards, shortfallSec } = input;
  let add = 0;
  for (const card of cards) {
    if (card.id === "metronome" && kind === "hold") add += METRONOME_HOLD_MULT;
    if (card.id === "mountainGoat" && kind === "climb") add += MOUNTAIN_GOAT_CLIMB_MULT;
    if (card.id === "snowball") add += SNOWBALL_MULT_PER_ROOM * input.roomsClearedBefore;
    if (card.id === "pyro") add += PYRO_MULT_PER_MATCH * input.matchesBurned;
    if (card.id === "glassLegs") add += GLASS_LEGS_MULT;
  }
  let mult = 1 + add;
  for (const card of cards) {
    if (card.id === "kick" && kind === "sprint") mult *= KICK_SPRINT_XMULT;
    if (card.id === "steady" && shortfallSec === 0) mult *= STEADY_XMULT;
  }
  return input.allIn ? mult * ALL_IN_SCORE_MULT : mult;
}

/** A closed room's score: its base points times the cards' mult, rounded. */
export function roomScore(input: RoomCardsInput & { basePoints: number }): number {
  return Math.round(input.basePoints * roomMult(input));
}
