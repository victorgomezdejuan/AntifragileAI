import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import { TAB_ORDER, TAB_TITLES } from '@/navigation/tabs';

// Los botones de la barra inferior exponen la etiqueta accesible "<Título>, tab, N of 4".
const tabButton = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, tab,`) });

describe('navegación de pestañas', () => {
  it('define las cuatro pestañas en el orden de DESIGN.md', () => {
    expect(TAB_ORDER.map((route) => TAB_TITLES[route])).toEqual([
      'Intake',
      'Activas',
      'Revisión',
      'Calibración',
    ]);
  });

  it('muestra las cuatro pestañas en orden con Intake seleccionada por defecto', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    ['Intake', 'Activas', 'Revisión', 'Calibración'].forEach((title, i) => {
      expect(screen.getByRole('button', { name: `${title}, tab, ${i + 1} of 4` })).toBeTruthy();
    });

    expect(screen).toHavePathname('/');
    expect(tabButton('Intake')).toBeSelected();
    expect(screen.getByRole('header', { name: 'Intake' })).toBeTruthy();
  });

  it.each([
    ['/activas', 'Activas'],
    ['/revision', 'Revisión'],
    ['/calibracion', 'Calibración'],
    ['/', 'Intake'],
  ])('al pulsar la pestaña %s se muestra su pantalla "%s"', async (pathname, title) => {
    await renderRouter('./app', { initialUrl: pathname === '/' ? '/calibracion' : '/' });

    await fireEvent.press(tabButton(title));

    expect(screen).toHavePathname(pathname);
    expect(tabButton(title)).toBeSelected();
    expect(screen.getByRole('header', { name: title })).toBeTruthy();
  });
});
