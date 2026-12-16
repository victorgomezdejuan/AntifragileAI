// Checks the integrity of feature_list.json (source of truth for feature status).
// Run by init.sh before the gate. No dependencies: Node only.
// Usage: node scripts/check-feature-list.mjs [path]   (defaults to ./feature_list.json)
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const STATUSES = ['not_started', 'in_progress', 'passing', 'accepted', 'blocked'];
const REQUIRED = {
  id: 'string',
  area: 'string',
  title: 'string',
  user_visible_behavior: 'string',
  depends_on: 'array',
  status: 'string',
  verification: 'array',
  evidence: 'array',
};

const file = resolve(process.argv[2] ?? 'feature_list.json');
const errors = [];
// evidence_file is relative to the repo root (not to the copy of the list being checked).
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

let features;
try {
  features = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  console.error(`ERROR: ${file} is not valid JSON: ${error.message}`);
  process.exit(1);
}

if (!Array.isArray(features)) {
  console.error(`ERROR: ${file} must be an array of features.`);
  process.exit(1);
}

const byId = new Map();
features.forEach((feature, index) => {
  const where = feature?.id ? `"${feature.id}"` : `#${index}`;
  for (const [field, type] of Object.entries(REQUIRED)) {
    const value = feature?.[field];
    const ok = type === 'array' ? Array.isArray(value) : typeof value === type && value.length > 0;
    if (!ok) errors.push(`${where}: "${field}" is missing or is not ${type === 'array' ? 'an array' : 'a non-empty string'}`);
  }
  if (typeof feature?.id !== 'string') return;
  if (byId.has(feature.id)) errors.push(`${where}: duplicate id`);
  byId.set(feature.id, feature);
  if (!STATUSES.includes(feature.status)) {
    errors.push(`${where}: status "${feature.status}" is not one of ${STATUSES.join(', ')}`);
  }
  if (Array.isArray(feature.verification) && feature.verification.length === 0) {
    errors.push(`${where}: "verification" is empty`);
  }
  if (['passing', 'accepted'].includes(feature.status) && Array.isArray(feature.evidence) && feature.evidence.length === 0) {
    errors.push(`${where}: is "${feature.status}" without evidence`);
  }
  if ('evidence_file' in feature) {
    const evidenceFile = feature.evidence_file;
    if (typeof evidenceFile !== 'string' || !existsSync(resolve(repoRoot, evidenceFile))) {
      errors.push(`${where}: "evidence_file" points to a file that does not exist (${evidenceFile})`);
    }
    if (feature.status !== 'accepted') {
      errors.push(`${where}: only an accepted feature can have "evidence_file" (in-progress evidence goes in "evidence")`);
    }
  } else if (feature.status === 'accepted') {
    errors.push(
      `${where}: is "accepted" without "evidence_file"; archive its evidence in docs/evidence/${feature.id}/evidence.md (feature-flow, "Commit On Acceptance")`,
    );
  }
});

for (const feature of byId.values()) {
  for (const dep of Array.isArray(feature.depends_on) ? feature.depends_on : []) {
    const target = byId.get(dep);
    if (!target) {
      errors.push(`"${feature.id}": depends on "${dep}", which does not exist`);
    } else if (dep === feature.id) {
      errors.push(`"${feature.id}": depends on itself`);
    } else if (['in_progress', 'passing', 'accepted'].includes(feature.status) && target.status !== 'accepted') {
      errors.push(`"${feature.id}" is "${feature.status}" but its dependency "${dep}" is "${target.status}" (must be accepted)`);
    }
  }
}

// Cycles in depends_on (coloured DFS).
const color = new Map();
const visit = (id, path) => {
  color.set(id, 'grey');
  for (const dep of byId.get(id)?.depends_on ?? []) {
    if (!byId.has(dep)) continue;
    if (color.get(dep) === 'grey') errors.push(`dependency cycle: ${[...path, id, dep].join(' -> ')}`);
    else if (!color.has(dep)) visit(dep, [...path, id]);
  }
  color.set(id, 'black');
};
for (const id of byId.keys()) if (!color.has(id)) visit(id, []);

const inProgress = [...byId.values()].filter((feature) => feature.status === 'in_progress');
if (inProgress.length > 1) {
  errors.push(`there are ${inProgress.length} in_progress features (${inProgress.map((f) => f.id).join(', ')}); the maximum is 1`);
}

if (errors.length > 0) {
  console.error(`ERROR: feature_list.json has ${errors.length} problem(s):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

const counts = STATUSES.map((status) => `${status} ${[...byId.values()].filter((f) => f.status === status).length}`);
console.log(`OK feature_list.json: ${byId.size} features (${counts.join(', ')}).`);
