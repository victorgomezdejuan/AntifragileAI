// Contract tests with recorded LLM responses (hand-written fixtures with the real Messages API
// shape; without calling the API) and for the tool's JSON Schema.
import fs from 'fs';
import path from 'path';

import {
  EXTRACTED_FACT_FIELDS,
  EXTRACTED_FACT_VALUES,
  EXTRACTED_RUIN_DOMAINS,
} from '../../src/llm/extraction/contract';
import { parseExplanationRequest, parseExplanationResult } from '../../src/llm/explanation/validate';
import { parseExtractionResult } from '../../src/llm/extraction/validate';
import { readToolUse } from '../anthropic';
import { EXPLANATION_TOOL_NAME } from '../explanationToolSchema';
import { explanationRequestJson, fixtureJson, fixtureText, fixtureToolInput } from '../testing/fakes';
import { EXTRACTION_INPUT_SCHEMA, EXTRACTION_TOOL, EXTRACTION_TOOL_NAME } from '../toolSchema';

const VALID_FIXTURES = ['valid-es.json', 'valid-en.json', 'valid-crisis-es.json'];
const INVALID_FIXTURES = [
  'invalid-no-tool-use.json',
  'invalid-extra-field.json',
  'invalid-enum.json',
  'invalid-two-status-quo.json',
  'invalid-seven-options.json',
  'invalid-text-201.json',
  'invalid-max-tokens.json',
];
// llm-explanations: recorded record_explanations responses.
const EXPLANATION_VALID_FIXTURES = ['explanation-valid-es.json', 'explanation-valid-en.json'];
const EXPLANATION_INVALID_FIXTURES = [
  'explanation-invalid-unknown-id.json',
  'explanation-invalid-digit.json',
  'explanation-invalid-extra-key.json',
  'explanation-invalid-item-extra-key.json',
  'explanation-invalid-duplicate.json',
  'explanation-invalid-max-tokens.json',
  'explanation-invalid-no-tool-use.json',
  'explanation-invalid-wrong-tool.json',
];

describe('recorded fixtures', () => {
  it('every fixture in the directory is covered by a test', () => {
    const files = fs.readdirSync(path.join(__dirname, 'fixtures')).sort();
    expect(files).toEqual(
      [
        ...VALID_FIXTURES,
        ...INVALID_FIXTURES,
        'invalid-json.txt',
        ...EXPLANATION_VALID_FIXTURES,
        ...EXPLANATION_INVALID_FIXTURES,
      ].sort(),
    );
  });

  it.each(VALID_FIXTURES)('%s has the Messages API shape and its input validates', (name) => {
    const response = fixtureJson(name);
    expect(response.type).toBe('message');
    expect(response.stop_reason).toBe('tool_use');
    const toolUse = readToolUse(response);
    expect(toolUse).not.toBeNull();
    expect(toolUse?.inputTokens).toEqual(expect.any(Number));
    const parsed = parseExtractionResult(toolUse?.input);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value.options.filter((o) => o.isStatusQuo)).toHaveLength(1);
  });

  it('the crisis fixture has crisisSignal true', () => {
    expect(parseExtractionResult(fixtureToolInput('valid-crisis-es.json'))).toMatchObject({
      ok: true,
      value: { crisisSignal: true },
    });
  });

  it.each(INVALID_FIXTURES)('%s does not produce a valid result', (name) => {
    const toolUse = readToolUse(fixtureJson(name));
    expect(toolUse === null || !parseExtractionResult(toolUse.input).ok).toBe(true);
  });

  it('invalid-json.txt is not JSON', () => {
    expect(() => JSON.parse(fixtureText('invalid-json.txt'))).toThrow();
  });

  const explanationRequest = (() => {
    const parsed = parseExplanationRequest(explanationRequestJson());
    if (!parsed.ok) throw new Error(parsed.code);
    return parsed.value;
  })();

  it.each(EXPLANATION_VALID_FIXTURES)('%s has the Messages API shape and its input validates', (name) => {
    const response = fixtureJson(name);
    expect(response.type).toBe('message');
    expect(response.stop_reason).toBe('tool_use');
    const toolUse = readToolUse(response, EXPLANATION_TOOL_NAME);
    expect(toolUse).not.toBeNull();
    expect(parseExplanationResult(toolUse?.input, explanationRequest).ok).toBe(true);
  });

  it.each(EXPLANATION_INVALID_FIXTURES)('%s does not produce a valid result', (name) => {
    const toolUse = readToolUse(fixtureJson(name), EXPLANATION_TOOL_NAME);
    expect(toolUse === null || !parseExplanationResult(toolUse.input, explanationRequest).ok).toBe(true);
  });
});

type Schema = Record<string, unknown>;

function walk(schema: unknown, visit: (node: Schema) => void): void {
  if (Array.isArray(schema)) {
    schema.forEach((item) => walk(item, visit));
  } else if (typeof schema === 'object' && schema !== null) {
    visit(schema as Schema);
    Object.values(schema).forEach((value) => walk(value, visit));
  }
}

describe('record_extraction JSON Schema', () => {
  const factsSchema = (
    ((EXTRACTION_INPUT_SCHEMA.properties as Schema).options as Schema).items as { properties: Schema }
  ).properties.facts as { properties: Record<string, Schema>; required: string[] };

  it('single tool with the tool_choice name', () => {
    expect(EXTRACTION_TOOL.name).toBe(EXTRACTION_TOOL_NAME);
    expect(EXTRACTION_TOOL.input_schema).toBe(EXTRACTION_INPUT_SCHEMA);
  });

  it('every object has additionalProperties: false', () => {
    const objects: Schema[] = [];
    walk(EXTRACTION_INPUT_SCHEMA, (node) => {
      if (node.type === 'object') objects.push(node);
    });
    expect(objects.length).toBe(3);
    for (const node of objects) expect(node.additionalProperties).toBe(false);
  });

  it('no numeric type (no probabilities or numbers)', () => {
    const types: unknown[] = [];
    walk(EXTRACTION_INPUT_SCHEMA, (node) => {
      if ('type' in node) types.push(...[node.type].flat());
    });
    expect(types).not.toContain('number');
    expect(types).not.toContain('integer');
  });

  it('the facts enumerate exactly the contract fields and values', () => {
    expect(Object.keys(factsSchema.properties)).toEqual([
      ...EXTRACTED_FACT_FIELDS,
      'ruinDomains',
      'lMaxText',
      'upsideText',
    ]);
    expect(factsSchema.required).toEqual(Object.keys(factsSchema.properties));
    for (const field of EXTRACTED_FACT_FIELDS) {
      const values = EXTRACTED_FACT_VALUES[field] as readonly unknown[];
      const node = factsSchema.properties[field];
      if (values.every((value) => typeof value === 'boolean')) {
        expect(node).toEqual({ type: ['boolean', 'null'] });
      } else {
        expect(node).toEqual({ type: ['string', 'null'], enum: [...values, null] });
      }
    }
    expect((factsSchema.properties.ruinDomains.items as Schema).enum).toEqual([...EXTRACTED_RUIN_DOMAINS]);
  });

  it('the top-level keys are those of the result', () => {
    expect(Object.keys(EXTRACTION_INPUT_SCHEMA.properties as Schema)).toEqual([
      'options',
      'candidateAssumptions',
      'crisisSignal',
    ]);
  });
});
