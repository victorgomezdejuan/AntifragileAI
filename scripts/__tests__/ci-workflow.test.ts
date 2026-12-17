/// <reference types="node" />
// CI gate parity guard (`ci-gate`): `.github/workflows/ci.yml` and `init.sh` run the same gate
// (feature list check, typed routes regeneration, typecheck, lint, test), in the same order,
// with the Node version taken only from `package.json` `engines.node` and without secrets.
import fs from 'fs';
import path from 'path';
import { parse } from 'yaml';

type Yaml = Record<string, any>;

const ROOT = path.resolve(__dirname, '../..');
const WORKFLOW_PATH = path.join(ROOT, '.github', 'workflows', 'ci.yml');
const INIT_PATH = path.join(ROOT, 'init.sh');

const TYPEGEN = 'npx expo customize tsconfig.json';
const ROUTER_TYPES = '.expo/types/router.d.ts';

// Gate commands in the required order (typed routes are regenerated and checked before typecheck).
const GATE_ORDER = [
  'node scripts/check-feature-list.mjs',
  TYPEGEN,
  `test -s ${ROUTER_TYPES}`,
  'npm run typecheck',
  'npm run lint',
  'npm test',
];

function readWorkflowSource(): string {
  return fs.readFileSync(WORKFLOW_PATH, 'utf8');
}

function readWorkflow(): Yaml {
  return parse(readWorkflowSource()) as Yaml;
}

function gateJob(workflow: Yaml): Yaml {
  const job = workflow.jobs?.gate;
  if (!job) throw new Error('ci.yml has no "gate" job');
  return job as Yaml;
}

function runCommands(job: Yaml): string[] {
  return (job.steps as Yaml[])
    .filter((step) => typeof step.run === 'string')
    .flatMap((step) => (step.run as string).split(/\r?\n/))
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

// Leading environment assignments (`CI=1 npx ...`) do not change the command being run.
function withoutEnvPrefix(line: string): string {
  return line.replace(/^(?:[A-Z_][A-Z0-9_]*=\S*\s+)+/, '');
}

function indexOfCommand(lines: string[], command: string): number {
  return lines
    .map(withoutEnvPrefix)
    .findIndex((line) => line === command || line.startsWith(`${command} `));
}

function expectInOrder(lines: string[], commands: string[]): void {
  const positions = commands.map((command) => ({ command, index: indexOfCommand(lines, command) }));
  for (const { command, index } of positions) {
    expect({ command, found: index >= 0 }).toEqual({ command, found: true });
  }
  for (let i = 1; i < positions.length; i += 1) {
    expect({
      before: positions[i - 1].command,
      after: positions[i].command,
      ordered: positions[i - 1].index < positions[i].index,
    }).toEqual({ before: positions[i - 1].command, after: positions[i].command, ordered: true });
  }
}

function initGateLines(): string[] {
  return fs
    .readFileSync(INIT_PATH, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#') && !line.startsWith('echo'));
}

describe('CI workflow (.github/workflows/ci.yml)', () => {
  it('exists', () => {
    expect(fs.existsSync(WORKFLOW_PATH)).toBe(true);
  });

  it('runs on pull requests to main and on pushes to main', () => {
    const on = readWorkflow().on as Yaml;
    expect(on?.pull_request?.branches).toEqual(['main']);
    expect(on?.push?.branches).toEqual(['main']);
  });

  it('has read-only contents permission and uses no secrets or pull_request_target', () => {
    const workflow = readWorkflow();
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(gateJob(workflow).permissions).toBeUndefined();
    const source = readWorkflowSource();
    expect(source).not.toMatch(/\bsecrets\./);
    expect(source).not.toMatch(/pull_request_target/);
  });

  it('runs one gate job on ubuntu-latest', () => {
    const workflow = readWorkflow();
    expect(Object.keys(workflow.jobs)).toEqual(['gate']);
    expect(gateJob(workflow)['runs-on']).toBe('ubuntu-latest');
  });

  it('takes the Node version only from package.json (engines.node)', () => {
    const steps = gateJob(readWorkflow()).steps as Yaml[];
    const setupNode = steps.filter(
      (step) => typeof step.uses === 'string' && step.uses.startsWith('actions/setup-node@'),
    );
    expect(setupNode).toHaveLength(1);
    expect(setupNode[0].with?.['node-version-file']).toBe('package.json');
    expect(setupNode[0].with?.['node-version']).toBeUndefined();
  });

  it('checks out and sets up Node before running any command', () => {
    const steps = gateJob(readWorkflow()).steps as Yaml[];
    const checkout = steps.findIndex((step) => String(step.uses ?? '').startsWith('actions/checkout@'));
    const setupNode = steps.findIndex((step) => String(step.uses ?? '').startsWith('actions/setup-node@'));
    const firstRun = steps.findIndex((step) => typeof step.run === 'string');
    expect(checkout).toBe(0);
    expect(setupNode).toBeGreaterThan(checkout);
    expect(firstRun).toBeGreaterThan(setupNode);
  });

  it('runs npm ci and then the gate in order, regenerating typed routes before typecheck', () => {
    const lines = runCommands(gateJob(readWorkflow()));
    expectInOrder(lines, ['npm ci', ...GATE_ORDER]);
  });

  it('fails if typed routes generation rewrites a tracked file', () => {
    const lines = runCommands(gateJob(readWorkflow()));
    const typesCheck = indexOfCommand(lines, `test -s ${ROUTER_TYPES}`);
    const gitDiff = indexOfCommand(lines, 'git diff --exit-code');
    const typecheck = indexOfCommand(lines, 'npm run typecheck');
    expect(gitDiff).toBeGreaterThan(typesCheck);
    expect(gitDiff).toBeLessThan(typecheck);
  });
});

describe('init.sh gate parity with CI', () => {
  it('runs the same gate commands in the same order (typed routes before typecheck)', () => {
    expectInOrder(initGateLines(), GATE_ORDER);
  });

  it('does not start long-running processes', () => {
    const lines = initGateLines();
    expect(lines.some((line) => /\bexpo start\b/.test(line))).toBe(false);
  });
});
