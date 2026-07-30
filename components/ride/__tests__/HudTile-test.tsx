import { render } from '@testing-library/react-native';
import React from 'react';

import { HudTile } from '@/components/ride/HudTile';
import { flattenStyle, rootStyle } from '@/components/testing/helpers';
import { HUD, HUD_MONO } from '@/constants/hud';

/** The shell View is the root of the render, so its style is the tree's root. */
const shellStyle = rootStyle;

function textStyle(element: { props: { style?: unknown } }) {
  return flattenStyle(element.props.style);
}

describe('HudTile', () => {
  it('shows the label above the value', async () => {
    const view = await render(<HudTile label="Avg power" value="212" />);

    expect(view.getByText('Avg power')).toBeTruthy();
    expect(view.getByText('212')).toBeTruthy();
  });

  it('labels in the mono face, uppercased and tracked out', async () => {
    const view = await render(<HudTile label="Avg power" value="212" />);
    const style = textStyle(view.getByText('Avg power'));

    expect(style.fontFamily).toBe(HUD_MONO);
    expect(style.textTransform).toBe('uppercase');
    expect(style.color).toBe(HUD.muted);
  });

  it('keeps the value addressable on its own when a unit follows it', async () => {
    const view = await render(<HudTile label="Cadence" value="88" unit="rpm" />);

    // A bare string child would fuse the two into one text run.
    expect(view.getByText('88')).toBeTruthy();
    expect(textStyle(view.getByText('rpm')).color).toBe(HUD.muted);
  });

  it('renders no unit run when there is no unit', async () => {
    const view = await render(<HudTile label="Cadence" value="88" />);

    expect(view.queryByText('rpm')).toBeNull();
  });

  it('shows the sub-line only when there is one', async () => {
    const withSub = await render(
      <HudTile label="Total time" value="12:30" sub="3:00 left" />,
    );
    expect(withSub.getByText('3:00 left')).toBeTruthy();

    const without = await render(<HudTile label="Total time" value="12:30" />);
    expect(without.queryByText('3:00 left')).toBeNull();
  });

  it('sits on the surface fill by default and is cut in when sunken', async () => {
    const surface = await render(<HudTile label="A" value="1" />);
    expect(shellStyle(surface).backgroundColor).toBe(HUD.surface);

    const sunken = await render(
      <HudTile label="A" value="1" tone="sunken" />,
    );
    expect(shellStyle(sunken).backgroundColor).toBe(HUD.sunken);
  });

  it('takes an equal share of a row by default and wraps in a grid', async () => {
    const share = shellStyle(await render(<HudTile label="A" value="1" />));
    expect(share.flex).toBe(1);
    expect(share.flexBasis).toBeUndefined();

    const grid = shellStyle(
      await render(<HudTile label="A" value="1" width="grid" />),
    );
    expect(grid.flex).toBeUndefined();
    expect(grid.flexGrow).toBe(1);
    expect(grid.flexBasis).toBe('45%');
  });

  it('steps the value from 28pt to 30pt on the large ramp', async () => {
    const md = await render(<HudTile label="A" value="1" />);
    expect(textStyle(md.getByText('1')).fontSize).toBe(28);

    const lg = await render(<HudTile label="A" value="1" size="lg" />);
    expect(textStyle(lg.getByText('1')).fontSize).toBe(30);
  });

  it('is start-aligned unless centred', async () => {
    const start = await render(<HudTile label="A" value="1" />);
    expect(shellStyle(start).alignItems).toBeUndefined();

    const centred = await render(<HudTile label="A" value="1" centered />);
    expect(shellStyle(centred).alignItems).toBe('center');
  });
});
