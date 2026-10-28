import { advanceVirtualSpeed } from "@/game/coursePhysics";
import { advanceShortfall, hasLatched } from "@/game/crackDetector";
import { defaultBudgetConfig, initBudget, toMatches, updateBudget } from "@/game/effortBudget";
import {
  COOLDOWN_GRADE_PCT,
  DRAFT_GRADE_PCT,
  DRAFT_SKIP_LEAD_SEC,
  DRAFT_WINDOW_SEC,
  isEndless,
  MAIN_ROOM_COUNT,
  roomIntensity,
  roomKindAt,
  WARMUP_GRADE_PCT,
  WARMUP_SEC,
} from "@/game/runFormat";
import {
  crackConfigFor,
  DEEP_BREATH_SEC,
  isOneShot,
  offerCards,
  type RoomCardsInput,
  roomMult,
  roomScore,
} from "@/game/runCards";
import {
  accruePoints,
  climbGradePct,
  climbParSpeedMps,
  crackFloorWatts,
  roomCommand,
  type RoomContext,
  roomDurationSec,
  SPRINT_PEAK_WINDOW_SEC,
  sprintPoints,
} from "@/game/runRooms";
import type {
  RunAction,
  RunCardId,
  RunPhase,
  RunState,
  TrainerCommand,
} from "@/utilities/types";

type RoomPhase = Extract<RunPhase, { kind: "room" }>;

/**
 * A run: warmup, then MAIN_ROOM_COUNT seeded rooms to the finish with a draft
 * window between each, then endless rooms until the first unforgiven latch or
 * End, then a cooldown that lasts until the rider taps Done. Pure and seeded,
 * so a seed and a tick stream replay the same run.
 */
export function initRunState(input: {
  seed: number;
  ftp: number;
  massKg: number;
  /**
   * Dev harness only. Each is taken as a drafted card is: duplicates are kept,
   * a one-shot goes pending for the first room or window, and any Second Wind
   * beyond the first is dropped.
   */
  startingCards?: RunCardId[];
}): RunState {
  const fresh: RunState = {
    seed: input.seed,
    ftp: input.ftp,
    massKg: input.massKg,
    status: "running",
    paused: false,
    phase: { kind: "warmup", elapsedSec: 0 },
    elapsedSec: 0,
    pausedSec: 0,
    cards: [],
    pending: { tailwind: false, allIn: false, deepBreath: false },
    rooms: [],
    score: 0,
    scoreAtFinish: null,
    endCause: null,
    effort: initBudget(),
  };
  return (input.startingCards ?? []).reduce(
    (state, id) => (id === "secondWind" && unusedSecondWindAt(state) !== -1 ? state : takeCard(state, id)),
    fresh,
  );
}

export function runReducer(state: RunState, action: RunAction): RunState {
  switch (action.type) {
    case "pause":
      return { ...state, paused: true };
    case "resume":
      return { ...state, paused: false };
    case "pick":
      return pick(state, action.card);
    case "ready":
      return ready(state);
    case "end":
      return end(state);
    case "done":
      return state.phase.kind === "cooldown" ? { ...state, status: "ended" } : state;
    case "tick":
      if (state.status === "ended") return state;
      if (state.paused) return { ...state, pausedSec: state.pausedSec + action.dtSec };
      return tick(state, action.watts, action.dtSec);
  }
}

/**
 * What the trainer should hold right now. In the last DRAFT_SKIP_LEAD_SEC of a
 * draft window it is already the next room's opening command, so the control
 * write leads the room rather than trailing it. The lead counts the window's
 * choice as taken, so a Tailwind or All In shows in it before the room opens.
 */
export function trainerCommand(state: RunState): TrainerCommand {
  const { phase } = state;
  switch (phase.kind) {
    case "warmup":
      return { mode: "sim", gradePct: WARMUP_GRADE_PCT };
    case "room":
      return roomCommand(phase.roomKind, phase.elapsedSec, roomContext(state));
    case "draft": {
      if (phase.remainingSec > DRAFT_SKIP_LEAD_SEC) return { mode: "sim", gradePct: DRAFT_GRADE_PCT };
      const drafted = phase.locked ? state : takeCard(state, phase.picked ?? phase.offer[0]);
      return roomCommand(
        roomKindAt(state.seed, phase.nextIndex),
        0,
        nextRoomContext(drafted, phase.nextIndex),
      );
    }
    case "cooldown":
      return { mode: "sim", gradePct: COOLDOWN_GRADE_PCT };
  }
}

