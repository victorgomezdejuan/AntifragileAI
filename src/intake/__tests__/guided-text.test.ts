import { composeGuidedText, emptyGuidedText, parseGuidedText, type GuidedHeadings } from '../guidedText';

const H: GuidedHeadings = { downside: 'Wrong:', upside: 'Gain:', wayBack: 'Back:', others: 'Who:' };

describe('guided Dilemma text', () => {
  it('only the situation is stored as is', () => {
    expect(composeGuidedText({ ...emptyGuidedText(), situation: 'Move?' }, H)).toBe('Move?');
  });

  it('filled sections follow the situation under their heading, and are split back', () => {
    const guided = { ...emptyGuidedText(), situation: 'Move?\n\nBy June.', downside: 'Savings', others: 'Partner\nBoss' };
    const text = composeGuidedText(guided, H);
    expect(text).toBe('Move?\n\nBy June.\n\nWrong:\nSavings\n\nWho:\nPartner\nBoss');
    expect(parseGuidedText(text, H)).toEqual(guided);
  });

  it.each([
    ['text from before the guided form', 'Move?\n\nMaybe.'],
    ['a heading without content', 'Move?\n\nWrong:\n'],
    ['a different spacing', 'Move?\nWrong:\nSavings'],
    ['headings of another language', 'Move?\n\nMal:\nAhorros'],
  ])('%s stays whole in the situation', (_name, text) => {
    expect(parseGuidedText(text, H)).toEqual({ ...emptyGuidedText(), situation: text });
  });
});
