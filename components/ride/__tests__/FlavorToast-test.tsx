import { render } from '@testing-library/react-native';
import React from 'react';

import { FlavorToast } from '@/components/ride/FlavorToast';

describe('FlavorToast', () => {
  it('renders the flavor message', async () => {
    const view = await render(<FlavorToast message="Dust kicks up on the ridge" />);
    expect(view.getByLabelText('Dust kicks up on the ridge')).toBeTruthy();
  });
});
