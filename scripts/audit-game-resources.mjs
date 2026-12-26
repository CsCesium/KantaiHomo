// Run after npm ci. Reads the working tree without modifying resources or contacting a server.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import ts from 'typescript';

const main = join(import.meta.dirname, '../entry/src/main');
const raw = join(main, 'resources/rawfile');
const read = file => readFileSync(join(raw, file));
const source = file => readFileSync(join(main, 'ets', file), 'utf8');
const list = dir => readdirSync(join(raw, dir), { recursive: true, withFileTypes: true })
  .filter(f => f.isFile()).map(f => join(f.parentPath, f.name));
const sum = numbers => numbers.reduce((a, b) => a + b, 0);
const distinct = values => new Set(values).size;

console.log('Application source tree, bytes (nested rows overlap; portraits live in the private repository)');
console.table(['.', 'data', 'icons', 'icons/equip', 'icons/node', 'test'].map(dir => {
  const files = list(dir);
  return { dir, files: files.length, bytes: sum(files.map(f => statSync(f).size)) };
}));

// Only name files with active consumers. A new file needs a usage review.
const results = [];
function dataset(name, count) {
  const file = name + '.json';
  const bytes = read('data/' + file);
  const data = JSON.parse(bytes.toString('utf8'));
  const compact = Buffer.from(JSON.stringify(data));
  results.push({ file, items: count(data), bytes: bytes.length, compact: compact.length,
    gzip: gzipSync(compact).length });
  return data;
}
dataset('improvement', d => d.equipment.length);
const goals = dataset('quest_goals', d => d.quests.length).quests;
const requirements = dataset('quest_req', d => d.length);
const nations = dataset('quest_nations', d => Object.keys(d).length);
const missions = dataset('expedition_req', d => d.missions.length).missions;
dataset('equipment_classification', d => Object.keys(d.equipmentGroups).length);
dataset('equipment_groups', d => d.groups.length);
dataset('opening_asw', d => distinct(Object.values(d.ships).flat()));
dataset('aaci_ships', d => distinct(Object.values(d.groups).flat()));
dataset('aaci_parameters', d => d.types.length);
dataset('special_attacks', d => Object.keys(d.flagships).length + Object.keys(d.partners).length);
dataset('los_branches', d => d.branches.length);
dataset('route_config', d => d.landingCraftIds.length + d.drumIds.length + d.radarTypes.length + d.nodeTypes.length + 1);
dataset('damage_scenarios', d => sum(Object.values(d).filter(Array.isArray).map(list => list.length)));
dataset('transport_points', d => d.shipTypes.length + d.shipBonuses.length +
  sum(d.equipment.map(group => group.types.length + group.ids.length)));
const { maps, names } = dataset('routes', d => d.maps.length);
console.log('First migration candidates, bytes (gzip of compact JSON per file)');
console.table(results);
console.log('Totals:', ...['bytes', 'compact', 'gzip'].map(k => k + '=' + sum(results.map(r => r[k]))));
const nodes = maps.flatMap(m => m.nodes);
const objectives = goals.flatMap(q => q.goals);
console.log({
  questObjectives: objectives.length, questEvents: distinct(objectives.map(g => g.event)),
  formationQuestIds: distinct(requirements.map(q => q.ID)),
  allQuestIds: distinct([...goals.map(q => q.id), ...requirements.map(q => q.ID)]),
  nationClassMappings: Object.values(nations).flat().length,
  missionsWithSchemes: missions.filter(m => m.required_shiptype_schemes?.length).length,
  missionsWithBigSuccess: missions.filter(m => m.big_success != null).length,
  missionsWithMorale: missions.filter(m => m.morale_min > 0).length,
  specialSuccess: missions.filter(m => m.big_success.kind !== 'normal').length,
  nodes: nodes.length, edges: sum(maps.map(m => m.edges.length)),
  encounters: sum(nodes.map(n => n.enemies.length)), enemyNames: Object.keys(names).length,
});

// Watch for reintroduction of the last two tables from the original inventory.
// This does not count inline formulas, route decisions or runtime state.
const candidates = {
  'routePrediction/fleet.ts': /^LANDING_CRAFT$/,
  'routePrediction/display.ts': /^TYPES$/,
};
const tables = [];
for (const [file, filter] of Object.entries(candidates)) {
  const tree = ts.createSourceFile(file, source('features/' + file), ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  for (const stmt of tree.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (!filter.test(decl.name.getText(tree)) || !decl.initializer) continue;
      const init = decl.initializer;
      const value = ts.isNewExpression(init) ? init.arguments?.[0] : init;
      if (value && ts.isArrayLiteralExpression(value)) tables.push({ file, count: value.elements.length });
      if (value && ts.isObjectLiteralExpression(value)) tables.push({ file, count: value.properties.length });
    }
  }
}
console.log('Selected hardcoded tables:', tables.length, 'entries (may overlap):', sum(tables.map(t => t.count)));
console.table(Object.keys(candidates).map(file => {
  const rows = tables.filter(t => t.file === file);
  return { file, tables: rows.length, entries: sum(rows.map(t => t.count)) };
}));
const rules = 'features/routePrediction/rules/';
const cases = readdirSync(join(main, 'ets', rules)).filter(name => name.endsWith('.ts'))
  .flatMap(name => [...source(rules + name).matchAll(/case\s+['"](\d+-\d+\/[^'"]+)['"]/g)].map(m => m[1]));
console.log('Distinct map/node switch labels:', distinct(cases));
