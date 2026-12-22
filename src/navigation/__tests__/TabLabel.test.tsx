import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { colors, typography } from '@/theme';

import { TabLabel } from '../TabLabel';

// accessibility-pass D2: the tab name is Inter, scales with the system font and shrinks to fit
// (never below 0.85 ≈ 11 px) instead of being ellipsized.
describe('TabLabel', () => {
  it('renders the whole title in one auto-fitting Inter line', async () => {
    await render(<TabLabel color={colors.primary}>Calibración</TabLabel>);

    const label = screen.getByText('Calibración');
    expect(label.props.numberOfLines).toBe(1);
    expect(label.props.adjustsFontSizeToFit).toBe(true);
    expect(label.props.minimumFontScale).toBe(0.85);
    expect(label.props.allowFontScaling).not.toBe(false);
    expect(label.props.maxFontSizeMultiplier).toBeUndefined();
    expect(label.props.ellipsizeMode).toBeUndefined();
    expect(StyleSheet.flatten(label.props.style)).toMatchObject({
      ...typography.tabLabel,
      color: colors.primary,
    });
  });

  it('uses the Inter tabLabel token, not the mono label', () => {
    expect(typography.tabLabel.fontFamily).toBe('Inter_500Medium');
    expect(typography.tabLabel.fontSize * 0.85).toBeGreaterThanOrEqual(11);
  });
});
