// Consulta feature_list.json sin cargarlo entero en el contexto de un agente.
// Uso:
//   node scripts/features.mjs                resumen: recuento por estado, en curso y listas
//   node scripts/features.mjs ready          features sin terminar con todas sus dependencias accepted (orden de la lista)
//   node scripts/features.mjs next           la que toca según feature-flow: in_progress > passing > primera lista
//   node scripts/features.mjs show <id>      entrada completa en JSON + estado de cada dependencia
//   node scripts/features.mjs list           una línea por feature: estado, id, dependencias pendientes
// Opción: --file <ruta> para leer otra copia (p. ej. `git show main:feature_list.json > /tmp/fl.json`).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const fileFlag = args.indexOf('--file');
const file = resolve(fileFlag >= 0 ? args.splice(fileFlag, 2)[1] : 'feature_list.json');
const [command = 'summary', id] = args;

const features = JSON.parse(readFileSync(file, 'utf8'));
const byId = new Map(features.map((feature) => [feature.id, feature]));
const pendingDeps = (feature) => feature.depends_on.filter((dep) => byId.get(dep)?.status !== 'accepted');
const unfinished = (feature) => !['passing', 'accepted'].includes(feature.status);
const ready = features.filter((feature) => unfinished(feature) && feature.status !== 'blocked' && pendingDeps(feature).length === 0);

function next() {
  return (
    features.find((feature) => feature.status === 'in_progress') ??
    features.find((feature) => feature.status === 'passing') ??
    ready[0]
  );
}

switch (command) {
  case 'summary': {
    const counts = {};
    for (const feature of features) counts[feature.status] = (counts[feature.status] ?? 0) + 1;
    console.log(`${features.length} features: ${Object.entries(counts).map(([s, n]) => `${s} ${n}`).join(', ')}`);
    const active = features.filter((feature) => ['in_progress', 'passing', 'blocked'].includes(feature.status));
    for (const feature of active) console.log(`${feature.status}: ${feature.id}`);
    console.log(`ready: ${ready.map((feature) => feature.id).join(', ') || '(ninguna)'}`);
    console.log(`next: ${next()?.id ?? '(ninguna)'}`);
    break;
  }
  case 'ready':
    for (const feature of ready) console.log(`${feature.id}\t${feature.title}`);
    break;
  case 'next': {
    const feature = next();
    if (!feature) {
      console.log('(ninguna)');
      break;
    }
    console.log(`${feature.id}\t${feature.status}\t${feature.title}`);
    break;
  }
  case 'show': {
    const feature = byId.get(id);
    if (!feature) {
      console.error(`ERROR: no existe la feature "${id}"`);
      process.exit(1);
    }
    const deps = Object.fromEntries(feature.depends_on.map((dep) => [dep, byId.get(dep)?.status ?? 'missing']));
    console.log(JSON.stringify({ ...feature, depends_on_status: deps }, null, 2));
    break;
  }
  case 'list':
    for (const feature of features) {
      const pending = pendingDeps(feature);
      console.log(`${feature.status.padEnd(11)} ${feature.id}${pending.length ? `  (espera: ${pending.join(', ')})` : ''}`);
    }
    break;
  default:
    console.error(`ERROR: comando desconocido "${command}". Usa summary | ready | next | show <id> | list.`);
    process.exit(1);
}
