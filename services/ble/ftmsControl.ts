/**
 * FTMS Fitness Machine Control Point (0x2AD9) payload builders.
 * @see Bluetooth SIG Fitness Machine Service 1.0 §4.16
 */

export const FTMS_OP = {
  requestControl: 0x00,
  reset: 0x01,
  setTargetPower: 0x05,
  startOrResume: 0x07,
  stopOrPause: 0x08,
} as const;

function int16LE(value: number): [number, number] {
  const clamped = Math.max(-32768, Math.min(32767, Math.round(value)));
  const u = clamped < 0 ? clamped + 0x10000 : clamped;
  return [u & 0xff, (u >> 8) & 0xff];
}

/** Opcode 0x00 — gain exclusive control of the machine. */
export function requestControl(): number[] {
  return [FTMS_OP.requestControl];
}

/** Opcode 0x01 — reset; used when leaving ERG / releasing control. */
export function stopControl(): number[] {
  return [FTMS_OP.reset];
}

/** Opcode 0x05 — set target power in watts (sint16). */
export function setTargetPower(watts: number): number[] {
  const [lo, hi] = int16LE(watts);
  return [FTMS_OP.setTargetPower, lo, hi];
}

/** Encode a control payload as base64 for ble-plx writeCharacteristic. */
export function controlPayloadBase64(bytes: number[]): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}
