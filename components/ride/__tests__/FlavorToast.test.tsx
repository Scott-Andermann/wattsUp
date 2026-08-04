import { render } from '@testing-library/react-native';
import React from 'react';

import { FlavorToast } from '@/components/ride/FlavorToast';

describe('FlavorToast', () => {
  it('renders the flavor message', async () => {
    const view = await render(<FlavorToast message="Dust kicks up on the ridge" />);
    expect(view.getByLabelText('Dust kicks up on the ridge')).toBeTruthy();
  });

  it('keeps the story kicker unless told otherwise', async () => {
    const view = await render(<FlavorToast message="A cat crosses the road" />);
    expect(view.getByText('Story')).toBeTruthy();
  });

  it('takes a kicker for callers that are not telling a story', async () => {
    const view = await render(<FlavorToast kicker="Race" message="Get Ready to Race" />);
    expect(view.getByText('Race')).toBeTruthy();
    expect(view.queryByText('Story')).toBeNull();
  });
});
