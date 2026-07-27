import { parseIndoorBikeData } from '../ftmsParse';

describe('parseIndoorBikeData', () => {
  it('parses instantaneous power with speed present (More Data = 0)', () => {
    // flags 0x0040 (instant power), speed 0.00, power 250 W
    const bytes = [0x40, 0x00, 0x00, 0x00, 0xfa, 0x00];
    expect(parseIndoorBikeData(bytes)).toEqual({
      speedKph: 0,
      watts: 250,
    });
  });

  it('parses instantaneous cadence and power', () => {
    // flags 0x0044 (cadence + power), speed 0, cadence 90 rpm (180 half-rpm), power 250
    const bytes = [0x44, 0x00, 0x00, 0x00, 0xb4, 0x00, 0xfa, 0x00];
    expect(parseIndoorBikeData(bytes)).toEqual({
      speedKph: 0,
      cadenceRpm: 90,
      watts: 250,
    });
  });

  it('handles negative power as sint16', () => {
    // power -5 → 0xfffb
    const bytes = [0x40, 0x00, 0x00, 0x00, 0xfb, 0xff];
    expect(parseIndoorBikeData(bytes)?.watts).toBe(-5);
  });

  it('returns null for truncated payload', () => {
    expect(parseIndoorBikeData([0x40, 0x00])).toBeNull();
  });

  it('returns null when neither power nor cadence present', () => {
    // speed only (flags 0)
    const bytes = [0x00, 0x00, 0x10, 0x27];
    expect(parseIndoorBikeData(bytes)).toBeNull();
  });

  it('parses base64-encoded notifications', () => {
    const bytes = Buffer.from([0x40, 0x00, 0x00, 0x00, 0xfa, 0x00]);
    const b64 = bytes.toString('base64');
    expect(parseIndoorBikeData(b64)?.watts).toBe(250);
  });
});
