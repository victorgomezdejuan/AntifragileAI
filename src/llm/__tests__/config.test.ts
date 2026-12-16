import { getExplanationEndpoint, getExtractionEndpoint } from '@/llm';

describe('getExtractionEndpoint (expo.extra.extractionEndpoint)', () => {
  it('not configured in app.json today: null', () => {
    expect(getExtractionEndpoint()).toBeNull();
  });

  it('returns the trimmed URL if it is a non-empty string', () => {
    expect(getExtractionEndpoint({ extractionEndpoint: ' https://proxy.example.test/extract ' })).toBe(
      'https://proxy.example.test/extract',
    );
  });

  it.each([undefined, null, 'x', {}, { extractionEndpoint: '' }, { extractionEndpoint: '   ' }, { extractionEndpoint: 42 }])(
    'no usable value (%p): null',
    (extra) => {
      expect(getExtractionEndpoint(extra)).toBeNull();
    },
  );
});

describe('getExplanationEndpoint (expo.extra.explanationEndpoint)', () => {
  it('not configured in app.json today: null', () => {
    expect(getExplanationEndpoint()).toBeNull();
  });

  it('returns the trimmed URL if it is a non-empty string; it is not derived from the extraction one', () => {
    expect(getExplanationEndpoint({ explanationEndpoint: ' https://proxy.example.test/explain ' })).toBe(
      'https://proxy.example.test/explain',
    );
    expect(getExplanationEndpoint({ extractionEndpoint: 'https://proxy.example.test/extract' })).toBeNull();
  });

  it.each([undefined, null, 'x', {}, { explanationEndpoint: '' }, { explanationEndpoint: '   ' }, { explanationEndpoint: 42 }])(
    'no usable value (%p): null',
    (extra) => {
      expect(getExplanationEndpoint(extra)).toBeNull();
    },
  );
});
