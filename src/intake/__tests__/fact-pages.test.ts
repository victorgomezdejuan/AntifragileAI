import { applicablePages, FACT_PAGES, firstPendingPage } from '../factPages';
import { emptyAnswers, FACT_FIELDS } from '../facts';

describe('steps of the Facts form', () => {
  it('every question is in exactly one step', () => {
    expect(FACT_PAGES.flatMap(({ fields }) => [...fields] as string[]).sort()).toEqual([...FACT_FIELDS].sort());
  });

  it('a step without applicable questions is not shown', () => {
    expect(applicablePages(emptyAnswers()).map(({ key }) => key)).not.toContain('surprises');
    const bounded = { ...emptyAnswers(), ruinRisk: false, lMaxBoundedness: 'bounded', lMaxMagnitude: 'low' } as const;
    expect(applicablePages(bounded).find(({ key }) => key === 'surprises')?.fields).toEqual(['harmAccelerates']);
  });

  it('the first pending step follows the order of the form', () => {
    expect(firstPendingPage(emptyAnswers())).toBe('wayBack');
    expect(firstPendingPage({ ...emptyAnswers(), reversibility: 'no' })).toBe('ruin');
    expect(firstPendingPage({ ...emptyAnswers(), reversibility: 'yes' })).toBe('wayBack');
  });
});
