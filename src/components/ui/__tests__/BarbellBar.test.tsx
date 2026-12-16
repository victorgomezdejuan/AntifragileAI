// decision-barbell-structure (D8): template Barbell bar. Two 9:1 segments (neutral and
// emerald), text legend and accessible label; no coral and no computed figures.
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { BarbellBar, BARBELL_TEMPLATE } from '@/components/ui';
import { i18n } from '@/i18n';
import { colors, semantic } from '@/theme';

async function renderBar() {
  await render(
    <BarbellBar
      accessibilityLabel={i18n.t('commit.barbell.bar.a11y')}
      safeLabel={i18n.t('commit.barbell.bar.safeLegend')}
      betLabel={i18n.t('commit.barbell.bar.betLegend')}
      testID="bar"
    />,
  );
}

describe('BarbellBar', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('es');
  });

  it('two segments in the 9:1 template proportion, neutral and emerald (no coral)', async () => {
    await renderBar();
    expect(BARBELL_TEMPLATE).toEqual({ safe: 9, bet: 1 });
    const safe = StyleSheet.flatten(screen.getByTestId('bar-safe').props.style);
    const bet = StyleSheet.flatten(screen.getByTestId('bar-bet').props.style);
    expect(safe).toMatchObject({ flex: 9, backgroundColor: colors.outline });
    expect(bet).toMatchObject({ flex: 1, backgroundColor: semantic.convex });
    expect([safe.backgroundColor, bet.backgroundColor]).not.toContain(semantic.ruin);
  });

  it('is a single accessible element with translated label and text legend (ES)', async () => {
    await renderBar();
    const bar = screen.getByTestId('bar');
    expect(bar.props.accessible).toBe(true);
    expect(bar.props.accessibilityLabel).toBe(
      'Barra Barbell: una parte segura grande y una apuesta convexa pequeña, en proporción de plantilla 90 a 10',
    );
    expect(screen.getByText('Parte segura ~90')).toBeTruthy();
    expect(screen.getByText('Apuesta convexa ~10')).toBeTruthy();
  });

  it('in English the label and legend are in English', async () => {
    await i18n.changeLanguage('en');
    await renderBar();
    expect(screen.getByTestId('bar').props.accessibilityLabel).toMatch(/^Barbell bar: a large safe part/);
    expect(screen.getByText('Safe part ~90')).toBeTruthy();
    expect(screen.getByText('Convex bet ~10')).toBeTruthy();
  });

  it('the commit.barbell.* copy has no "%" in any language (90/10 is a template, not a probability)', () => {
    for (const lng of ['es', 'en']) {
      const bundle = i18n.getResourceBundle(lng, 'translation') as { commit: { barbell: unknown; done: { barbell: string } } };
      const texts = JSON.stringify([bundle.commit.barbell, bundle.commit.done.barbell]);
      expect(texts).not.toContain('%');
    }
  });
});
