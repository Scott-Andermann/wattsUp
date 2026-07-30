import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

import { ExitPrompt } from '@/components/ride/ExitPrompt';

describe('ExitPrompt', () => {
  it('asks how the ride is being called', async () => {
    const view = await render(
      <ExitPrompt onExit={jest.fn()} onCancel={jest.fn()} />,
    );

    expect(view.getByText('How are you calling it?')).toBeTruthy();
    expect(view.getByText("I'm cooked")).toBeTruthy();
    expect(view.getByText('I have to go')).toBeTruthy();
  });

  it('records a crack when the rider says they emptied the tank', async () => {
    const onExit = jest.fn();
    const view = await render(
      <ExitPrompt onExit={onExit} onCancel={jest.fn()} />,
    );

    await fireEvent.press(view.getByText("I'm cooked"));
    expect(onExit).toHaveBeenCalledWith('cooked');
  });

  it('clears the latch when life got in the way', async () => {
    const onExit = jest.fn();
    const view = await render(
      <ExitPrompt onExit={onExit} onCancel={jest.fn()} />,
    );

    await fireEvent.press(view.getByText('I have to go'));
    expect(onExit).toHaveBeenCalledWith('gotta-go');
  });

  it('goes back to the ride without exiting', async () => {
    const onExit = jest.fn();
    const onCancel = jest.fn();
    const view = await render(<ExitPrompt onExit={onExit} onCancel={onCancel} />);

    await fireEvent.press(view.getByText('Keep riding'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onExit).not.toHaveBeenCalled();
  });

  it('spells out what each answer costs, so neither is picked blind', async () => {
    const view = await render(
      <ExitPrompt onExit={jest.fn()} onCancel={jest.fn()} />,
    );

    expect(
      view.getByText('You emptied the tank. Recorded as a crack.'),
    ).toBeTruthy();
    expect(
      view.getByText('Life got in the way. No penalty either way.'),
    ).toBeTruthy();
  });
});
