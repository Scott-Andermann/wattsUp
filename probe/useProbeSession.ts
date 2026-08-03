/** React glue for `ProbeSession`. Dev-only; see `probe/README.md`. */

import { Directory, File, Paths } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState } from 'react';

import { ProbeSession, type ProbeSessionState } from './ProbeSession';
import { formatProbeReport, toTraceJsonl } from './trace';
import type { PerceptibilityRating } from './types';

const TRACE_DIR = 'ftms-probe';

export function useProbeSession() {
  const sessionRef = useRef<ProbeSession | null>(null);
  if (sessionRef.current === null) sessionRef.current = new ProbeSession();
  const session = sessionRef.current;

  const [state, setState] = useState<ProbeSessionState>(session.getState());
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => session.subscribe(setState), [session]);

  // The session records real timestamps on every event; this ticker only
  // exists so the rider can see the clock move.
  useEffect(() => {
    if (state.status !== 'running') return;
    const id = setInterval(() => setElapsedMs((ms) => ms + 250), 250);
    return () => clearInterval(id);
  }, [state.status]);

  useEffect(() => {
    if (state.status === 'connecting') setElapsedMs(0);
  }, [state.status]);

  const start = useCallback(
    (deviceId: string, riderMassKg: number) =>
      session.start(deviceId, riderMassKg),
    [session],
  );

  /**
   * Persist the trace and hand back the summary. The raw JSONL stays in the
   * app's document directory; the summary is the part meant to be pasted onto
   * issue #24.
   */
  const save = useCallback((): { path: string; summary: string } => {
    const directory = new Directory(Paths.document, TRACE_DIR);
    if (!directory.exists) directory.create({ intermediates: true });

    const name = `probe-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`;
    const file = new File(directory, name);
    file.create({ overwrite: true });
    file.write(toTraceJsonl(session.getEvents()));

    return { path: file.uri, summary: formatProbeReport(session.getReport()) };
  }, [session]);

  return {
    state,
    elapsedMs,
    start,
    save,
    felt: useCallback(() => session.felt(), [session]),
    rate: useCallback(
      (value: PerceptibilityRating) => session.rate(value),
      [session],
    ),
    abort: useCallback(() => session.abort(), [session]),
  };
}
