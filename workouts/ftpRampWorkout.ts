import { FTP_RAMP_WORKOUT_ID } from '@/game/ftpRamp';

/**
 * Catalog-shaped descriptor for the FTP ramp. The library can deep-link with
 * `pathname: '/ride', params: { mode: 'ftpRamp' }` — intervals are generated
 * at ride time from the rider's seed FTP, not stored here.
 */
export const ftpRampWorkout = {
  id: FTP_RAMP_WORKOUT_ID,
  name: 'FTP Ramp Test',
  description:
    'TrainerRoad-style ramp: 5-minute warmup, then +20W every minute until you cannot hold the step. FTP is 75% of your best completed 1-minute average.',
  source: 'catalog' as const,
  mode: 'ftpRamp' as const,
};
