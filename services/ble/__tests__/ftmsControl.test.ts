import {
  controlPayloadBase64,
  requestControl,
  setSimulationParameters,
  simulationParametersEqual,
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

  it('builds setSimulationParameters as opcode 0x11', () => {
    // wind 0 m/s; grade 6.5% -> 650 (0x028A); crr 0.004 -> 40; cw 0.4 -> 40
    expect(
      setSimulationParameters({
        windSpeedMps: 0,
        gradePct: 6.5,
        crr: 0.004,
        cw: 0.4,
      }),
    ).toEqual([0x11, 0x00, 0x00, 0x8a, 0x02, 0x28, 0x28]);
  });

  it('encodes a descent as a negative sint16 grade', () => {
    // -4.5% -> -450 -> 0xFE3E little-endian
    expect(
      setSimulationParameters({
        windSpeedMps: 0,
        gradePct: -4.5,
        crr: 0.004,
        cw: 0.4,
      }),
    ).toEqual([0x11, 0x00, 0x00, 0x3e, 0xfe, 0x28, 0x28]);
  });

  it('clamps the uint8 coefficients rather than wrapping them', () => {
    const bytes = setSimulationParameters({
      windSpeedMps: 0,
      gradePct: 0,
      crr: 1,
      cw: 100,
    });

    expect(bytes[5]).toBe(0xff);
    expect(bytes[6]).toBe(0xff);
  });

  it('compares SimulationParameters by full field equality', () => {
    const a = { windSpeedMps: 0, gradePct: 6, crr: 0.004, cw: 0.4 };
    expect(simulationParametersEqual(a, { ...a })).toBe(true);
    expect(simulationParametersEqual(a, { ...a, gradePct: 7 })).toBe(false);
    expect(simulationParametersEqual(a, { ...a, crr: 0.005 })).toBe(false);
  });
});
