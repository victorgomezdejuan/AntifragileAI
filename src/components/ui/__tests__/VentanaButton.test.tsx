// commit-ventana-gate (D8): Ventana button. Confirms only with a long press (1.2 s from the token);
// a short press does not confirm; the accessible `activate` action opens the alternative confirmation.
import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { VentanaButton } from '@/components/ui';
import { components, MIN_TOUCH_TARGET } from '@/theme';

const handlers = () => ({ onConfirm: jest.fn(), onShortPress: jest.fn(), onAlternative: jest.fn() });

async function renderButton(props: ReturnType<typeof handlers>, disabled = false) {
  await render(
    <VentanaButton
      label="Hold to seal"
      accessibilityHint="Hint"
      alternativeLabel="Seal with confirmation"
      disabled={disabled}
      testID="ventana"
      {...props}
    />,
  );
  return screen.getByTestId('ventana');
}

describe('VentanaButton', () => {
  it('a 1.2 s press (token confirmMs) confirms; a 0.6 s one does not', async () => {
    expect(components.buttonVentana.confirmMs).toBe(1200);
    const props = handlers();
    const button = await renderButton(props);
    const user = userEvent.setup();
    await user.longPress(button, { duration: 600 });
    expect(props.onConfirm).not.toHaveBeenCalled();
    expect(props.onShortPress).toHaveBeenCalledTimes(1);
    await user.longPress(button, { duration: components.buttonVentana.confirmMs + 100 });
    expect(props.onConfirm).toHaveBeenCalledTimes(1);
    expect(props.onShortPress).toHaveBeenCalledTimes(1);
  });

  it('the longPress event calls onConfirm and nothing else', async () => {
    const props = handlers();
    const button = await renderButton(props);
    await fireEvent(button, 'longPress');
    expect(props.onConfirm).toHaveBeenCalledTimes(1);
    expect(props.onShortPress).not.toHaveBeenCalled();
    expect(props.onAlternative).not.toHaveBeenCalled();
  });

  it('a short press does not confirm: calls onShortPress', async () => {
    const props = handlers();
    const button = await renderButton(props);
    await fireEvent.press(button);
    expect(props.onShortPress).toHaveBeenCalledTimes(1);
    expect(props.onConfirm).not.toHaveBeenCalled();
  });

  it('is an accessible button with a hint and a labeled `activate` action that opens the alternative', async () => {
    const props = handlers();
    const button = await renderButton(props);
    expect(screen.getByRole('button', { name: 'Hold to seal' })).toBe(button);
    expect(button.props.accessibilityHint).toBe('Hint');
    expect(button.props.accessibilityActions).toEqual([{ name: 'activate', label: 'Seal with confirmation' }]);
    await fireEvent(button, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(props.onAlternative).toHaveBeenCalledTimes(1);
    expect(props.onConfirm).not.toHaveBeenCalled();
  });

  it('disabled calls nothing', async () => {
    const props = handlers();
    const button = await renderButton(props, true);
    expect(button).toBeDisabled();
    await fireEvent(button, 'longPress');
    await fireEvent.press(button);
    await fireEvent(button, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(props.onConfirm).not.toHaveBeenCalled();
    expect(props.onShortPress).not.toHaveBeenCalled();
    expect(props.onAlternative).not.toHaveBeenCalled();
  });

  it('uses the Ventana button tokens (surface background, coral border and text) and height >= 44', async () => {
    await renderButton(handlers());
    expect(StyleSheet.flatten(screen.getByTestId('ventana').props.style)).toMatchObject({
      backgroundColor: components.buttonVentana.backgroundColor,
      borderColor: components.buttonVentana.borderColor,
      borderRadius: components.buttonVentana.borderRadius,
      minHeight: MIN_TOUCH_TARGET,
    });
    expect(StyleSheet.flatten(screen.getByText('Hold to seal').props.style)).toMatchObject({
      color: components.buttonVentana.textColor,
    });
  });
});
