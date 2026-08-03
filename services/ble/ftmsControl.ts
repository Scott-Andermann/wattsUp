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
  setSimulationParameters: 0x11,
} as const;

function int16LE(value: number): [number, number] {
  const clamped = Math.max(-32768, Math.min(32767, Math.round(value)));
  const u = clamped < 0 ? clamped + 0x10000 : clamped;
  return [u & 0xff, (u >> 8) & 0xff];
}

function uint8(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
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

/**
 * The four fields opcode 0x11 carries. There is deliberately no mass field —
 * FTMS has none, which is why rider weight never reaches the trainer and
 * course position is computed in-app instead (see `game/coursePhysics.ts`).
 */
export interface SimulationParameters {
  windSpeedMps: number;
  /** Percentage: 6.5 means 6.5%. Descents are negative. */
  gradePct: number;
  /** Coefficient of rolling resistance, e.g. 0.004. */
  crr: number;
  /** Wind resistance coefficient in kg/m, e.g. 0.4. */
  cw: number;
}

export function simulationParametersEqual(
  a: SimulationParameters,
  b: SimulationParameters,
): boolean {
  return (
    a.windSpeedMps === b.windSpeedMps &&
    a.gradePct === b.gradePct &&
    a.crr === b.crr &&
    a.cw === b.cw
  );
}

/**
 * Opcode 0x11 — set indoor bike simulation parameters.
 * @see Bluetooth SIG Fitness Machine Service 1.0 §4.16.2.18
 */
export function setSimulationParameters(
  params: SimulationParameters,
): number[] {
  const [windLo, windHi] = int16LE(params.windSpeedMps * 1000);
  const [gradeLo, gradeHi] = int16LE(params.gradePct * 100);

  return [
    FTMS_OP.setSimulationParameters,
    windLo,
    windHi,
    gradeLo,
    gradeHi,
    uint8(params.crr * 10000),
    uint8(params.cw * 100),
  ];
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
