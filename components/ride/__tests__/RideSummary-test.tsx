import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

import { RideSummary } from '@/components/ride/RideSummary';
import { ride, startRide, STAGE_2X60 } from '@/game/testing/helpers';
import { rideReducer } from '@/game/rideReducer';
import { selectRideTotals } from '@/game/selectors';
import type { RideSession } from '@/hooks/useRideSession';

// jest.mock factories are hoisted above imports, so require() is the only option.
jest.mock('react-native-safe-area-context', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('react-native-safe-area-context/jest/mock').default,
);

/** A finished 2x60 ride, ridden hard enough to set records on both reps. */
function finishedState() {
  return rideReducer(ride(startRide(STAGE_2X60), 350, 300), {
    type: 'end',
    reason: 'abandoned',
  });
}

function session(overrides: Partial<RideSession> = {}): RideSession {
  const state = finishedState();

  return {
    state,
    mode: 'standard',
    ftp: 250,
    previousFtp: null,
    landmark: null,
    landmarkIndex: state.currentLandmarkIndex,
    landmarkCount: state.stage.landmarks.length,
    landmarkElapsedSec: 0,
    landmarkRemainingSec: 0,
    landmarkProgressPct: 100,
    elapsedSec: state.elapsedSec,
    totalDurationSec: state.stage.totalDurationSec,
    storyProgressPct: 100,
    matchesBurned: 4,
    totals: selectRideTotals(state),
    setResults: state.setResults,
    newPRs: state.setResults.filter((r) => r.isNewPR),
    ftpResult: null,
    paused: false,
    ended: true,
    cracked: false,
    completed: true,
    pausedSec: 0,
    needsCrackConfirmation: false,
    commitStatus: 'saved',
    commitError: null,
    sampleError: null,
    pause: jest.fn(),
    resume: jest.fn(),
    end: jest.fn(),
    confirmCrack: jest.fn(),
    retryCommit: jest.fn(),
    ...overrides,
  };
}

describe('RideSummary', () => {
  it('shows the ride totals and effort results', async () => {
    const s = session();
    const view = await render(<RideSummary session={s} onDone={jest.fn()} />);

    expect(view.getByText('Ride complete')).toBeTruthy();
    expect(view.getByText('Held it together')).toBeTruthy();
    expect(view.getAllByText(`${s.totals.avgWatts} W`).length).toBeGreaterThan(0);
    expect(view.getByText('2 x 1:00')).toBeTruthy();
    expect(view.getByText('Saved to your records')).toBeTruthy();
  });

  it('labels an early exit and a crack for what they were', async () => {
    const view = await render(
      <RideSummary
        session={session({ completed: false, cracked: true })}
        onDone={jest.fn()}
      />,
    );

    expect(view.getByText('Ended early')).toBeTruthy();
    expect(view.getByText('You cracked')).toBeTruthy();
  });

  it('asks about the latch before showing anything else, naming the moment', async () => {
    const confirmCrack = jest.fn();
    const state = finishedState();
    const view = await render(
      <RideSummary
        session={session({
          needsCrackConfirmation: true,
          confirmCrack,
          state: { ...state, cracked: true, crackAtElapsedSec: 144 },
        })}
        onDone={jest.fn()}
      />,
    );

    expect(view.getByText('You dropped off target at 02:24.')).toBeTruthy();
    expect(view.queryByText('Ride complete')).toBeNull();

    fireEvent.press(view.getByText('Just a break'));
    expect(confirmCrack).toHaveBeenCalledWith(false);
  });

  it('offers a retry when the ride could not be saved', async () => {
    const retryCommit = jest.fn();
    const view = await render(
      <RideSummary
        session={session({
          commitStatus: 'error',
          commitError: 'offline',
          retryCommit,
        })}
        onDone={jest.fn()}
      />,
    );

    expect(view.getByText('offline')).toBeTruthy();
    fireEvent.press(view.getByText('Retry'));
    expect(retryCommit).toHaveBeenCalled();
  });

  it('headlines the new FTP after a ramp test', async () => {
    const view = await render(
      <RideSummary
        session={session({
          mode: 'ftpRamp',
          previousFtp: 170,
          ftpResult: {
            ftp: 210,
            peakOneMinAvg: 280,
            completedRampSteps: 4,
          },
          commitStatus: 'saved',
        })}
        onDone={jest.fn()}
      />,
    );

    expect(view.getByText('FTP Ramp Test')).toBeTruthy();
    expect(view.getByText('New FTP')).toBeTruthy();
    expect(view.getByText('210')).toBeTruthy();
    expect(view.getByText('+40W from 170W')).toBeTruthy();
    expect(view.getByText('FTP saved to your profile')).toBeTruthy();
  });
});
