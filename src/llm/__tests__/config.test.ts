import { getExtractionEndpoint } from '@/llm';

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
