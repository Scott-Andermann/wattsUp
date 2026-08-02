export type ProcedurePhase = 'idle' | 'awaitingIndication';

export interface ProcedureState {
  phase: ProcedurePhase;
}

export type ProcedureEvent =
  | { type: 'startWrite' }
  | { type: 'indication'; success: boolean }
  | { type: 'timeout' }
  | { type: 'disconnect' };

export function initProcedure(): ProcedureState {
  return { phase: 'idle' };
}

export function reduceProcedure(
  state: ProcedureState,
  event: ProcedureEvent,
): { state: ProcedureState; accepted: boolean } {
  switch (event.type) {
    case 'startWrite':
      if (state.phase !== 'idle') {
        return { state, accepted: false };
      }
      return { state: { phase: 'awaitingIndication' }, accepted: true };
    case 'indication':
    case 'timeout':
      if (state.phase !== 'awaitingIndication') {
        return { state, accepted: false };
      }
      return { state: { phase: 'idle' }, accepted: true };
    case 'disconnect':
      return { state: { phase: 'idle' }, accepted: true };
  }
}
