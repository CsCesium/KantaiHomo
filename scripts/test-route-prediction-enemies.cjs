// node scripts/test-route-prediction-enemies.cjs [path/to/typescript]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require(process.argv[2] || 'typescript');
const root = path.resolve(__dirname, '../entry/src/main/ets');
const cache = new Map();

function load(relative, base = root) {
  const file = path.resolve(base, relative + '.ts');
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} }; cache.set(file, module);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  new Function('require', 'module', 'exports', code)(spec => load(spec, path.dirname(file)), module, module.exports);
  return module.exports;
}

const { encounterCount, filterEncounters, filterNodeEncounters, hasEncounterScope, matchesEncounter,
  scopedEncounterCount } = load('features/routePrediction/enemyComps');
const raw = (scope, count = 1) => ({ formation: 1, main: [1501], escort: [], count, scope });

test('unfiltered node views keep aggregate encounters', () => {
  const encounters = [raw(undefined, 4), raw({ incomingEdges: [8], stages: [1], hqBands: ['120'] }, 6)];
  assert.equal(filterEncounters(encounters).length, 2);
  assert.equal(encounterCount(encounters), 10);
  assert.equal(hasEncounterScope(encounters[0].scope), false);
  assert.equal(hasEncounterScope(encounters[1].scope), true);
});

test('dimension filters exclude unscoped aggregates and match each supplied dimension', () => {
  const encounters = [
    raw(undefined, 100),
    raw({ incomingEdges: [8], stages: [1], hqBands: ['120'] }, 6),
    raw({ incomingEdges: [9], stages: [2], hqBands: ['100-119', '120'] }, 4),
  ];
  assert.equal(filterEncounters(encounters, { incomingEdge: 8 }).length, 1);
  assert.equal(filterEncounters(encounters, { stage: 2 }).length, 1);
  assert.equal(filterEncounters(encounters, { hqBand: '100-119' }).length, 1);
  assert.equal(filterEncounters(encounters, { hqBand: '1-99' }).length, 0);
  assert.equal(matchesEncounter(encounters[2], { incomingEdge: 9, stage: 2, hqBand: '120' }), true);
});

test('node helper reports scoped count without changing the model shape', () => {
  const node = { enemies: [
    raw({ incomingEdges: [8], stages: [1], hqBands: ['120'] }, 6),
    raw({ incomingEdges: [9], stages: [1], hqBands: ['120'] }, 4),
  ] };
  assert.equal(scopedEncounterCount(node, { incomingEdge: 8, stage: 1, hqBand: '120' }), 6);
  assert.equal(filterNodeEncounters(node, { incomingEdge: 9 }).length, 1);
});
