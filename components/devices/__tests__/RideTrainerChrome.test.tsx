import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

import { RideTrainerChrome } from '@/components/devices/RideTrainerChrome';
import {
  flattenStyle,
  hostNodes,
  type Rendered,
} from '@/components/testing/helpers';
import type { useTrainer } from '@/hooks/useTrainer';

type TrainerApi = ReturnType<typeof useTrainer>;

const disconnect = jest.fn();
const reconnect = jest.fn();
const setErgEnabled = jest.fn();
const setTargetWatts = jest.fn();

/** Connected, ERG off, holding the default 150 W target. */
function trainer(overrides: Partial<TrainerApi> = {}): TrainerApi {
  return {
    supported: true,
    status: 'connected',
    errorMessage: undefined,
    devices: [],
    connectedDevice: {
      role: 'trainer',
      deviceId: 'abc',
      name: 'KICKR CORE',
    },
    lastTick: null,
    ergEnabled: false,
    targetWatts: 150,
    ergError: null,
    simError: null,
    mockEnabled: false,
    setMockEnabled: jest.fn(),
    scan: jest.fn(),
    stopScan: jest.fn(),
    connect: jest.fn(),
    disconnect,
    forget: jest.fn(),
    autoConnect: jest.fn(),
    reconnect,
    setErgEnabled,
    setTargetWatts,
    releaseErg: jest.fn(),
    setDesiredSim: jest.fn(),
    setSimGrade: jest.fn(),
    releaseSim: jest.fn(),
    onSimError: () => () => {},
    ...overrides,
  } as TrainerApi;
}

/**
 * The status chip carries no label of its own — it is an 8pt round View
 * coloured by the connection status — so it is found by that shape.
 */
function chipColor(view: Rendered): string | undefined {
  const chip = hostNodes(view, 'View')
    .map((node) => flattenStyle(node.props.style))
    .find((s) => s.width === 8 && s.height === 8 && s.borderRadius === 4);

  if (!chip) throw new Error('no status chip in the tree');
  return chip.backgroundColor as string | undefined;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('RideTrainerChrome', () => {
  it('renders nothing where there is no trainer support at all', async () => {
    const view = await render(
      <RideTrainerChrome trainer={trainer({ supported: false })} />,
    );

    expect(view.toJSON()).toBeNull();
  });

  it('names the connected trainer', async () => {
    const view = await render(<RideTrainerChrome trainer={trainer()} />);

    expect(view.getByText('KICKR CORE')).toBeTruthy();
  });

  it('falls back to a placeholder when nothing is connected', async () => {
    const view = await render(
      <RideTrainerChrome
        trainer={trainer({ status: 'idle', connectedDevice: null })}
      />,
    );

    expect(view.getByText('No trainer')).toBeTruthy();
  });

  it('colours the chip green when connected, amber while working, red otherwise', async () => {
    expect(
      chipColor(await render(<RideTrainerChrome trainer={trainer()} />)),
    ).toBe('#00FFA3');

    for (const status of ['connecting', 'scanning'] as const) {
      expect(
        chipColor(
          await render(<RideTrainerChrome trainer={trainer({ status })} />),
        ),
      ).toBe('#FFD60A');
    }

    expect(
      chipColor(
        await render(
          <RideTrainerChrome trainer={trainer({ status: 'disconnected' })} />,
        ),
      ),
    ).toBe('#FF3B30');
  });

  it('offers Disconnect while connected and Reconnect once dropped', async () => {
    const connected = await render(<RideTrainerChrome trainer={trainer()} />);
    await fireEvent.press(connected.getByText('Disconnect'));
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(connected.queryByText('Reconnect')).toBeNull();

    const dropped = await render(
      <RideTrainerChrome trainer={trainer({ status: 'disconnected' })} />,
    );
    await fireEvent.press(dropped.getByText('Reconnect'));
    expect(reconnect).toHaveBeenCalledTimes(1);
    expect(dropped.queryByText('Disconnect')).toBeNull();
  });

  it('shows a connection error only while the trainer is still down', async () => {
    const down = await render(
      <RideTrainerChrome
        trainer={trainer({
          status: 'disconnected',
          errorMessage: 'Trainer went away',
        })}
      />,
    );
    expect(down.getByText('Trainer went away')).toBeTruthy();

    // A stale message must not linger once the trainer is back.
    const back = await render(
      <RideTrainerChrome
        trainer={trainer({ errorMessage: 'Trainer went away' })}
      />,
    );
    expect(back.queryByText('Trainer went away')).toBeNull();
  });

  it('locks the ERG switch until the trainer is connected', async () => {
    const down = await render(
      <RideTrainerChrome trainer={trainer({ status: 'disconnected' })} />,
    );
    expect(down.getByRole('switch').props.disabled).toBe(true);

    const up = await render(<RideTrainerChrome trainer={trainer()} />);
    expect(up.getByRole('switch').props.disabled).toBe(false);
  });

  it('toggles ERG from the switch', async () => {
    const view = await render(<RideTrainerChrome trainer={trainer()} />);

    await fireEvent(view.getByRole('switch'), 'valueChange', true);
    expect(setErgEnabled).toHaveBeenCalledWith(true);

    const on = await render(
      <RideTrainerChrome trainer={trainer({ ergEnabled: true })} />,
    );
    expect(on.getByRole('switch').props.value).toBe(true);

    await fireEvent(on.getByRole('switch'), 'valueChange', false);
    expect(setErgEnabled).toHaveBeenLastCalledWith(false);
  });

  it('hides the target controls until ERG is on', async () => {
    const off = await render(<RideTrainerChrome trainer={trainer()} />);
    expect(off.queryByText('+25')).toBeNull();

    const on = await render(
      <RideTrainerChrome trainer={trainer({ ergEnabled: true })} />,
    );
    expect(on.getByText('+25')).toBeTruthy();
    expect(on.getByText('150 W')).toBeTruthy();
  });

  it('steps the target off the current value rather than replacing it', async () => {
    const view = await render(
      <RideTrainerChrome
        trainer={trainer({ ergEnabled: true, targetWatts: 220 })}
      />,
    );

    await fireEvent.press(view.getByText('+5'));
    expect(setTargetWatts).toHaveBeenLastCalledWith(225);

    await fireEvent.press(view.getByText('+25'));
    expect(setTargetWatts).toHaveBeenLastCalledWith(245);

    await fireEvent.press(view.getByText('-5'));
    expect(setTargetWatts).toHaveBeenLastCalledWith(215);

    await fireEvent.press(view.getByText('-25'));
    expect(setTargetWatts).toHaveBeenLastCalledWith(195);
  });

  it('surfaces an ERG write failure', async () => {
    const view = await render(
      <RideTrainerChrome
        trainer={trainer({ ergError: 'Target rejected by trainer' })}
      />,
    );

    expect(view.getByText('Target rejected by trainer')).toBeTruthy();
  });
});
