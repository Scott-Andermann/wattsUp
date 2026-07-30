import { render } from '@testing-library/react-native';
import React from 'react';

import { MetricTiles } from '@/components/ride/MetricTiles';

describe('MetricTiles', () => {
  it('labels the pair cadence and speed with their units', async () => {
    const view = await render(<MetricTiles cadence={88} speedKph={31.4} />);

    expect(view.getByText('Cadence')).toBeTruthy();
    expect(view.getByText('rpm')).toBeTruthy();
    expect(view.getByText('Speed')).toBeTruthy();
    expect(view.getByText('kph')).toBeTruthy();
  });

  it('rounds cadence to whole rpm in both directions', async () => {
    expect(
      (await render(<MetricTiles cadence={87.6} />)).getByText('88'),
    ).toBeTruthy();
    expect(
      (await render(<MetricTiles cadence={87.4} />)).getByText('87'),
    ).toBeTruthy();
  });

  it('always shows one decimal of speed', async () => {
    expect(
      (await render(<MetricTiles speedKph={31.44} />)).getByText('31.4'),
    ).toBeTruthy();
    // A whole number still gets its decimal, so the figure never changes width.
    expect(
      (await render(<MetricTiles speedKph={31} />)).getByText('31.0'),
    ).toBeTruthy();
  });

  it('shows placeholders when the trainer reports neither', async () => {
    const view = await render(<MetricTiles />);

    expect(view.getAllByText('--')).toHaveLength(2);
  });

  it('treats a genuine zero as a reading, not a missing one', async () => {
    // Coasting is a real measurement — it must not read as no trainer.
    const view = await render(<MetricTiles cadence={0} speedKph={0} />);

    expect(view.queryByText('--')).toBeNull();
    expect(view.getByText('0')).toBeTruthy();
    expect(view.getByText('0.0')).toBeTruthy();
  });

  it('places one reading and one placeholder when only one arrives', async () => {
    const view = await render(<MetricTiles cadence={90} />);

    expect(view.getByText('90')).toBeTruthy();
    expect(view.getAllByText('--')).toHaveLength(1);
  });
});
