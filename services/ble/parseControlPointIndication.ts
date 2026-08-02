/**
 * FTMS Fitness Machine Control Point indication parser (§4.16.2.22 / §4.16.4).
 * Format: [Response Code 0x80, Request Op Code, Result Code, …optional params]
 */

export const FTMS_RESPONSE_OPCODE = 0x80;

export const FTMS_RESULT = {
  success: 0x01,
  opCodeNotSupported: 0x02,
  invalidParameter: 0x03,
  operationFailed: 0x04,
  controlNotPermitted: 0x05,
} as const;

export interface ControlPointIndication {
  requestOpCode: number;
  resultCode: number;
  success: boolean;
}

export function parseControlPointIndication(
  data: Uint8Array | number[] | string,
): ControlPointIndication | null {
  const bytes =
    typeof data === 'string' ? base64ToBytes(data) : Uint8Array.from(data);
  if (bytes.length < 3) return null;
  if (bytes[0] !== FTMS_RESPONSE_OPCODE) return null;
  const requestOpCode = bytes[1]!;
  const resultCode = bytes[2]!;
  return {
    requestOpCode,
    resultCode,
    success: resultCode === FTMS_RESULT.success,
  };
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return Uint8Array.from(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
