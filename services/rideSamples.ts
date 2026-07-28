import firestore from '@react-native-firebase/firestore';

import type { RideRecording, RideSample } from '@/game/rideRecorder';
import { userDoc } from '@/services/userDoc';

/**
 * One hour of 1Hz riding per chunk document.
 *
 * Six columns of 3600 numbers is roughly 194KB, comfortably inside Firestore's
 * 1MB document ceiling. Without chunking a long ride would breach that ceiling
 * and fail the write after the ride was already over.
 */
export const SAMPLES_PER_CHUNK = 3600;

/** Bumped when the stored shape changes, so a reader can tell rather than guess. */
export const RIDE_SAMPLES_SCHEMA_VERSION = 1;

export interface RideSamplesMeta {
  rideId: string;
  schemaVersion: number;
  startedAtMs: number;
  sampleCount: number;
  chunkCount: number;
  distanceM: number;
}

/**
 * Samples stored column-per-channel rather than row-per-sample: Firestore
 * stores a field name with every map entry, so rows would repeat six key names
 * 3600 times an hour. Columns store each name once per chunk.
 *
 * A null inside a present column is a mid-ride dropout. An absent column means
 * the sensor never reported at all — `hr` until a heart-rate client exists.
 */
interface RideSamplesChunk {
  index: number;
  tMs: number[];
  watts: number[];
  distanceM: number[];
  cadence?: (number | null)[];
  speedKph?: (number | null)[];
  hr?: (number | null)[];
}

type NullableChannel = 'cadence' | 'speedKph' | 'hr';

/** Undefined when no sample in the slice carried the channel. */
const column = (
  samples: RideSample[],
  channel: NullableChannel,
): (number | null)[] | undefined => {
  const values = samples.map((sample) => sample[channel]);
  return values.some((value) => value !== null) ? values : undefined;
};

const packChunk = (samples: RideSample[], index: number): RideSamplesChunk => {
  const chunk: RideSamplesChunk = {
    index,
    tMs: samples.map((sample) => sample.tMs),
    watts: samples.map((sample) => sample.watts),
    distanceM: samples.map((sample) => sample.distanceM),
  };

  // Assigned only when present: Firestore rejects an explicit undefined.
  const cadence = column(samples, 'cadence');
  if (cadence) chunk.cadence = cadence;
  const speedKph = column(samples, 'speedKph');
  if (speedKph) chunk.speedKph = speedKph;
  const hr = column(samples, 'hr');
  if (hr) chunk.hr = hr;

  return chunk;
};

const unpackChunk = (chunk: RideSamplesChunk): RideSample[] =>
  chunk.tMs.map((tMs, i) => ({
    tMs,
    watts: chunk.watts[i],
    cadence: chunk.cadence?.[i] ?? null,
    speedKph: chunk.speedKph?.[i] ?? null,
    hr: chunk.hr?.[i] ?? null,
    distanceM: chunk.distanceM[i],
  }));

/**
 * Write a finished recording. One batch, so a reader never sees a meta document
 * whose chunks have not landed. Doc ids are fixed and the writes are sets, so
 * retrying a failed commit rewrites rather than duplicates.
 */
export const saveRideSamples = async (
  rideId: string,
  recording: RideRecording,
): Promise<void> => {
  if (recording.samples.length === 0) return;

  const rideDoc = userDoc().collection('rideSamples').doc(rideId);
  const batch = firestore().batch();
  const chunkCount = Math.ceil(recording.samples.length / SAMPLES_PER_CHUNK);

  const meta: RideSamplesMeta = {
    rideId,
    schemaVersion: RIDE_SAMPLES_SCHEMA_VERSION,
    startedAtMs: recording.startedAtMs,
    sampleCount: recording.samples.length,
    chunkCount,
    distanceM: recording.distanceM,
  };
  batch.set(rideDoc, meta);

  for (let index = 0; index < chunkCount; index++) {
    const slice = recording.samples.slice(
      index * SAMPLES_PER_CHUNK,
      (index + 1) * SAMPLES_PER_CHUNK,
    );
    batch.set(rideDoc.collection('chunks').doc(String(index)), packChunk(slice, index));
  }

  await batch.commit();
};

/** Null for any ride recorded before this collection existed. No migration. */
export const loadRideSamples = async (
  rideId: string,
): Promise<RideRecording | null> => {
  const rideDoc = userDoc().collection('rideSamples').doc(rideId);
  const metaSnapshot = await rideDoc.get();
  if (!metaSnapshot.exists()) return null;

  const meta = metaSnapshot.data() as RideSamplesMeta;
  const chunks = await rideDoc.collection('chunks').orderBy('index').get();

  // Bounded to meta.chunkCount: a save never deletes chunks beyond its own
  // range, so a rideId re-saved with a shorter recording can leave stale
  // higher-index chunks behind. Reading only what this meta doc claims to
  // own keeps that stale-chunk leftover from ever being appended on load.
  const samples: RideSample[] = [];
  for (const doc of chunks.docs) {
    const chunk = doc.data() as RideSamplesChunk;
    if (chunk.index >= meta.chunkCount) continue;
    samples.push(...unpackChunk(chunk));
  }

  return { startedAtMs: meta.startedAtMs, samples, distanceM: meta.distanceM };
};
