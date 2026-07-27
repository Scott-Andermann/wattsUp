import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

jest.mock('@/components/devices/DevicesPanel', () => ({
  DevicesPanel: () => {
    const { Text } = require('react-native');
    return <Text>DevicesPanel</Text>;
  },
}));

import { ConnectTrainerModal } from '@/components/devices/ConnectTrainerModal';

describe('ConnectTrainerModal', () => {
  it('renders nothing when not visible', async () => {
    const view = await render(
      <ConnectTrainerModal visible={false} onCancel={jest.fn()} />,
    );
    expect(view.toJSON()).toBeNull();
  });

  it('calls onCancel when Cancel is pressed', async () => {
    const onCancel = jest.fn();
    const view = await render(<ConnectTrainerModal visible onCancel={onCancel} />);

    fireEvent.press(view.getByLabelText('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows connect copy and devices panel when visible', async () => {
    const view = await render(<ConnectTrainerModal visible onCancel={jest.fn()} />);
    expect(view.getByText('Connect your trainer')).toBeTruthy();
    expect(view.getByText('DevicesPanel')).toBeTruthy();
  });
});
