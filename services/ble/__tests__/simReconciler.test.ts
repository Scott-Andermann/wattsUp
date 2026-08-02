import {
  initSimReconciler,
  needsWrite,
  setDesired,
  beginWrite,
  onWriteSuccess,
  onWriteFailure,
  onDisconnect,
} from '../simReconciler';

const flat = { windSpeedMps: 0, gradePct: 0, crr: 0.004, cw: 0.4 };
const spike = { windSpeedMps: 0, gradePct: 14, crr: 0.004, cw: 0.4 };
const release = { windSpeedMps: 0, gradePct: 1, crr: 0.004, cw: 0.4 };

describe('simReconciler', () => {
  it('needs a write when desired differs from applied', () => {
    const r = setDesired(initSimReconciler(), spike);
    expect(r.needsWrite).toBe(true);
    expect(r.state.desired).toEqual(spike);
  });

  it('dedupes when desired equals applied', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    s = beginWrite(s, spike);
    s = onWriteSuccess(s).state;
    const r = setDesired(s, spike);
    expect(r.needsWrite).toBe(false);
  });

  it('coalesces raise then release before apply into one release write', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    s = beginWrite(s, spike);
    // Desired flips to release while spike is in flight.
    s = setDesired(s, release).state;
    // Spike indication succeeds — applied becomes spike, but release still needed.
    const after = onWriteSuccess(s);
    expect(after.state.applied).toEqual(spike);
    expect(after.needsWrite).toBe(true);
    expect(after.state.desired).toEqual(release);
  });

  it('skips the raise entirely when it never applied (fail then release desired)', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    s = beginWrite(s, spike);
    s = setDesired(s, release).state;
    const after = onWriteFailure(s);
    expect(after.state.applied).toBeNull();
    expect(after.needsWrite).toBe(true);
    expect(after.state.desired).toEqual(release);
  });

  it('reasserts after fail when desired is unchanged', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    s = beginWrite(s, spike);
    const after = onWriteFailure(s);
    expect(after.needsWrite).toBe(true);
    expect(after.state.applied).toBeNull();
  });

  it('reasserts after timeout path (same as failure)', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    s = beginWrite(s, spike);
    expect(onWriteFailure(s).needsWrite).toBe(true);
  });

  it('disconnect clears applied and in-flight but keeps desired', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    s = beginWrite(s, spike);
    s = onWriteSuccess(s).state;
    s = onDisconnect(s);
    expect(s.applied).toBeNull();
    expect(s.inFlight).toBeNull();
    expect(s.desired).toEqual(spike);
    expect(setDesired(s, spike).needsWrite).toBe(true);
  });

  it('reports the same need from state alone as the transitions do', () => {
    expect(needsWrite(initSimReconciler())).toBe(false);

    let s = setDesired(initSimReconciler(), spike).state;
    expect(needsWrite(s)).toBe(true);

    // Nothing to start while a write is open.
    s = beginWrite(s, spike);
    expect(needsWrite(s)).toBe(false);

    s = onWriteSuccess(s).state;
    expect(needsWrite(s)).toBe(false);

    // A drop leaves the desired snapshot needing a write again.
    expect(needsWrite(onDisconnect(s))).toBe(true);
  });

  it('clearing desired does not need a sim write', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    const r = setDesired(s, null);
    expect(r.state.desired).toBeNull();
    expect(r.needsWrite).toBe(false);
  });
});