/**
 * The score at finish while the draft window after room MAIN_ROOM_COUNT is
 * open, for the finish banner over it; null anywhere else.
 */
export function finishBannerScore(state: RunState): number | null {
  const { phase } = state;
  return phase.kind === "draft" && phase.nextIndex === MAIN_ROOM_COUNT + 1
    ? state.scoreAtFinish
    : null;
}

/** Seconds left in the current phase; null in the cooldown, which runs until Done. */
export function phaseRemainingSec(state: RunState): number | null {
  const { phase } = state;
  switch (phase.kind) {
    case "warmup":
      return WARMUP_SEC - phase.elapsedSec;
    case "room":
      return roomDurationSec(phase.roomKind) - phase.elapsedSec;
    case "draft":
      return phase.remainingSec;
    case "cooldown":
      return null;
  }
}

/**
 * The current room's targets: its intensity and one-shots in a room; outside
 * one, the main run's intensity and no one-shots.
 */
export function roomContext(state: RunState): RoomContext {
  const { phase } = state;
  const inRoom = phase.kind === "room";
  return {
    ftp: state.ftp,
    massKg: state.massKg,
    intensity: inRoom ? roomIntensity(phase.index) : 1,
    tailwind: inRoom && phase.tailwind,
    allIn: inRoom && phase.allIn,
  };
}

/** Room `index`'s targets, before it opens: its intensity and the pending one-shots it will take. */
function nextRoomContext(state: RunState, index: number): RoomContext {
  const { tailwind, allIn } = state.pending;
  return { ftp: state.ftp, massKg: state.massKg, intensity: roomIntensity(index), tailwind, allIn };
}

/** What the drafted cards score `room` against, as the run stands. */
function cardsInput(state: RunState, room: RoomPhase): RoomCardsInput {
  return {
    kind: room.roomKind,
    cards: state.cards,
    shortfallSec: room.shortfallTotalSec,
    roomsClearedBefore: state.rooms.filter((r) => r.cleared).length,
    matchesBurned: toMatches(state.effort.peakBurnedJ, defaultBudgetConfig(state.ftp)),
    allIn: room.allIn,
  };
}

/** The mult the current room would bank at if it closed now; null outside a room. */
export function liveRoomMult(state: RunState): number | null {
  return state.phase.kind === "room" ? roomMult(cardsInput(state, state.phase)) : null;
}

/** `state` with `dtSec` at `watts` folded into its burn. */
function burn(state: RunState, watts: number, dtSec: number): RunState {
  return { ...state, effort: updateBudget(state.effort, watts, dtSec, defaultBudgetConfig(state.ftp)) };
}

/**
 * Enters room `index`, of the kind the seed draws for it. It takes the pending
 * Tailwind and All In, which last this room only. A Climb fixes its par speed
 * here, once, and opens at it, as if the rider rolled into it at a steady effort.
 */
function enterRoom(state: RunState, index: number): RunState {
  const roomKind = roomKindAt(state.seed, index);
  const ctx = nextRoomContext(state, index);
  const parSpeedMps = roomKind === "climb" ? climbParSpeedMps(ctx) : 0;
  return {
    ...state,
    pending: { ...state.pending, tailwind: false, allIn: false },
    phase: {
      kind: "room",
      index,
      roomKind,
      elapsedSec: 0,
      basePoints: 0,
      speedMps: parSpeedMps,
      parSpeedMps,
      shortfallSec: 0,
      shortfallTotalSec: 0,
      recent: [],
      tailwind: ctx.tailwind,
      allIn: ctx.allIn,
    },
  };
}

