const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require(process.argv[2] || 'typescript');
const root = path.resolve(__dirname, '../entry/src/main/ets');
const modules = new Map();

function load(name) {
  if (modules.has(name)) return modules.get(name);
  const source = fs.readFileSync(name + '.ts', 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: false },
  }).outputText;
  const mod = { exports: {} };
  modules.set(name, mod.exports);
  new Function('require', 'module', 'exports', js)(id => load(path.resolve(path.dirname(name), id)), mod, mod.exports);
  return mod.exports;
}

const events = load(path.join(root, 'features/routePrediction/events/manifest'));
const descriptor = {
  mapId: 'E1-1', family: 'event', campaignId: 'rain-2027', difficulty: '甲',
  dataVersion: '2027.01', source: 'public-snapshot', topologyFile: 'events/rain-2027/E1-1.json',
  ruleModule: 'events/rain-2027', origins: ['1', '2'], stages: [
    { id: 'transport', label: '运输', order: 1, gauge: 1, breakpoint: 12 },
    { id: 'combat', label: '战斗', order: 2, gauge: 2, breakpoint: 31 },
  ],
};

function manifest(extra = []) {
  return { schemaVersion: 1, generatedAt: '2027-01-01', maps: [descriptor, ...extra] };
}

test('valid event descriptors index by map and difficulty and resolve gauges', () => {
  const parsed = events.parseRouteManifest(manifest());
  const index = events.indexRouteManifest(parsed);
  assert.equal(index.get('E1-1@甲').campaignId, 'rain-2027');
  assert.equal(events.findRouteMap(parsed, 'E1-1', '甲').ruleModule, 'events/rain-2027');
  assert.equal(events.resolveRouteStage(descriptor, { gaugeNum: 2 }).id, 'combat');
  assert.equal(events.resolveRouteStage(descriptor, { cleared: true }).id, 'combat');
  assert.equal(events.resolveRouteStage(descriptor, { stageId: 'transport' }).breakpoint, 12);
});

test('regular and event descriptors share one schema while preserving distinct keys', () => {
  const regular = { ...descriptor, mapId: '8-1', family: 'regular', campaignId: undefined, difficulty: undefined };
  const parsed = events.parseRouteManifest(manifest([regular]));
  const index = events.indexRouteManifest(parsed);
  assert.equal(index.size, 2);
  assert.equal(index.has('8-1@default'), true);
  assert.equal(index.has('E1-1@甲'), true);
});

test('manifest validation rejects unsafe topology paths, duplicates and invalid stage order', () => {
  assert.throws(() => events.parseRouteManifest(manifest([{ ...descriptor, topologyFile: '../secret.json' }])), /topologyFile/);
  assert.throws(() => events.parseRouteManifest(manifest([{ ...descriptor }])), /duplicate map descriptor/);
  assert.throws(() => events.parseRouteManifest(manifest([{ ...descriptor, mapId: 'E1-2', stages: [descriptor.stages[0], { ...descriptor.stages[1], order: 1 }] }])), /duplicate stage order/);
});

test('unknown explicit stage fails instead of silently selecting another phase', () => {
  const parsed = events.parseRouteManifest(manifest());
  assert.throws(() => events.resolveRouteStage(parsed.maps[0], { stageId: 'boss' }), /no stage boss/);
});
