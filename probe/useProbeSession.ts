/** React glue for `ProbeSession`. Dev-only; see `probe/README.md`. */

import { Directory, File, Paths } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState } from 'react';

import { ProbeSession, type ProbeSessionState } from './ProbeSession';
import { formatProbeReport, toTraceJsonl } from './trace';

const TRACE_DIR = 'ftms-probe';

export interface TraceFile {
  name: string;
  uri: string;
}

/**
 * Every trace saved on this device, newest first. Traces are named from an ISO
 * timestamp, so lexical order is chronological order.
 *
 * Exists because #18 asks that the raw payloads stay re-interpretable and, up
 * to now, nothing could read them back off the phone. The 2026-08-02 KICKR run
 * is one of these files: its speed samples carry 0.01 km/h, which the printed
 * summary rounded away.
 */
export function listTraces(): TraceFile[] {
  const directory = new Directory(Paths.document, TRACE_DIR);
  if (!directory.exists) return [];

  return directory
    .list()
    .filter((entry): entry is File => entry instanceof File)
    .filter((file) => file.name.endsWith('.jsonl'))
    .map((file) => ({ name: file.name, uri: file.uri }))
    .sort((a, b) => b.name.localeCompare(a.name));
}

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
   * issue #6.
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
    abort: useCallback(() => session.abort(), [session]),
  };
}
