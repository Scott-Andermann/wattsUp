import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

const mockSetBiasWatts = jest.fn();
const mockSetCoasting = jest.fn();
const mockDrop = jest.fn();

let mockState: Record<string, unknown> = {};

jest.mock('@/hooks/useMockTrainer', () => ({
  useMockTrainer: () => mockState,
}));

import { MockTrainerOverlay } from '@/components/devices/MockTrainerOverlay';

function baseState(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    biasWatts: 0,
    coasting: false,
    setBiasWatts: mockSetBiasWatts,
    setCoasting: mockSetCoasting,
    drop: mockDrop,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockState = baseState();
});

describe('MockTrainerOverlay', () => {
  it('renders nothing when the simulated trainer is off', async () => {
    mockState = baseState({ enabled: false });
    const { queryByLabelText } = await render(<MockTrainerOverlay />);
    expect(queryByLabelText('Simulated trainer controls')).toBeNull();
  });

  it('expands from the collapsed pill', async () => {
    const { getByLabelText, queryByLabelText } = await render(<MockTrainerOverlay />);
    expect(queryByLabelText('Bias up 25 watts')).toBeNull();

    await fireEvent.press(getByLabelText('Simulated trainer controls'));
    expect(getByLabelText('Bias up 25 watts')).toBeTruthy();
  });

  it('steps the bias up and down', async () => {
    const { getByLabelText } = await render(<MockTrainerOverlay />);
    await fireEvent.press(getByLabelText('Simulated trainer controls'));

    await fireEvent.press(getByLabelText('Bias up 25 watts'));
    expect(mockSetBiasWatts).toHaveBeenCalledWith(25);

    await fireEvent.press(getByLabelText('Bias down 5 watts'));
    expect(mockSetBiasWatts).toHaveBeenCalledWith(-5);
  });

  it('accumulates the bias step onto the current value rather than replacing it', async () => {
    // Seeded away from 0 so a bug that calls setBiasWatts(step) instead of
    // setBiasWatts(biasWatts + step) can't hide behind 0 + step === step.
    mockState = baseState({ biasWatts: 30 });
    const { getByLabelText } = await render(<MockTrainerOverlay />);
    await fireEvent.press(getByLabelText('Simulated trainer controls'));

    await fireEvent.press(getByLabelText('Bias up 25 watts'));
    expect(mockSetBiasWatts).toHaveBeenCalledWith(55);
  });

  it('shows the current bias', async () => {
    mockState = baseState({ biasWatts: 30 });
    const { getByLabelText, getByText } = await render(<MockTrainerOverlay />);
    await fireEvent.press(getByLabelText('Simulated trainer controls'));
    expect(getByText('+30 W')).toBeTruthy();
  });

  it('toggles coasting', async () => {
    const { getByLabelText } = await render(<MockTrainerOverlay />);
    await fireEvent.press(getByLabelText('Simulated trainer controls'));

    await fireEvent.press(getByLabelText('Coast'));
    expect(mockSetCoasting).toHaveBeenCalledWith(true);
  });

  it('drops the connection', async () => {
    const { getByLabelText } = await render(<MockTrainerOverlay />);
    await fireEvent.press(getByLabelText('Simulated trainer controls'));

    await fireEvent.press(getByLabelText('Drop connection'));
    expect(mockDrop).toHaveBeenCalledTimes(1);
  });
});
