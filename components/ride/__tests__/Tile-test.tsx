import { render } from '@testing-library/react-native';
import React from 'react';

import { Tile } from '@/components/ride/Tile';
import { flattenStyle, rootStyle } from '@/components/testing/helpers';
import { HUD } from '@/constants/hud';

/**
 * `Tile` is a named preset over `HudTile` — it fixes the headline shape and
 * forwards nothing else — so this only pins the shape it picks.
 */
describe('Tile', () => {
  it('shows the label, value and optional sub-line', async () => {
    const view = await render(
      <Tile label="Total time" value="12:30" sub="3:00 left" />,
    );

    expect(view.getByText('Total time')).toBeTruthy();
    expect(view.getByText('12:30')).toBeTruthy();
    expect(view.getByText('3:00 left')).toBeTruthy();
  });

  it('omits the sub-line when there is none', async () => {
    const view = await render(<Tile label="Avg power" value="212" />);

    expect(view.queryByText('3:00 left')).toBeNull();
  });

  it('is a surface tile taking an equal share of its row', async () => {
    const view = await render(<Tile label="Avg power" value="212" />);
    const style = rootStyle(view);

    expect(style.backgroundColor).toBe(HUD.surface);
    expect(style.flex).toBe(1);
    expect(style.alignItems).toBeUndefined();
    expect(flattenStyle(view.getByText('212').props.style).fontSize).toBe(28);
  });
});
