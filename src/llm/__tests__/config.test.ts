import { getExplanationEndpoint, getExtractionEndpoint } from '@/llm';

describe('getExtractionEndpoint (expo.extra.extractionEndpoint)', () => {
  it('hoy no está configurada en app.json: null', () => {
    expect(getExtractionEndpoint()).toBeNull();
  });

  it('devuelve la URL recortada si es una cadena no vacía', () => {
    expect(getExtractionEndpoint({ extractionEndpoint: ' https://proxy.example.test/extract ' })).toBe(
      'https://proxy.example.test/extract',
    );
  });

  it.each([undefined, null, 'x', {}, { extractionEndpoint: '' }, { extractionEndpoint: '   ' }, { extractionEndpoint: 42 }])(
    'sin valor utilizable (%p): null',
    (extra) => {
      expect(getExtractionEndpoint(extra)).toBeNull();
    },
  );
});

describe('getExplanationEndpoint (expo.extra.explanationEndpoint)', () => {
  it('hoy no está configurada en app.json: null', () => {
    expect(getExplanationEndpoint()).toBeNull();
  });

  it('devuelve la URL recortada si es una cadena no vacía; no se deriva de la de extracción', () => {
    expect(getExplanationEndpoint({ explanationEndpoint: ' https://proxy.example.test/explain ' })).toBe(
      'https://proxy.example.test/explain',
    );
    expect(getExplanationEndpoint({ extractionEndpoint: 'https://proxy.example.test/extract' })).toBeNull();
  });

  it.each([undefined, null, 'x', {}, { explanationEndpoint: '' }, { explanationEndpoint: '   ' }, { explanationEndpoint: 42 }])(
    'sin valor utilizable (%p): null',
    (extra) => {
      expect(getExplanationEndpoint(extra)).toBeNull();
    },
  );
});
