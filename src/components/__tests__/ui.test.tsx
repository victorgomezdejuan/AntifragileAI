import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { Card, Chip, PrimaryButton } from '@/components/ui';
import { colors, components, MIN_TOUCH_TARGET, semantic, typography, withAlpha } from '@/theme';

const flat = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);

describe('Card', () => {
  it('uses surface-container, hairline border and radius 16', async () => {
    await render(
      <Card testID="card">
        <Text>Intake</Text>
      </Card>,
    );
    expect(screen.getByText('Intake')).toBeTruthy();
    expect(flat('card')).toMatchObject({
      backgroundColor: colors.surfaceContainer,
      borderColor: colors.hairline,
      borderRadius: 16,
    });
  });
});

describe('Chip', () => {
  it.each([
    ['convex', semantic.convex],
    ['heuristic', semantic.heuristic],
    ['ruin', semantic.ruin],
    ['neutral', colors.onSurfaceVariant],
  ] as const)('tone %s: fill at 12 %%, border at 25 %% and text in the tone color', async (tone, color) => {
    await render(<Chip label="BARBELL 90/10" tone={tone} testID="chip" />);
    expect(flat('chip')).toMatchObject({
      backgroundColor: withAlpha(color, 0.12),
      borderColor: withAlpha(color, 0.25),
      borderRadius: components.chip.borderRadius,
    });
    expect(StyleSheet.flatten(screen.getByText('BARBELL 90/10').props.style)).toMatchObject({
      color,
      fontFamily: typography.labelMd.fontFamily,
      fontSize: 11,
    });
  });
});

describe('PrimaryButton', () => {
  it('has button role, height >= 44, primary colors and fires onPress', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton label="Pose a Dilemma" onPress={onPress} testID="btn" />);

    const button = screen.getByRole('button', { name: 'Pose a Dilemma' });
    const style = StyleSheet.flatten(
      typeof button.props.style === 'function' ? button.props.style({ pressed: false }) : button.props.style,
    );
    expect(style.minHeight).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
    expect(style).toMatchObject({ backgroundColor: colors.primary, borderRadius: 8 });
    expect(StyleSheet.flatten(screen.getByText('Pose a Dilemma').props.style)).toMatchObject({
      color: colors.onPrimary,
    });

    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('disabled does not fire onPress', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton label="Pose a Dilemma" onPress={onPress} disabled />);
    await fireEvent.press(screen.getByRole('button', { name: 'Pose a Dilemma' }));
    expect(onPress).not.toHaveBeenCalled();
  });
});