/** A Sprint's last SPRINT_PEAK_WINDOW_SEC of samples, the new one included. */
function nextRecent(room: RoomPhase, watts: number, dtSec: number): RoomPhase["recent"] {
  const recent = [...room.recent, { watts, dtSec }];
  let total = recent.reduce((sum, s) => sum + s.dtSec, 0);
  while (total - recent[0].dtSec >= SPRINT_PEAK_WINDOW_SEC) total -= recent.shift()!.dtSec;
  return recent;
}

/** Virtual speed after `dtSec`; it moves only on a Climb. */
function nextSpeedMps(state: RunState, room: RoomPhase, watts: number, dtSec: number): number {
  if (room.roomKind !== "climb") return room.speedMps;
  return advanceVirtualSpeed({
    watts,
    gradePct: climbGradePct(roomContext(state)),
    massKg: state.massKg,
    speedMps: room.speedMps,
    dt: dtSec,
  });
}

/**
 * Enters the window before room `nextIndex`; the first one, before room 2, is
 * draft 0. A pending Deep Breath lengthens it and is spent.
 */
function enterDraft(state: RunState, nextIndex: number): RunState {
  return {
    ...state,
    pending: { ...state.pending, deepBreath: false },
    phase: {
      kind: "draft",
      nextIndex,
      offer: offerCards(state.seed, nextIndex - 2, unusedSecondWindAt(state) !== -1),
      picked: null,
      locked: false,
      remainingSec: DRAFT_WINDOW_SEC + (state.pending.deepBreath ? DEEP_BREATH_SEC : 0),
    },
  };
}

/** Where the held, unused Second Wind sits in `cards`, or -1. There is at most one. */
function unusedSecondWindAt(state: RunState): number {
  return state.cards.findIndex((card) => card.id === "secondWind" && !card.consumed);
}

/** Spends the held Second Wind; it stays in `cards`, marked consumed. */
function consumeSecondWind(state: RunState, at: number): RunState {
  return {
    ...state,
    cards: state.cards.map((card, i) => (i === at ? { ...card, consumed: true } : card)),
  };
}

/** A drafted card: a one-shot goes pending, any other joins the held cards. */
function takeCard(state: RunState, id: RunCardId): RunState {
  if (isOneShot(id)) return { ...state, pending: { ...state.pending, [id]: true } };
  return { ...state, cards: [...state.cards, { id, consumed: false }] };
}

/** A pending choice can change until Ready or expiry; only offered cards are accepted. */
function pick(state: RunState, card: RunCardId): RunState {
  const { phase } = state;
  if (phase.kind !== "draft" || phase.locked || !phase.offer.includes(card)) {
    return state;
  }
  return { ...state, phase: { ...phase, picked: card } };
}

/** Commits the choice and cuts the window to at most its trainer transition lead. */
function ready(state: RunState): RunState {
  const { phase } = state;
  if (phase.kind !== "draft" || phase.picked === null || phase.locked) {
    return state;
  }
  return {
    ...takeCard(state, phase.picked),
    phase: { ...phase, locked: true, remainingSec: Math.min(phase.remainingSec, DRAFT_SKIP_LEAD_SEC) },
  };
}

/** Appends the room's result and adds its score to the run's. */
function bankRoom(state: RunState, room: RoomPhase, cleared: boolean): RunState {
  const score = roomScore({ ...cardsInput(state, room), basePoints: room.basePoints });
  return {
    ...state,
    rooms: [
      ...state.rooms,
      {
        index: room.index,
        kind: room.roomKind,
        intensity: roomIntensity(room.index),
        basePoints: room.basePoints,
        score,
        cleared,
        shortfallSec: room.shortfallTotalSec,
      },
    ],
    score: state.score + score,
  };
}

/**
 * The rider stops the run: a room in progress banks what it has earned,
 * uncleared, and the run goes to cooldown. Before the finish, it stays short
 * of it.
 */
function end(state: RunState): RunState {
  if (state.phase.kind === "cooldown") return state;
  const banked = state.phase.kind === "room" ? bankRoom(state, state.phase, false) : state;
  return { ...banked, phase: { kind: "cooldown" }, endCause: "rider-ended" };
}

