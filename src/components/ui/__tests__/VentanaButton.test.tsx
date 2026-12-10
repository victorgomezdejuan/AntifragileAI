// commit-ventana-gate (D8): Botón Ventana. Confirma solo con pulsación larga (1,2 s del token);
// la pulsación corta no confirma; la acción accesible `activate` abre la confirmación alternativa.
import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { VentanaButton } from '@/components/ui';
import { components, MIN_TOUCH_TARGET } from '@/theme';

const handlers = () => ({ onConfirm: jest.fn(), onShortPress: jest.fn(), onAlternative: jest.fn() });

async function renderButton(props: ReturnType<typeof handlers>, disabled = false) {
  await render(
    <VentanaButton
      label="Mantén pulsado para sellar"
      accessibilityHint="Pista"
      alternativeLabel="Sellar con confirmación"
      disabled={disabled}
      testID="ventana"
      {...props}
    />,
  );
  return screen.getByTestId('ventana');
}

describe('VentanaButton', () => {
  it('una pulsación de 1,2 s (confirmMs del token) confirma; una de 0,6 s no', async () => {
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

  it('el evento longPress llama onConfirm y nada más', async () => {
    const props = handlers();
    const button = await renderButton(props);
    await fireEvent(button, 'longPress');
    expect(props.onConfirm).toHaveBeenCalledTimes(1);
    expect(props.onShortPress).not.toHaveBeenCalled();
    expect(props.onAlternative).not.toHaveBeenCalled();
  });

  it('la pulsación corta no confirma: llama onShortPress', async () => {
    const props = handlers();
    const button = await renderButton(props);
    await fireEvent.press(button);
    expect(props.onShortPress).toHaveBeenCalledTimes(1);
    expect(props.onConfirm).not.toHaveBeenCalled();
  });

  it('es un botón accesible con pista y la acción `activate` etiquetada, que abre la alternativa', async () => {
    const props = handlers();
    const button = await renderButton(props);
    expect(screen.getByRole('button', { name: 'Mantén pulsado para sellar' })).toBe(button);
    expect(button.props.accessibilityHint).toBe('Pista');
    expect(button.props.accessibilityActions).toEqual([{ name: 'activate', label: 'Sellar con confirmación' }]);
    await fireEvent(button, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(props.onAlternative).toHaveBeenCalledTimes(1);
    expect(props.onConfirm).not.toHaveBeenCalled();
  });

  it('deshabilitado no llama a nada', async () => {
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

  it('usa los tokens del Botón Ventana (fondo surface, borde y texto coral) y alto >= 44', async () => {
    await renderButton(handlers());
    expect(StyleSheet.flatten(screen.getByTestId('ventana').props.style)).toMatchObject({
      backgroundColor: components.buttonVentana.backgroundColor,
      borderColor: components.buttonVentana.borderColor,
      borderRadius: components.buttonVentana.borderRadius,
      minHeight: MIN_TOUCH_TARGET,
    });
    expect(StyleSheet.flatten(screen.getByText('Mantén pulsado para sellar').props.style)).toMatchObject({
      color: components.buttonVentana.textColor,
    });
  });
});
