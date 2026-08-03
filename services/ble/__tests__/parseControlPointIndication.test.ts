import {
  FTMS_RESULT,
  parseControlPointIndication,
} from '../parseControlPointIndication';

describe('parseControlPointIndication', () => {
  it('parses a success indication for requestControl', () => {
    expect(parseControlPointIndication([0x80, 0x00, 0x01])).toEqual({
      requestOpCode: 0x00,
      resultCode: FTMS_RESULT.success,
      success: true,
    });
  });

  it('parses a success indication for setSimulationParameters', () => {
    expect(parseControlPointIndication([0x80, 0x11, 0x01])).toEqual({
      requestOpCode: 0x11,
      resultCode: FTMS_RESULT.success,
      success: true,
    });
  });

  it('parses failure result codes as success: false', () => {
    expect(parseControlPointIndication([0x80, 0x11, 0x04])).toEqual({
      requestOpCode: 0x11,
      resultCode: FTMS_RESULT.operationFailed,
      success: false,
    });
    expect(parseControlPointIndication([0x80, 0x05, 0x05])?.success).toBe(
      false,
    );
  });

  it('returns null for malformed payloads', () => {
    expect(parseControlPointIndication([])).toBeNull();
    expect(parseControlPointIndication([0x80])).toBeNull();
    expect(parseControlPointIndication([0x80, 0x11])).toBeNull();
    expect(parseControlPointIndication([0x00, 0x00, 0x01])).toBeNull();
  });

  it('accepts base64 the way ble-plx delivers indications', () => {
    const b64 = Buffer.from([0x80, 0x11, 0x01]).toString('base64');
    expect(parseControlPointIndication(b64)?.success).toBe(true);
  });
});
