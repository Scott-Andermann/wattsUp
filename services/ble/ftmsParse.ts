/**
 * FTMS Indoor Bike Data (0x2AD2) parser.
 * @see Bluetooth SIG Fitness Machine Service 1.0
 */

export interface IndoorBikeSample {
  watts?: number;
  cadenceRpm?: number;
  speedKph?: number;
}

const FLAG_MORE_DATA = 1 << 0;
const FLAG_AVERAGE_SPEED = 1 << 1;
const FLAG_INSTANT_CADENCE = 1 << 2;
const FLAG_AVERAGE_CADENCE = 1 << 3;
const FLAG_TOTAL_DISTANCE = 1 << 4;
const FLAG_RESISTANCE = 1 << 5;
const FLAG_INSTANT_POWER = 1 << 6;
const FLAG_AVERAGE_POWER = 1 << 7;
const FLAG_EXPENDED_ENERGY = 1 << 8;
const FLAG_HEART_RATE = 1 << 9;
const FLAG_MET = 1 << 10;
const FLAG_ELAPSED_TIME = 1 << 11;
const FLAG_REMAINING_TIME = 1 << 12;

function readUInt16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function readInt16LE(bytes: Uint8Array, offset: number): number {
  const v = readUInt16LE(bytes, offset);
  return v > 0x7fff ? v - 0x10000 : v;
}

/**
 * Decode a base64 or raw byte Indoor Bike Data notification.
 * Accepts Uint8Array or number[] for tests.
 */
export function parseIndoorBikeData(
  data: Uint8Array | number[] | string,
): IndoorBikeSample | null {
  const bytes =
    typeof data === 'string'
      ? base64ToBytes(data)
      : data instanceof Uint8Array
        ? data
        : Uint8Array.from(data);

  if (bytes.length < 2) {
    return null;
  }

  const flags = readUInt16LE(bytes, 0);
  let offset = 2;
  const sample: IndoorBikeSample = {};

  // When More Data is false, Instantaneous Speed is present.
  if ((flags & FLAG_MORE_DATA) === 0) {
    if (offset + 2 > bytes.length) return null;
    sample.speedKph = readUInt16LE(bytes, offset) / 100;
    offset += 2;
  }

  if (flags & FLAG_AVERAGE_SPEED) {
    if (offset + 2 > bytes.length) return null;
    offset += 2;
  }

  if (flags & FLAG_INSTANT_CADENCE) {
    if (offset + 2 > bytes.length) return null;
    // Unit: 1/2 rpm
    sample.cadenceRpm = readUInt16LE(bytes, offset) / 2;
    offset += 2;
  }

  if (flags & FLAG_AVERAGE_CADENCE) {
    if (offset + 2 > bytes.length) return null;
    offset += 2;
  }

  if (flags & FLAG_TOTAL_DISTANCE) {
    if (offset + 3 > bytes.length) return null;
    offset += 3;
  }

  if (flags & FLAG_RESISTANCE) {
    if (offset + 2 > bytes.length) return null;
    offset += 2;
  }

  if (flags & FLAG_INSTANT_POWER) {
    if (offset + 2 > bytes.length) return null;
    sample.watts = readInt16LE(bytes, offset);
    offset += 2;
  }

  if (flags & FLAG_AVERAGE_POWER) {
    if (offset + 2 > bytes.length) return null;
    offset += 2;
  }

  if (flags & FLAG_EXPENDED_ENERGY) {
    if (offset + 5 > bytes.length) return null;
    offset += 5;
  }

  if (flags & FLAG_HEART_RATE) {
    if (offset + 1 > bytes.length) return null;
    offset += 1;
  }

  if (flags & FLAG_MET) {
    if (offset + 1 > bytes.length) return null;
    offset += 1;
  }

  if (flags & FLAG_ELAPSED_TIME) {
    if (offset + 2 > bytes.length) return null;
    offset += 2;
  }

  if (flags & FLAG_REMAINING_TIME) {
    if (offset + 2 > bytes.length) return null;
    offset += 2;
  }

  if (sample.watts === undefined && sample.cadenceRpm === undefined) {
    return null;
  }

  return sample;
}

function base64ToBytes(b64: string): Uint8Array {
  // Prefer Buffer in Jest/Node; fall back for environments without it.
  if (typeof Buffer !== 'undefined') {
    return Uint8Array.from(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}
