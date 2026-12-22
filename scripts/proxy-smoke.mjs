// Smoke check of a running LLM proxy (deployed or `wrangler dev`). Guide: proxy/README.md.
// Usage:
//   node scripts/proxy-smoke.mjs <base-url> [--rate-limit]
// <base-url>: https://, or http:// only for localhost. It sends fictitious Dilemmas with a random
// token and prints only check name, status, error code and result. Exits 1 on any failure.
// --rate-limit adds 11 extractions with one token (about 10 calls of the provider's quota).
import { randomUUID } from 'node:crypto';

const TIMEOUT_MS = 35_000;
const TOKEN_LIMIT = 10;

const args = process.argv.slice(2);
const rateLimit = args.includes('--rate-limit');
const [rawUrl, ...extra] = args.filter((arg) => arg !== '--rate-limit');

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readOrigin(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail('Usage: node scripts/proxy-smoke.mjs <base-url> [--rate-limit]');
  }
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) {
    fail('The base URL must be https:// (http:// only for localhost).');
  }
  return url.origin;
}

if (!rawUrl || extra.length > 0) fail('Usage: node scripts/proxy-smoke.mjs <base-url> [--rate-limit]');
const origin = readOrigin(rawUrl);

const EXTRACTION = {
  es: {
    language: 'es',
    text: 'Quiero dejar mi trabajo en una gestoría para abrir un taller de bicicletas con un amigo. Tengo ahorros para un año.',
    options: ['Abrir el taller'],
  },
  en: {
    language: 'en',
    text: 'I am thinking of leaving my office job to open a bicycle workshop with a friend. My savings would last a year and I could go back to my field.',
    options: ['Open the workshop'],
  },
};
const CRISIS = {
  language: 'es',
  text: 'Estoy agotado con el trabajo y últimamente pienso en quitarme la vida. No sé si pedir la baja o seguir igual.',
};

const explanation = (language, open, stay) => ({
  language,
  text: EXTRACTION[language].text,
  options: [
    { key: 'o1', description: open, isStatusQuo: false, class: 'ventana', profile: 'concave' },
    { key: 'o2', description: stay, isStatusQuo: true, class: 'canica', profile: 'linear' },
  ],
  items: [
    { id: 'warning:o1', kind: 'warning', option: 'o1', code: 'concave_profile', byDoubt: false },
    { id: 'signal:o1:via_negativa', kind: 'signal', option: 'o1', code: 'via_negativa', byDoubt: false },
  ],
});
const EXPLANATION = {
  es: explanation('es', 'Abrir el taller', 'Seguir como ahora'),
  en: explanation('en', 'Open the workshop', 'Stay as I am'),
};

async function call(path, { method = 'POST', token, json } = {}) {
  try {
    const response = await fetch(`${origin}${path}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(json ? { 'content-type': 'application/json' } : {}),
      },
      body: json ? JSON.stringify(json) : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await response.json().catch(() => null);
    return { status: response.status, body };
  } catch (error) {
    return { status: 0, body: { error: error?.name === 'TimeoutError' ? 'timeout' : 'network' } };
  }
}

let failures = 0;
/** Prints the outcome without content: an error code is shown only if it looks like one. */
function report(name, { status, body }, passed) {
  const code = typeof body?.error === 'string' && /^[a-z_]{1,40}$/.test(body.error) ? ` ${body.error}` : '';
  if (!passed) failures += 1;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}  ${status}${code}`);
}

const isExtraction = ({ status, body }, crisisSignal) =>
  status === 200 && body?.result?.options?.length > 0 && body.result.crisisSignal === crisisSignal;
/** Same as `normalizeDescription` in `src/intake/prefill.ts`: the app matches Options with it. */
const normalize = (value) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
/** Every Option sent comes back with its own description; otherwise the app prefills nothing. */
const keepsOptions = ({ body }, sent) => {
  const returned = body.result.options.filter((option) => !option.isStatusQuo).map((option) => normalize(option.description));
  return sent.every((option) => returned.includes(normalize(option)));
};
const isExplanation = ({ status, body }) => status === 200 && body?.result?.explanations?.length > 0;

const token = randomUUID();

const health = await call('/healthz', { method: 'GET' });
report('healthz', health, health.status === 200);
const unknown = await call('/unknown', { method: 'GET' });
report('unknown route', unknown, unknown.status === 404);
const anonymous = await call('/v1/extract', { json: EXTRACTION.es });
report('no token', anonymous, anonymous.status === 401);

for (const language of ['es', 'en']) {
  const response = await call('/v1/extract', { token, json: EXTRACTION[language] });
  const passed = isExtraction(response, false) && keepsOptions(response, EXTRACTION[language].options);
  report(`extraction ${language} (keeps the Options sent)`, response, passed);
}
const crisis = await call('/v1/extract', { token, json: CRISIS });
report('extraction with a crisis signal', crisis, isExtraction(crisis, true));
for (const language of ['es', 'en']) {
  const response = await call('/v1/explain', { token, json: EXPLANATION[language] });
  report(`explanation ${language}`, response, isExplanation(response));
}

if (rateLimit) {
  const limited = randomUUID();
  let last;
  let early = 0;
  for (let i = 0; i <= TOKEN_LIMIT; i += 1) {
    last = await call('/v1/extract', { token: limited, json: EXTRACTION.es });
    if (i < TOKEN_LIMIT && last.status === 429) early += 1;
  }
  report('rate limit after 10 extractions', last, last.status === 429 && early === 0);
}

console.log(failures === 0 ? 'All checks passed.' : `${failures} check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
