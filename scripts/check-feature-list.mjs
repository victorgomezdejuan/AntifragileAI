// Comprueba la integridad de feature_list.json (fuente de verdad del estado de las features).
// Lo ejecuta init.sh antes del gate. Sin dependencias: solo Node.
// Uso: node scripts/check-feature-list.mjs [ruta]   (por defecto ./feature_list.json)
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
// evidence_file es relativo a la raíz del repo (no a la copia de la lista que se compruebe).
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

let features;
try {
  features = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  console.error(`ERROR: ${file} no es JSON válido: ${error.message}`);
  process.exit(1);
}

if (!Array.isArray(features)) {
  console.error(`ERROR: ${file} debe ser un array de features.`);
  process.exit(1);
}

const byId = new Map();
features.forEach((feature, index) => {
  const where = feature?.id ? `"${feature.id}"` : `#${index}`;
  for (const [field, type] of Object.entries(REQUIRED)) {
    const value = feature?.[field];
    const ok = type === 'array' ? Array.isArray(value) : typeof value === type && value.length > 0;
    if (!ok) errors.push(`${where}: falta "${field}" o no es ${type === 'array' ? 'un array' : 'un texto no vacío'}`);
  }
  if (typeof feature?.id !== 'string') return;
  if (byId.has(feature.id)) errors.push(`${where}: id duplicado`);
  byId.set(feature.id, feature);
  if (!STATUSES.includes(feature.status)) {
    errors.push(`${where}: status "${feature.status}" no es uno de ${STATUSES.join(', ')}`);
  }
  if (Array.isArray(feature.verification) && feature.verification.length === 0) {
    errors.push(`${where}: "verification" está vacío`);
  }
  if (['passing', 'accepted'].includes(feature.status) && Array.isArray(feature.evidence) && feature.evidence.length === 0) {
    errors.push(`${where}: está "${feature.status}" sin evidencia`);
  }
  if ('evidence_file' in feature) {
    const evidenceFile = feature.evidence_file;
    if (typeof evidenceFile !== 'string' || !existsSync(resolve(repoRoot, evidenceFile))) {
      errors.push(`${where}: "evidence_file" apunta a un fichero que no existe (${evidenceFile})`);
    }
    if (feature.status !== 'accepted') {
      errors.push(`${where}: solo una feature accepted puede tener "evidence_file" (la evidencia en curso va en "evidence")`);
    }
  } else if (feature.status === 'accepted') {
    errors.push(
      `${where}: está "accepted" sin "evidence_file"; archiva su evidencia en docs/evidence/${feature.id}/evidence.md (feature-flow, "Commit On Acceptance")`,
    );
  }
});

for (const feature of byId.values()) {
  for (const dep of Array.isArray(feature.depends_on) ? feature.depends_on : []) {
    const target = byId.get(dep);
    if (!target) {
      errors.push(`"${feature.id}": depende de "${dep}", que no existe`);
    } else if (dep === feature.id) {
      errors.push(`"${feature.id}": depende de sí misma`);
    } else if (['in_progress', 'passing', 'accepted'].includes(feature.status) && target.status !== 'accepted') {
      errors.push(`"${feature.id}" está "${feature.status}" pero su dependencia "${dep}" está "${target.status}" (debe estar accepted)`);
    }
  }
}

// Ciclos en depends_on (DFS con colores).
const color = new Map();
const visit = (id, path) => {
  color.set(id, 'grey');
  for (const dep of byId.get(id)?.depends_on ?? []) {
    if (!byId.has(dep)) continue;
    if (color.get(dep) === 'grey') errors.push(`ciclo de dependencias: ${[...path, id, dep].join(' -> ')}`);
    else if (!color.has(dep)) visit(dep, [...path, id]);
  }
  color.set(id, 'black');
};
for (const id of byId.keys()) if (!color.has(id)) visit(id, []);

const inProgress = [...byId.values()].filter((feature) => feature.status === 'in_progress');
if (inProgress.length > 1) {
  errors.push(`hay ${inProgress.length} features in_progress (${inProgress.map((f) => f.id).join(', ')}); el máximo es 1`);
}

if (errors.length > 0) {
  console.error(`ERROR: feature_list.json tiene ${errors.length} problema(s):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

const counts = STATUSES.map((status) => `${status} ${[...byId.values()].filter((f) => f.status === status).length}`);
console.log(`OK feature_list.json: ${byId.size} features (${counts.join(', ')}).`);
