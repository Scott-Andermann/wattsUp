import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

const mockScan = jest.fn();
const mockStopScan = jest.fn();
const mockConnect = jest.fn();
const mockDisconnect = jest.fn();
const mockForget = jest.fn();
const mockSetMockEnabled = jest.fn();

let mockTrainer: Record<string, unknown> = {};

jest.mock('@/hooks/useTrainer', () => ({
  useTrainer: () => mockTrainer,
}));

import { DevicesPanel } from '@/components/devices/DevicesPanel';

function baseTrainer(overrides: Record<string, unknown> = {}) {
  return {
    supported: true,
    status: 'idle',
    errorMessage: undefined,
    devices: [],
    connectedDevice: null,
    scan: mockScan,
    stopScan: mockStopScan,
    connect: mockConnect,
    disconnect: mockDisconnect,
    forget: mockForget,
    mockEnabled: false,
    setMockEnabled: mockSetMockEnabled,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockTrainer = baseTrainer();
});

describe('DevicesPanel', () => {
  it('shows Devices title by default', async () => {
    const view = await render(<DevicesPanel />);
    expect(view.getByText('Devices')).toBeTruthy();
  });

  it('hides Devices title when compact', async () => {
    const view = await render(<DevicesPanel compact />);
    expect(view.queryByText('Devices')).toBeNull();
  });

  it('shows disconnected empty state and scan CTA', async () => {
    const view = await render(<DevicesPanel />);
    expect(view.getByText('No trainer connected')).toBeTruthy();
    expect(view.getByText('Scan for trainers')).toBeTruthy();
  });

  it('calls scan when Scan for trainers is pressed', async () => {
    const view = await render(<DevicesPanel />);
    await fireEvent.press(view.getByText('Scan for trainers'));
    expect(mockScan).toHaveBeenCalledTimes(1);
  });

  it('shows Stop scan while scanning and calls stopScan', async () => {
    mockTrainer = baseTrainer({ status: 'scanning' });
    const view = await render(<DevicesPanel />);
    await fireEvent.press(view.getByText('Stop scan'));
    expect(mockStopScan).toHaveBeenCalledTimes(1);
  });

  it('shows connected device and disconnect/forget actions', async () => {
    mockTrainer = baseTrainer({
      status: 'connected',
      connectedDevice: { id: 'abc', name: 'Kickr Core' },
    });
    const view = await render(<DevicesPanel />);
    expect(view.getByText('Kickr Core')).toBeTruthy();

    await fireEvent.press(view.getByText('Disconnect'));
    expect(mockDisconnect).toHaveBeenCalledTimes(1);

    await fireEvent.press(view.getByText('Forget'));
    expect(mockForget).toHaveBeenCalledTimes(1);
  });

  it('lists scanned devices and connects on press', async () => {
    mockTrainer = baseTrainer({
      devices: [{ id: 'd1', name: 'Neo 2T', rssi: -60 }],
    });
    const view = await render(<DevicesPanel />);
    expect(view.getByText('Neo 2T')).toBeTruthy();
    await fireEvent.press(view.getByText('Connect'));
    expect(mockConnect).toHaveBeenCalledWith('d1', 'Neo 2T');
  });

  it('shows Heart Rate coming soon placeholder', async () => {
    const view = await render(<DevicesPanel />);
    expect(view.getByText('Heart Rate')).toBeTruthy();
    expect(view.getByText('Coming soon')).toBeTruthy();
  });

  it('shows unsupported copy when BLE is not supported', async () => {
    mockTrainer = baseTrainer({ supported: false });
    const view = await render(<DevicesPanel />);
    expect(
      view.getByText(/Bluetooth LE is not available on/),
    ).toBeTruthy();
  });

  it('renders the simulated trainer switch', async () => {
    const { getByLabelText } = await render(<DevicesPanel />);
    expect(getByLabelText('Simulated trainer')).toBeTruthy();
  });

  it('toggles the simulated trainer', async () => {
    const { getByLabelText } = await render(<DevicesPanel />);
    await fireEvent(getByLabelText('Simulated trainer'), 'valueChange', true);
    expect(mockSetMockEnabled).toHaveBeenCalledWith(true);
  });

  it('offers the simulated trainer even where Bluetooth is unavailable', async () => {
    mockTrainer = baseTrainer({ supported: false });
    const { getByLabelText } = await render(<DevicesPanel />);
    expect(getByLabelText('Simulated trainer')).toBeTruthy();
  });

  it('hides the scan control while the simulated trainer is on', async () => {
    mockTrainer = baseTrainer({
      mockEnabled: true,
      status: 'connected',
      connectedDevice: {
        role: 'trainer',
        deviceId: 'mock-trainer',
        name: 'Mock Trainer',
      },
    });
    const { queryByLabelText, getByText } = await render(<DevicesPanel />);
    expect(queryByLabelText('Scan for trainers')).toBeNull();
    expect(getByText('Mock Trainer')).toBeTruthy();
  });
});
