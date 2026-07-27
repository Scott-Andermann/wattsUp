import {
  controlPayloadBase64,
  requestControl,
  setTargetPower,
  stopControl,
} from '../ftmsControl';

describe('ftmsControl', () => {
  it('builds requestControl opcode 0x00', () => {
    expect(requestControl()).toEqual([0x00]);
  });

  it('builds stopControl as reset opcode 0x01', () => {
    expect(stopControl()).toEqual([0x01]);
  });

  it('builds setTargetPower with little-endian sint16', () => {
    expect(setTargetPower(250)).toEqual([0x05, 0xfa, 0x00]);
    expect(setTargetPower(0)).toEqual([0x05, 0x00, 0x00]);
  });

  it('encodes negative targets as sint16', () => {
    expect(setTargetPower(-1)).toEqual([0x05, 0xff, 0xff]);
  });

  it('encodes payloads as base64', () => {
    expect(controlPayloadBase64([0x05, 0xfa, 0x00])).toBe(
      Buffer.from([0x05, 0xfa, 0x00]).toString('base64'),
    );
  });
});
