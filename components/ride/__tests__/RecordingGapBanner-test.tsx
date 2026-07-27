import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

import { RecordingGapBanner } from '@/components/ride/RecordingGapBanner';

describe('RecordingGapBanner', () => {
  it('invokes onDismiss when the close control is pressed', async () => {
    const onDismiss = jest.fn();
    const view = await render(<RecordingGapBanner onDismiss={onDismiss} />);

    fireEvent.press(view.getByLabelText('Dismiss recording gap notice'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
