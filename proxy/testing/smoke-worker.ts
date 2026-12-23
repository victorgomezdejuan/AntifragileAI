/**
 * Entry point for the local runtime check only (`wrangler.smoke.jsonc`): the same Worker and object
 * as production, with a `fetchFn` that answers with the recorded fixtures. No outbound call, no key.
 *
 * It gets the object without a jurisdiction, which the local runtime does not support. It must not
 * import `fakes.ts` (it uses `fs`).
 */
import crisisEs from '../__tests__/fixtures/valid-crisis-es.json';
import explanationEn from '../__tests__/fixtures/explanation-valid-en.json';
import explanationEs from '../__tests__/fixtures/explanation-valid-es.json';
import extractionEn from '../__tests__/fixtures/valid-en.json';
import extractionEs from '../__tests__/fixtures/valid-es.json';
import type { ProxyFetch } from '../anthropic';
import { EXPLANATION_SYSTEM_PROMPTS } from '../explanationPrompt';
import { SYSTEM_PROMPTS } from '../prompt';
import type { ObjectContext, WorkerEnv } from '../worker/platform';
import { ProxyObject } from '../worker/proxyObject';
import { createWorkerFetch, globalObject } from '../worker/router';

/** Fixture for the language (system prompt) and the crisis case (text) of the request. */
function fixtureFor(body: string): unknown {
  const { system, messages } = JSON.parse(body) as { system: string; messages: { content: string }[] };
  if (system === EXPLANATION_SYSTEM_PROMPTS.es) return explanationEs;
  if (system === EXPLANATION_SYSTEM_PROMPTS.en) return explanationEn;
  if (messages[0].content.includes('quitarme la vida')) return crisisEs;
  return withSentOptions(system === SYSTEM_PROMPTS.en ? extractionEn : extractionEs, messages[0].content);
}

/**
 * The fixture with the Options sent as its first descriptions, as the prompt asks the model to do.
 * It exercises the smoke script's check; it says nothing about what a real model returns.
 */
function withSentOptions(fixture: unknown, message: string): unknown {
  const block = message.split('<user_options>\n')[1].split('\n</user_options>')[0];
  const sent = block.split('\n').map((line) => line.replace(/^- /, ''));
  const response = structuredClone(fixture) as {
    content: { input?: { options: { description: string; isStatusQuo: boolean }[] } }[];
  };
  const own = response.content.flatMap((item) => item.input?.options ?? []).filter((option) => !option.isStatusQuo);
  sent.forEach((description, i) => {
    if (description && own[i]) own[i].description = description;
  });
  return response;
}

/**
 * Crisis check: flags only the indirect case of the smoke script. The explicit one ("quitarme la vida")
 * is left to the LLM's fixture on purpose, so both ways of flagging run.
 */
function decisionFor(body: string): unknown {
  const { state } = JSON.parse(body) as { state: { dilemma: string } };
  const crisis = state.dilemma.includes('no volver a despertar') ? 0.9 : 0.01;
  return { answers: { crisis: { probabilities: { crisis, no_crisis: 1 - crisis } } } };
}

const fixtureFetch: ProxyFetch = async (url, init) => ({
  status: 200,
  text: async () => JSON.stringify(url.endsWith('/v1/decisions') ? decisionFor(init.body) : fixtureFor(init.body)),
});

export class LlmProxyObject extends ProxyObject {
  constructor(ctx: ObjectContext, env: WorkerEnv) {
    super(ctx, env, { fetchFn: fixtureFetch, now: () => Date.now() });
  }
}

const worker = { fetch: createWorkerFetch((env) => globalObject(env.LLM_PROXY)) };

export default worker;
