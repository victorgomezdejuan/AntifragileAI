/// <reference types="node" />
// Guard of the automatic deployment of the proxy (`.github/workflows/deploy-proxy.yml`): only from
// `main` with a green CI, with the Cloudflare secrets in a single step and no other credential.
import fs from 'fs';
import path from 'path';
import { parse } from 'yaml';

type Yaml = Record<string, any>;

const ROOT = path.resolve(__dirname, '../..');
const read = (...parts: string[]) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

const source = read('.github', 'workflows', 'deploy-proxy.yml');
const workflow = parse(source) as Yaml;
const job = workflow.jobs.deploy as Yaml;
const steps = job.steps as Yaml[];
const stepIndex = (name: string) => {
  const index = steps.findIndex((step) => step.name === name);
  if (index < 0) throw new Error(`deploy-proxy.yml has no "${name}" step`);
  return index;
};
const step = (name: string) => steps[stepIndex(name)];

describe('proxy deployment workflow (.github/workflows/deploy-proxy.yml)', () => {
  it('runs only after CI on main, or by hand', () => {
    expect(workflow.on).toEqual({
      workflow_run: { workflows: ['CI'], types: ['completed'], branches: ['main'] },
      workflow_dispatch: null,
    });
    expect((parse(read('.github', 'workflows', 'ci.yml')) as Yaml).name).toBe('CI');
  });

  it('requires main, a successful push run and its commit still being the newest', () => {
    const condition = String(job.if).replace(/\s+/g, ' ');
    expect(condition).toBe(
      "github.ref == 'refs/heads/main' && ( github.event_name == 'workflow_dispatch' || (" +
        " github.event.workflow_run.event == 'push' && github.event.workflow_run.conclusion == 'success' &&" +
        ' github.event.workflow_run.head_sha == github.sha ) )',
    );
  });

  it('a manual run requires a green CI before deploying', () => {
    const check = step('Require a green CI (manual run)');
    expect(check.if).toBe("github.event_name == 'workflow_dispatch'");
    expect(check.run).toContain('--workflow ci.yml');
    expect(check.run).toContain('--commit "$GITHUB_SHA" --status success');
    expect(stepIndex('Require a green CI (manual run)')).toBeLessThan(stepIndex('Deploy'));
  });

  it('only reads the repository and never interrupts a deployment', () => {
    expect(workflow.permissions).toEqual({ contents: 'read', actions: 'read' });
    expect(Object.keys(workflow.jobs)).toEqual(['deploy']);
    expect(job.permissions).toBeUndefined();
    expect(workflow.concurrency).toEqual({ group: 'deploy-proxy', 'cancel-in-progress': false });
  });

  it('gives the Cloudflare secrets to the deployment step only, and uses no other secret', () => {
    const secrets = source.match(/secrets\.\w+/g);
    expect(secrets).toEqual(['secrets.CLOUDFLARE_API_TOKEN', 'secrets.CLOUDFLARE_ACCOUNT_ID']);
    expect(step('Deploy').env).toEqual({
      CLOUDFLARE_API_TOKEN: '${{ secrets.CLOUDFLARE_API_TOKEN }}',
      CLOUDFLARE_ACCOUNT_ID: '${{ secrets.CLOUDFLARE_ACCOUNT_ID }}',
    });
  });

  it('deploys the production config with the version of Wrangler of the guide, then runs the smoke check', () => {
    const version = /wrangler@(\d+\.\d+\.\d+)/.exec(step('Deploy').run)?.[1];
    const documented = new Set([...read('proxy', 'README.md').matchAll(/wrangler@([\w.]+)/g)].map((match) => match[1]));
    expect([...documented]).toEqual([version]);
    expect(step('Deploy').run).toContain('deploy --config proxy/wrangler.jsonc');
    expect(step('Smoke check').run).toBe('node scripts/proxy-smoke.mjs "$PROXY_URL"');
    expect(stepIndex('Smoke check')).toBeGreaterThan(stepIndex('Deploy'));
    for (const name of ['Deploy', 'Smoke check']) {
      expect(step(name).if).toBe("steps.changes.outputs.deploy == 'true'");
      expect(step(name)['continue-on-error']).toBeUndefined();
    }
  });

  it('checks the proxy that the app uses', () => {
    const { extractionEndpoint } = JSON.parse(read('app.json')).expo.extra;
    expect(workflow.env.PROXY_URL).toBe(new URL(extractionEndpoint).origin);
  });

  it('looks for changes in every file that the bundle of the proxy imports', () => {
    const paths = /-- (.*?) ':\(exclude\)/.exec(step('Look for changes in the proxy').run)?.[1].split(' ') ?? [];
    const seen = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const imports = [...read(file).matchAll(/from '([^']+)'/g)].map((match) => match[1]);
      for (const target of imports.filter((name) => name.startsWith('.'))) {
        visit(path.posix.join(path.posix.dirname(file), `${target}.ts`));
      }
    };
    visit('proxy/worker/index.ts');
    expect(seen.size).toBeGreaterThan(20);
    const uncovered = [...seen].filter((file) => !paths.some((item) => file === item || file.startsWith(`${item}/`)));
    expect(uncovered).toEqual([]);
  });
});
