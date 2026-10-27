/**
 * Virtual speed for a course ride.
 *
 * The trainer supplies resistance but not position: FTMS simulation mode has
 * no mass field, so the trainer applies grade against whatever total mass it
 * assumes internally. Position is therefore computed here, from measured
 * watts, the segment's grade and the rider's own weight. That keeps the course
 * weight-aware and works on trainers that report no speed at all.
 *
 * The consequence, inherent to FTMS: weight affects how fast the rider covers
 * a climb, but not how hard the climb feels.
 */

/** Rolling resistance for road tyres on asphalt. Also sent to the trainer. */
export const SIM_CRR = 0.004;

/**
 * Wind resistance coefficient in kg/m: `Cd · A · ρ` (no ½). Matches FE-C Data
 * Page 50 / thisisant Wind Resistance Coefficient — "Product of Frontal
 * Surface Area, Drag Coefficient and Air Density." FTMS §4.16.2.18 carries the
 * same field as kg/m but does not define the force equation; trainers apply
 * `F = ½ · cw · v²`. A feel and pacing constant rather than a measurement.
 * Also sent to the trainer.
 */
export const SIM_CW_KG_PER_M = 0.4;

export const BIKE_MASS_KG = 8;
export const DEFAULT_RIDER_MASS_KG = 85;

const GRAVITY_MPS2 = 9.80665;

/**
 * Floor on the speed used to turn power into force. Without it `P/v` diverges
 * at rest and the first tick of every ride explodes.
 */
const MIN_SPEED_FOR_FORCE_MPS = 1.0;

export interface AdvanceSpeedInput {
  watts: number;
  /** Percentage: 6.5 means 6.5%. Descents are negative. */
  gradePct: number;
  /** Rider plus bike. */
  massKg: number;
  speedMps: number;
  dt: number;
  /**
   * Effective wind resistance coefficient. Defaults to `SIM_CW_KG_PER_M`, so
   * course and free rides are untouched. Racing passes a reduced value for a
   * rider in the draft — the model half of shelter. The *written* draft is a
   * grade offset and never arrives here.
   */
  cwKgPerM?: number;
}

/**
 * One forward-Euler step of the standard road model.
 *
 * The integrator is what supplies inertia: speed is carried onto the bottom of
 * a ramp and bled off, rather than snapping to the new steady state. That is
 * most of what makes a simulated course feel like a road.
 */
export function advanceVirtualSpeed(input: AdvanceSpeedInput): number {
  const { watts, gradePct, massKg, speedMps, dt, cwKgPerM } = input;
  if (dt <= 0 || massKg <= 0) return speedMps;

  const cw = cwKgPerM ?? SIM_CW_KG_PER_M;
  const accel = netForceN(watts, gradePct, massKg, speedMps, cw) / massKg;

  // Clamped at zero, so stopping on a climb stalls the rider and the course
  // stops advancing while the ride clock keeps running.
  return Math.max(0, speedMps + accel * dt);
}

/** Propulsive force less gravity, rolling resistance and drag. */
function netForceN(
  watts: number,
  gradePct: number,
  massKg: number,
  speedMps: number,
  cw: number,
): number {
  const theta = Math.atan(gradePct / 100);
  const gravity = massKg * GRAVITY_MPS2 * Math.sin(theta);
  const rolling = massKg * GRAVITY_MPS2 * SIM_CRR * Math.cos(theta);
  const drag = 0.5 * cw * speedMps * speedMps;
  const propulsive = watts / Math.max(speedMps, MIN_SPEED_FOR_FORCE_MPS);
  return propulsive - gravity - rolling - drag;
}

/**
 * The speed `watts` holds on `gradePct` in still air: where
 * `advanceVirtualSpeed` neither gains nor loses. Zero when the watts cannot
 * overcome the grade even at a crawl, which is where the integrator stalls.
 * Found by bisection, since net force falls monotonically with speed.
 */
export function steadySpeedMps(watts: number, gradePct: number, massKg: number): number {
  const net = (v: number) => netForceN(watts, gradePct, massKg, v, SIM_CW_KG_PER_M);
  if (net(0) <= 0) return 0;

  let low = 0;
  let high = 1;
  while (net(high) > 0) high *= 2;
  for (let i = 0; i < 100; i++) {
    const mid = (low + high) / 2;
    if (net(mid) > 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export function totalMassKg(riderWeightKg: number | null | undefined): number {
  const rider =
    riderWeightKg && riderWeightKg > 0 ? riderWeightKg : DEFAULT_RIDER_MASS_KG;
  return rider + BIKE_MASS_KG;
}

export const mpsToKph = (mps: number): number => mps * 3.6;