/**
 * After a room closes, the draft window before the next; closing room
 * MAIN_ROOM_COUNT is the finish, which banks the score at finish and rides on
 * into endless. An unforgiven latch in endless ends the run instead.
 */
function afterRoom(state: RunState, closedIndex: number, latched: boolean): RunState {
  if (latched && isEndless(closedIndex)) {
    return { ...state, phase: { kind: "cooldown" }, endCause: "endless-crack" };
  }
  const finished = closedIndex === MAIN_ROOM_COUNT ? { ...state, scoreAtFinish: state.score } : state;
  return enterDraft(finished, closedIndex + 1);
}

/**
 * Advances by `dtSec`, splitting a tick that crosses a phase boundary so the
 * boundary lands exactly rather than on a whole tick. The remainder carries
 * into the next phase with the same watts.
 */
function tick(state: RunState, watts: number, dtSec: number): RunState {
  if (dtSec <= 0) return state;
  const { phase } = state;

  switch (phase.kind) {
    case "warmup": {
      const remaining = WARMUP_SEC - phase.elapsedSec;
      const step = Math.min(dtSec, remaining);
      const advanced = { ...state, elapsedSec: state.elapsedSec + step };
      if (step < remaining) {
        return { ...advanced, phase: { ...phase, elapsedSec: phase.elapsedSec + step } };
      }
      return tick(enterRoom(advanced, 1), watts, dtSec - step);
    }

    case "room": {
      const ctx = roomContext(state);
      const remaining = roomDurationSec(phase.roomKind) - phase.elapsedSec;
      const step = Math.min(dtSec, remaining);
      const floor = crackFloorWatts(phase.roomKind, phase.elapsedSec, ctx);
      const crack = crackConfigFor(state.cards);
      const shortfallSec =
        floor === null ? 0 : advanceShortfall(phase.shortfallSec, watts, floor, step, crack);
      const speedMps = nextSpeedMps(state, phase, watts, step);
      const sprinting = phase.roomKind === "sprint";
      const recent = sprinting ? nextRecent(phase, watts, step) : phase.recent;
      const room = {
        ...phase,
        elapsedSec: phase.elapsedSec + step,
        // A Sprint keeps the best window it has seen; the rest accrue per sample.
        basePoints: sprinting
          ? Math.max(phase.basePoints, sprintPoints(recent, state.ftp))
          : phase.basePoints +
            accruePoints(
              phase.roomKind,
              phase.elapsedSec,
              watts,
              step,
              { speedMps, parSpeedMps: phase.parSpeedMps },
              ctx,
            ),
        speedMps,
        shortfallSec,
        shortfallTotalSec: phase.shortfallTotalSec + (shortfallSec > 0 ? step : 0),
        recent,
      };
      let advanced = burn({ ...state, elapsedSec: state.elapsedSec + step }, watts, step);
      // A latch takes the whole tick that crossed it; only a room's own end splits a tick.
      let latched = hasLatched(shortfallSec, crack);
      const secondWind = unusedSecondWindAt(state);
      if (latched && secondWind !== -1) {
        // Forgiven: the shortfall timer restarts and the room plays on.
        advanced = consumeSecondWind(advanced, secondWind);
        room.shortfallSec = 0;
        latched = false;
      }
      if (step < remaining && !latched) return { ...advanced, phase: room };
      const closed = bankRoom(advanced, room, !latched);
      return tick(afterRoom(closed, phase.index, latched), watts, dtSec - step);
    }

    case "draft": {
      const step = Math.min(dtSec, phase.remainingSec);
      const advanced = burn({ ...state, elapsedSec: state.elapsedSec + step }, watts, step);
      if (step < phase.remainingSec) {
        return { ...advanced, phase: { ...phase, remainingSec: phase.remainingSec - step } };
      }
      // Ready already committed; otherwise commit the latest choice, defaulting to the first offer.
      const drafted = phase.locked ? advanced : takeCard(advanced, phase.picked ?? phase.offer[0]);
      return tick(enterRoom(drafted, phase.nextIndex), watts, dtSec - step);
    }

    case "cooldown":
      return burn({ ...state, elapsedSec: state.elapsedSec + dtSec }, watts, dtSec);
  }
}

