import type { SimulationParameters } from './ftmsControl';
import { simulationParametersEqual } from './ftmsControl';

export interface SimReconcilerState {
  desired: SimulationParameters | null;
  applied: SimulationParameters | null;
  inFlight: SimulationParameters | null;
}

export function initSimReconciler(): SimReconcilerState {
  return { desired: null, applied: null, inFlight: null };
}

/**
 * Whether the state alone calls for a write, so a caller driving the writes
 * can ask instead of tracking a copy of the answer.
 */
export function needsWrite(state: SimReconcilerState): boolean {
  if (state.desired == null) return false;
  if (state.inFlight != null) return false;
  if (state.applied == null) return true;
  return !simulationParametersEqual(state.desired, state.applied);
}

export function setDesired(
  state: SimReconcilerState,
  params: SimulationParameters | null,
): { state: SimReconcilerState; needsWrite: boolean } {
  const next = { ...state, desired: params };
  return { state: next, needsWrite: needsWrite(next) };
}

export function beginWrite(
  state: SimReconcilerState,
  params: SimulationParameters,
): SimReconcilerState {
  return { ...state, inFlight: params };
}

export function onWriteSuccess(
  state: SimReconcilerState,
): { state: SimReconcilerState; needsWrite: boolean } {
  const next: SimReconcilerState = {
    ...state,
    applied: state.inFlight,
    inFlight: null,
  };
  return { state: next, needsWrite: needsWrite(next) };
}

export function onWriteFailure(
  state: SimReconcilerState,
): { state: SimReconcilerState; needsWrite: boolean } {
  const next: SimReconcilerState = { ...state, inFlight: null };
  return { state: next, needsWrite: needsWrite(next) };
}

export function onDisconnect(state: SimReconcilerState): SimReconcilerState {
  return { ...state, applied: null, inFlight: null };
}
