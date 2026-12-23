import type ExpoConstants from 'expo-constants';

import {
  createExplainEvaluation,
  createExtractDilemma,
  getExplanationEndpoint,
  getExtractionEndpoint,
  getTokenEndpoint,
  type ExplanationRequest,
} from '@/llm';

// llm-proxy-deployment, D9 (`jest.setup.ts`): even if the platform config carried the deployed URLs,
// the default gateways of any test would not see them.
describe('tests never reach the deployed proxy', () => {
  it('with the three URLs in the platform config, the default gateways stay not_configured without fetch', async () => {
    const actual = jest.requireActual<{ default: typeof ExpoConstants }>('expo-constants').default;
    const config = actual.expoConfig as { extra?: Record<string, unknown> };
    const previous = config.extra;
    config.extra = {
      extractionEndpoint: 'https://proxy.example.test/v1/extract',
      explanationEndpoint: 'https://proxy.example.test/v1/explain',
      tokenEndpoint: 'https://proxy.example.test/v1/token',
      other: 'kept',
    };
    try {
      const visible = jest.requireMock<{ default: typeof ExpoConstants }>('expo-constants').default;
      expect(visible.expoConfig?.extra).toEqual({ other: 'kept' });
      const fetchFn = jest.fn();
      const text = 'Un Dilema';
      await expect(createExtractDilemma({ fetchFn })({ language: 'es', text })).resolves.toEqual({
        ok: false,
        code: 'not_configured',
      });
      const request = { language: 'es', text, options: [], items: [] } as ExplanationRequest;
      await expect(createExplainEvaluation({ fetchFn })(request)).resolves.toEqual({ ok: false, code: 'not_configured' });
      expect(fetchFn).not.toHaveBeenCalled();
    } finally {
      config.extra = previous;
    }
  });
});

describe('getExtractionEndpoint (expo.extra.extractionEndpoint)', () => {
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

describe('getTokenEndpoint (expo.extra.tokenEndpoint)', () => {
  it('returns the trimmed URL if it is a non-empty string; it is not derived from the others', () => {
    expect(getTokenEndpoint({ tokenEndpoint: ' https://proxy.example.test/v1/token ' })).toBe(
      'https://proxy.example.test/v1/token',
    );
    expect(getTokenEndpoint({ extractionEndpoint: 'https://proxy.example.test/v1/extract' })).toBeNull();
    expect(getTokenEndpoint({ tokenEndpoint: '  ' })).toBeNull();
  });
});
