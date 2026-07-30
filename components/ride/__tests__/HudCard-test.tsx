import { render } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import { HudCard } from '@/components/ride/HudCard';
import { hostNodes, rootStyle } from '@/components/testing/helpers';
import { HUD } from '@/constants/hud';

/**
 * `HudCard` is the decorative shell every ride surface sits in, so there is no
 * derived display to pin — only that it clips to the bevel and that its
 * backdrop cannot swallow presses meant for the content inside it.
 */
function card() {
  return (
    <HudCard>
      <Text>Ride complete</Text>
    </HudCard>
  );
}

describe('HudCard', () => {
  it('renders its children', async () => {
    const view = await render(card());

    expect(view.getByText('Ride complete')).toBeTruthy();
  });

  it('fills its parent and clips to the rounded hairline border', async () => {
    const style = rootStyle(await render(card()));

    expect(style.flex).toBe(1);
    expect(style.borderRadius).toBe(28);
    expect(style.borderColor).toBe(HUD.hairline);
    expect(style.overflow).toBe('hidden');
  });

  it('lays the glow behind the content without intercepting touches', async () => {
    const view = await render(card());
    const [svg] = hostNodes(view, 'RNSVGSvgView');

    expect(svg.props.pointerEvents).toBe('none');
  });
});
