import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { Card, Chip, PrimaryButton } from '@/components/ui';
import { colors, components, MIN_TOUCH_TARGET, semantic, typography, withAlpha } from '@/theme';

const flat = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);

describe('Card', () => {
  it('usa surface-container, borde hairline y radio 16', async () => {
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
  ] as const)('tono %s: relleno al 12 %%, borde al 25 %% y texto en el color del tono', async (tone, color) => {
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
  it('tiene rol button, alto >= 44, colores primarios y dispara onPress', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton label="Plantear un Dilema" onPress={onPress} testID="btn" />);

    const button = screen.getByRole('button', { name: 'Plantear un Dilema' });
    const style = StyleSheet.flatten(
      typeof button.props.style === 'function' ? button.props.style({ pressed: false }) : button.props.style,
    );
    expect(style.minHeight).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
    expect(style).toMatchObject({ backgroundColor: colors.primary, borderRadius: 8 });
    expect(StyleSheet.flatten(screen.getByText('Plantear un Dilema').props.style)).toMatchObject({
      color: colors.onPrimary,
    });

    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('deshabilitado no dispara onPress', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton label="Plantear un Dilema" onPress={onPress} disabled />);
    await fireEvent.press(screen.getByRole('button', { name: 'Plantear un Dilema' }));
    expect(onPress).not.toHaveBeenCalled();
  });
});
