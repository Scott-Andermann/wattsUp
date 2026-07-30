import { useRef } from 'react';

import { createRideRecorder, type RideRecorder } from '@/game/rideRecorder';
import { saveRideSamples } from '@/services/rideSamples';
import type { RideRecording } from '@/utilities/types';

/**
 * Lazy rather than useRef(createRideRecorder(Date.now())).current — that form
 * builds and discards a recorder on every render. Neither the recorder nor its
 * snapshot belongs in useState: nothing here should ever trigger a re-render,
 * and a snapshot taken once at commit time must not be re-taken by a later one.
 */
export function useRideRecorder(): RideRecorder {
  const recorderRef = useRef<RideRecorder | null>(null);
  if (recorderRef.current === null) {
    recorderRef.current = createRideRecorder(Date.now());
  }
  return recorderRef.current;
}

/**
 * Samples are supplementary and deliberately last: by the time this runs, the
 * outcome is already saved, so a failure here must not report the ride as
 * lost. Doc ids are fixed and the writes are sets, so retryCommit recovers it.
 *
 * Returns null on success, or the user-facing message on failure — callers
 * feed the result straight to setSampleError.
 */
export async function saveSamplesQuietly(
  rideId: string,
  recording: RideRecording,
): Promise<string | null> {
  try {
    await saveRideSamples(rideId, recording);
    return null;
  } catch (e) {
    console.error('Failed to save ride samples', e);
    return e instanceof Error ? e.message : 'Could not save this ride data';
  }
}
