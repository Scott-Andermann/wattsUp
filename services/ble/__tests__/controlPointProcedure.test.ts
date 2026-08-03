import {
  initProcedure,
  reduceProcedure,
} from '../controlPointProcedure';

describe('controlPointProcedure', () => {
  it('starts idle', () => {
    expect(initProcedure()).toEqual({ phase: 'idle' });
  });

  it('accepts startWrite from idle and awaits indication', () => {
    const r = reduceProcedure(initProcedure(), { type: 'startWrite' });
    expect(r.accepted).toBe(true);
    expect(r.state.phase).toBe('awaitingIndication');
  });

  it('rejects overlapping startWrite while awaiting', () => {
    const inFlight = reduceProcedure(initProcedure(), {
      type: 'startWrite',
    }).state;
    const r = reduceProcedure(inFlight, { type: 'startWrite' });
    expect(r.accepted).toBe(false);
    expect(r.state.phase).toBe('awaitingIndication');
  });

  it('returns to idle on success indication', () => {
    const inFlight = reduceProcedure(initProcedure(), {
      type: 'startWrite',
    }).state;
    const r = reduceProcedure(inFlight, {
      type: 'indication',
      success: true,
    });
    expect(r.accepted).toBe(true);
    expect(r.state.phase).toBe('idle');
  });

  it('returns to idle on failure indication', () => {
    const inFlight = reduceProcedure(initProcedure(), {
      type: 'startWrite',
    }).state;
    const r = reduceProcedure(inFlight, {
      type: 'indication',
      success: false,
    });
    expect(r.state.phase).toBe('idle');
  });

  it('returns to idle on timeout', () => {
    const inFlight = reduceProcedure(initProcedure(), {
      type: 'startWrite',
    }).state;
    const r = reduceProcedure(inFlight, { type: 'timeout' });
    expect(r.accepted).toBe(true);
    expect(r.state.phase).toBe('idle');
  });

  it('allows the next startWrite after settle', () => {
    let s = initProcedure();
    s = reduceProcedure(s, { type: 'startWrite' }).state;
    s = reduceProcedure(s, { type: 'indication', success: true }).state;
    const r = reduceProcedure(s, { type: 'startWrite' });
    expect(r.accepted).toBe(true);
    expect(r.state.phase).toBe('awaitingIndication');
  });

  it('disconnect clears in-flight back to idle', () => {
    const inFlight = reduceProcedure(initProcedure(), {
      type: 'startWrite',
    }).state;
    const r = reduceProcedure(inFlight, { type: 'disconnect' });
    expect(r.state.phase).toBe('idle');
  });

  it('ignores indication and timeout while idle', () => {
    expect(
      reduceProcedure(initProcedure(), { type: 'indication', success: true })
        .accepted,
    ).toBe(false);
    expect(
      reduceProcedure(initProcedure(), { type: 'timeout' }).accepted,
    ).toBe(false);
  });
});
