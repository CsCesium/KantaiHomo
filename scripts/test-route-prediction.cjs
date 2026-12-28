// node scripts/test-route-prediction.cjs [path/to/typescript]
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require(process.argv[2] || 'typescript');
const root = path.resolve(__dirname, '../entry/src/main');
const modules = new Map();

function load(name, cache = modules) {
  if (cache.has(name)) return cache.get(name);
  const source = fs.readFileSync(name + '.ts', 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: false },
  }).outputText;
  const mod = { exports: {} };
  cache.set(name, mod.exports);
  new Function('require', 'module', 'exports', js)(id => load(path.resolve(path.dirname(name), id), cache), mod, mod.exports);
  return mod.exports;
}

const routes = path.join(root, 'ets/features/routePrediction');
const { predictRoute, stageChoices } = load(path.join(routes, 'predict'));
const { branchGuide } = load(path.join(routes, 'rules/guide'));
const { RouteFleet } = load(path.join(routes, 'fleet'));
const { ShipType } = load(path.join(root, 'ets/domain/models/enums/ship_type'));
const atlas = JSON.parse(fs.readFileSync(path.join(root, 'resources/rawfile/data/routes.json'), 'utf8'));
const map = id => atlas.maps.find(m => m.id === id);
const losPath = path.join(root, 'ets/features/calc/los');
const losTypes = load(path.join(losPath, 'los_types'));
const losCalc = load(path.join(losPath, 'los_calculator'));
const { installLoSBranches } = load(path.join(losPath, 'branchIndex'));
const bundledLoS = require('../entry/src/main/resources/rawfile/data/los_branches.json');
installLoSBranches(bundledLoS);
const bundledConfig = require('../entry/src/main/resources/rawfile/data/route_config.json');
const { installRouteConfig } = load(path.join(routes, 'configIndex'));
installRouteConfig(bundledConfig);

function fleet(types, speed = 10, scores = [40, 80, 100, 120]) {
  return new RouteFleet(types.split(' ').map(type => ({
    type: ShipType[type], name: type, speed, equipment: [],
  })), scores);
}

function replayRouteConfig() {
  const { nodeIcon, nodeType } = load(path.join(routes, 'display'));
  const { islands } = load(path.join(routes, 'rules/islands'));
  const { north } = load(path.join(routes, 'rules/north'));
  const { south } = load(path.join(routes, 'rules/south'));
  const hash = require('node:crypto').createHash('sha256');
  const record = row => hash.update(JSON.stringify(row));
  let decisions = 0, nodes = 0;
  for (const m of atlas.maps) for (const node of m.nodes) {
    record([m.id, node.id, nodeType(node.type), nodeIcon(node.type, node.id)]);
    nodes++;
  }
  for (const type of [-1, ...Array.from({ length: 16 }, (_, i) => i), 90, 91, 999]) {
    record([nodeType(type), nodeIcon(type), nodeIcon(type, '2')]);
  }
  const landingIds = [68, 166, 167, 193, 409, 436, 449, 525, 526, 230, 408, 99999];
  for (const types of ['CA CA CA CA DD DD', 'CL DD DD DD DD DD', 'CL DD DD DD DD AO', 'FBB CA CA CL DD DD']) {
    for (const speed of [5, 10, 15, 20]) for (const craft of landingIds) {
      for (const type of [12, 13, 93]) for (let k = 0; k <= 6; k++) for (let d = 0; d <= 6; d++) {
        const { ships, scores } = fleet(types, speed);
        for (const [i, ship] of ships.entries()) {
          if (i < k) ship.equipment.push({ id: craft, type: 24 }, { id: craft, type: 24 });
          if (i < d) ship.equipment.push({ id: 75, type: 30 }, { id: 75, type: 30 });
          if (i < k) ship.equipment.push({ id: 42, type }, { id: 42, type });
        }
        const f = new RouteFleet(ships, scores);
        record([f.landing, f.drums, f.radar]);
        record([islands('2-5/1', f), north('3-2/C', f), north('3-2/G', f),
          south('5-3/K', f, [], 1), south('5-4/1', f, [], 1), south('5-5/1', f, [], 1)]);
        decisions += 6;
      }
    }
  }
  return { nodes, decisions, digest: hash.digest('hex') };
}

test('the bundled route config reproduces pre-D9 equipment decisions, node labels and icon paths', () => {
  assert.deepEqual(replayRouteConfig(), { nodes: 530, decisions: 169344,
    digest: '774eb50914033b0a42628cf145e04f4fc7b35930dced09a09442bbf8bd12fce4' });
});

test('updated routing lists change carrier counts and forks, with the existing fleet snapshot intact', t => {
  t.after(() => installRouteConfig(bundledConfig));
  const base = fleet('CA CA CL DD DD AO');
  for (const ship of base.ships.slice(0, 4)) {
    ship.equipment = [{ id: 9001, type: 24 }, { id: 9001, type: 24 }, { id: 9002, type: 200 }];
  }
  const old = new RouteFleet(base.ships, base.scores);
  const config = structuredClone(bundledConfig);
  config.landingCraftIds = [9001];
  config.drumIds = [9002];
  config.radarTypes = [200];
  installRouteConfig(config);
  const next = new RouteFleet(base.ships, base.scores);
  assert.deepEqual([old.drums, old.radar, old.landing], [0, 0, 0]);
  assert.deepEqual([next.drums, next.radar, next.landing], [4, 4, 4]);
  const chance = f => predictRoute(map('5-4'), f).nodes.find(n => n.id === 'B').probability;
  assert.equal(chance(old), 0);
  assert.equal(chance(next), 1);
  const legacy = new RouteFleet([{ ...base.ships[0], equipment: [{ id: 68, type: 12 }, { id: 75, type: 13 }] }], base.scores);
  assert.deepEqual([legacy.drums, legacy.radar, legacy.landing], [0, 0, 0]);
});

test('node styles use only packaged icons, preserve second start and isolate failed installations', t => {
  t.after(() => installRouteConfig(bundledConfig));
  const { nodeIcon, nodeType } = load(path.join(routes, 'display'));
  const { ROUTE_ICONS } = load(path.join(routes, 'configRules'));
  for (const icon of [...ROUTE_ICONS, 'unknown']) {
    assert(fs.existsSync(path.join(root, 'resources/rawfile/icons/node', icon + '.png')), icon);
  }
  const config = structuredClone(bundledConfig);
  const battle = config.nodeTypes.find(n => n.type === 4);
  battle.name = '普通战斗';
  battle.icon = 'night';
  config.secondStartIcon = 'start_1';
  config.landingCraftIds.push(9001);
  installRouteConfig(config);
  battle.name = '修改后';
  battle.icon = '../missing';
  config.landingCraftIds.pop();
  assert.throws(() => installRouteConfig(config));
  assert.equal(nodeType(4), '普通战斗');
  assert.equal(nodeIcon(4, '2'), 'icons/node/night.png');
  assert.equal(nodeIcon(0, '2'), 'icons/node/start_1.png');
  assert.equal(nodeType(-1), '未知节点');
  assert.equal(nodeIcon(-1, '2'), 'icons/node/unknown.png');
  const { chartLayout } = load(path.join(routes, 'chart'));
  const view = chartLayout(predictRoute(map('5-6'), null, new Map(), 4), 320);
  assert.equal(view.nodes.find(n => n.id === '2').icon, 'icons/node/start_1.png');
  assert.equal(view.nodes.find(n => n.id === 'Q2').icon, 'icons/node/night.png');
  assert.equal(new RouteFleet([{ ...fleet('DD').ships[0], equipment: [{ id: 9001 }] }], []).landing, 1);
});

test('missing configuration leaves map browsing and unrelated decisions available, then retries locally', () => {
  const fresh = new Map();
  const { nodeIcon, nodeType } = load(path.join(routes, 'display'), fresh);
  const { islands } = load(path.join(routes, 'rules/islands'), fresh);
  const { north } = load(path.join(routes, 'rules/north'), fresh);
  const { south } = load(path.join(routes, 'rules/south'), fresh);
  const { RouteFleet: FreshFleet } = load(path.join(routes, 'fleet'), fresh);
  const make = (types, speed = 10) => new FreshFleet(fleet(types, speed).ships, [40, 80, 120, 160]);
  const slow = make('CA CA CA CA DD DD');
  const fast = make('CL DD DD DD DD DD', 20);
  assert.equal(slow.equipmentReady, false);
  assert.equal(nodeType(5), '未知节点');
  assert.equal(nodeIcon(0, '2'), 'icons/node/unknown.png');
  for (const decision of [islands('2-5/1', slow), north('3-2/C', fast), north('3-2/G', fast),
    south('5-3/K', slow, [], 1), south('5-4/1', slow, [], 1), south('5-5/1', slow, [], 1)]) {
    assert.match(decision.reason, /不可用/);
    assert(decision.options.length === 2 && decision.options.every(o => o.probability === null));
  }
  assert.equal(south('5-5/1', fast, [], 1).options[0].probability, 1);
  assert.equal(north('3-2/C', slow).options[0].to, 'A');
  const { predictRoute: predict } = load(path.join(routes, 'predict'), fresh);
  assert(predict(map('5-4'), slow).nodes.length > 0);
  load(path.join(routes, 'configIndex'), fresh).installRouteConfig(bundledConfig);
  assert.equal(nodeType(5), '首领战');
  assert.equal(nodeIcon(0, '2'), 'icons/node/start_2.png');
  assert.equal(north('3-2/C', make('CL DD DD DD DD DD', 20)).options[0].to, 'G');
});

function replayLoSBranches() {
  const hash = require('node:crypto').createHash('sha256');
  const record = value => hash.update(JSON.stringify(value));
  const rules = { 1: 'home', 2: 'islands', 3: 'north', 5: 'south', 6: 'central', 7: 'southwest' };
  const keys = ['1-6/M', '2-5/I', '3-5/G', '5-2/F', '5-5/O', '5-5/P',
    '6-1/G', '6-1/H', '6-2/I', '6-3/H', '6-5/G', '7-2/I'];
  const main = { totalBaseLoS: 36, totalEquipLoS: 12.75, sizeAdjustment: 2 };
  const escort = { totalBaseLoS: 29.5, totalEquipLoS: 8, sizeAdjustment: 0 };
  let calculations = 0, decisions = 0;
  for (const key of [...keys, '9-9/Z']) {
    const [id, node] = key.split('/');
    record([losTypes.getBranchCoefficient(id, node), losTypes.usesReducedHQCoefficient(id, node)]);
    for (const level of [1, 79, 80, 99, 120]) for (const second of [undefined, escort]) {
      const r = losCalc.calcLoSForMapNode(main, id, node, level, second);
      record([r.losScore, r.branchCoefficient, r.hqPenaltyCoefficient, r.hqLevelPenalty,
        r.branchPointInfo?.requiredLoS, r.meetsRequirement]);
      calculations++;
    }
    if (!map(id)) continue;
    const handler = rules[id[0]];
    const decide = load(path.join(routes, 'rules', handler))[handler];
    record(branchGuide(id, 1, map(id).nodes.find(n => n.id === node), map(id).edges.filter(e => e.from === node)));
    for (const types of ['CL CA DD DD DD DD', 'AS SS SS SS DD DD', 'SS SS SS CL DD DD', 'BB BB CV CV CV DD']) {
      const ships = fleet(types).ships;
      for (const adjust of [-2, 0, 6]) for (const gate of [12, 16, 20, 23, 25, 28, 30, 31, 33, 34, 35, 36, 38,
        40, 50, 63, 66, 69, 70, 73, 80]) for (const delta of [-0.001, 0, 0.001]) {
        const scores = [1, 2, 3, 4].map(n => gate + delta + (n - losTypes.getBranchCoefficient(id, node)) * 7);
        const f = new RouteFleet(ships, scores, adjust);
        record(handler === 'south' ? decide(key, f, [], 1) : decide(key, f, 1));
        decisions++;
      }
    }
  }
  return { calculations, decisions, digest: hash.digest('hex') };
}

test('the bundled LoS table preserves pre-D6 calculator results, route decisions and guide text', () => {
  // Captured before replacing the 12 original calculator rows and their separate route rules.
  assert.deepEqual(replayLoSBranches(), { calculations: 130, decisions: 9072,
    digest: 'a789025970fced2cbf6a3981ece89104c6aadf98399d30b222a395757260a81c' });
  assert.equal(losTypes.REDUCED_HQ_COEFFICIENT_NODES.size, 5);
  assert.equal(losTypes.BRANCH_POINT_COEFFICIENTS.length, 12);
  assert.equal(losTypes.getBranchPointInfo('6-1', 'H').requiredLoS, undefined);
});

test('missing LoS data preserves the atlas and marks affected forks unknown until a local retry', async () => {
  const fresh = new Map();
  const base = path.join(root, 'ets/features');
  const types = load(path.join(losPath, 'los_types'), fresh);
  const calculator = load(path.join(losPath, 'los_calculator'), fresh);
  fresh.set(path.join(base, 'calc'), { ...types, ...calculator });
  fresh.set(path.join(base, 'state'), { getDeck: () => ({ shipUids: [1] }), getShip: () =>
    ({ masterId: 1, slotCount: 0, scoutCur: 36 }), getGameState: () => ({ getState: () => ({}) }) });
  const { calcFleetLoSForNode } = load(path.join(losPath, 'los_services'), fresh);
  const { predictRoute } = load(path.join(routes, 'predict'), fresh);
  const { branchGuide } = load(path.join(routes, 'rules/guide'), fresh);
  const f = fleet('CV CVL CL DD DD DD', 10, [34, 0, 0, 0]);
  const branch = () => predictRoute(map('2-5'), f).edges.filter(e => e.from === 'I');
  const edges = branch();
  assert.equal(edges.length, 2);
  assert(edges.every(edge => edge.probability === null));
  assert.match(branchGuide('2-5', 1, { id: 'I' }, edges), /不可用/);
  assert.equal(await calcFleetLoSForNode(1, '5-2', 'F', 80, new Set()), null);
  assert.equal((await calcFleetLoSForNode(1, '9-9', 'Z', 80, new Set())).branchCoefficient, 1);
  load(path.join(losPath, 'branchIndex'), fresh).installLoSBranches(bundledLoS);
  assert.equal(branch().find(e => e.to === 'O').probability, 1);
  assert.match(branchGuide('2-5', 1, { id: 'I' }, edges), /≥34/);
  assert.equal((await calcFleetLoSForNode(1, '5-2', 'F', 80, new Set())).branchCoefficient, 2);
});

test('a table can change coefficient, HQ scale, threshold and split for one node together', t => {
  t.after(() => installLoSBranches(bundledLoS));
  const next = structuredClone(bundledLoS);
  const row = next.branches.find(b => b.mapId === '2-5');
  Object.assign(row, { coefficient: 2, hqCoefficient: 0.35, low: 40, high: 50, splitAt: 45 });
  installLoSBranches(next);
  assert(losTypes.usesReducedHQCoefficient('2-5', 'I'));
  assert(losTypes.REDUCED_HQ_COEFFICIENT_NODES.has('2-5-I'));
  const props = { totalBaseLoS: 36, totalEquipLoS: 31, sizeAdjustment: 0 };
  const r = losCalc.calcLoSForMapNode(props, '2-5', 'I', 120);
  assert.equal(r.losScore, 56);
  assert.equal(r.branchPointInfo.requiredLoS, 56);
  assert.equal(r.meetsRequirement, true);
  const escort = { totalBaseLoS: 48, totalEquipLoS: 0, sizeAdjustment: 0 };
  const combined = losCalc.calcLoSForMapNode(props, '2-5', 'I', 120, escort);
  assert.equal(combined.losScore, 62);
  assert.equal(combined.branchPointInfo.requiredLoS, 62);
  assert.equal(combined.meetsRequirement, true);
  assert.equal(losTypes.getBranchPointInfo('2-5', 'I').requiredLoS, 56);
  assert.equal(losCalc.calcLoSForMapNode({ ...props, totalEquipLoS: 30.99 }, '2-5', 'I', 120).meetsRequirement, false);
  const ships = fleet('CV CVL CL DD DD DD').ships;
  for (const [score, chance] of [[39.999, 0], [40, 0.35], [44.999, 0.35], [45, 0.65], [49.999, 0.65], [50, 1]]) {
    const f = new RouteFleet(ships, [0, score + 2, 0, 0], -2);
    const r = predictRoute(map('2-5'), f);
    assert.equal(r.edges.find(e => e.from === 'I' && e.to === 'O').probability, chance);
    const text = branchGuide('2-5', 1, r.nodes.find(n => n.id === 'I'), r.edges.filter(e => e.from === 'I'));
    assert.match(text, /修正索敌×2＜40 → H，≥50 → O/);
    assert.match(text, /40 至不足 45 时 35% 去 O，45 至不足 50 时 65% 去 O/);
  }
  row.coefficient = 4;
  next.branches.at(-1).high = -1;
  assert.throws(() => installLoSBranches(next), /LoS branch/);
  assert.equal(losTypes.getBranchCoefficient('2-5', 'I'), 2);
  assert.equal(losTypes.getBranchCoefficient('2-5', 'J'), 1);
});

test('6-1/H keeps separate tender and non-tender bands and 5-2/F still checks the fleet', t => {
  t.after(() => installLoSBranches(bundledLoS));
  const next = structuredClone(bundledLoS);
  const tender = next.branches.find(b => b.mapId === '6-1' && b.node === 'H');
  Object.assign(tender, { coefficient: 2, low: 30, high: 35, withoutTenderHigh: 46 });
  Object.assign(next.branches.find(b => b.mapId === '5-2'), { coefficient: 1, low: 10, high: 20 });
  installLoSBranches(next);
  const { central } = load(path.join(routes, 'rules/central'));
  const { south } = load(path.join(routes, 'rules/south'));
  const options = (types, score) => central('6-1/H', fleet(types, 10, [0, score, 0, 0])).options.map(o => o.to);
  assert.deepEqual(options('AS SS SS SS', 35), ['K']);
  assert.deepEqual(options('CL SS SS SS', 35), ['J', 'K']);
  assert.deepEqual(options('CL SS SS SS', 46), ['K']);
  assert.deepEqual(options('CL SS SS SS', 30), ['E', 'J', 'K']);
  assert.deepEqual(options('CL SS SS SS', 29.999), ['E']);
  assert.match(branchGuide('6-1', 1, { id: 'H' }, [{}, {}]), /索敌×2＜30.*35.*46/);
  const run = (types, score) => south('5-2/F', fleet(types, 10, [score, 100, 100, 100]), [], 1).options.map(o => o.to);
  assert.deepEqual(run('CL DD DD DD', 9.999), ['H']);
  assert.deepEqual(run('CL DD DD DD', 10), ['H', 'O']);
  assert.deepEqual(run('CL DD DD DD', 20), ['O']);
  assert.deepEqual(run('BB BB BB CV CV', 20), ['I']);
});

test('1-1 first fleet size changes both branch and complete route probabilities', () => {
  const solo = predictRoute(map('1-1'), fleet('DD'));
  assert.equal(solo.edges.find(e => e.to === 'C').probability, 0.8);
  assert.equal(solo.nodes.find(n => n.id === 'A').probability, 1);
  const full = predictRoute(map('1-1'), fleet('CL DD DD DD DD DD'));
  assert.deepEqual(full.paths.map(p => [p.nodes.join('-'), p.probability]).sort(),
    [['1-A-B', 0.45], ['1-A-C', 0.55]]);
});

test('1-2 speed, 1-5 ship count and 1-6 scouting change the complete course', () => {
  const fast = predictRoute(map('1-2'), fleet('CVL DD DD DD DD'));
  assert.deepEqual(fast.paths, [{ nodes: ['1', 'A', 'E'], probability: 1, pending: false }]);
  const low = predictRoute(map('1-2'), fleet('CVL DD DD DD DD', 5));
  assert.equal(low.edges.find(e => e.to === 'E' && e.from === 'A').probability, 0.65);
  const asw = predictRoute(map('1-5'), fleet('DE DE DE DE'));
  assert.equal(asw.nodes.find(n => n.id === 'J').probability, 1);
  const m = predictRoute(map('1-6'), fleet('CL DD DD DD DD DD', 10, [0, 0, 29, 0]));
  assert.equal(m.edges.find(e => e.from === 'G' && e.to === 'F').probability, 1);
  const upper = predictRoute(map('1-6'), fleet('CA CL DD DD DD DD', 10, [0, 0, 29, 0]));
  assert.equal(upper.edges.find(e => e.from === 'M' && e.to === 'J').probability, null);
});

test('2-5 first fleet via C and E uses coefficient 1 at I, including both boundaries', () => {
  for (const [score, p] of [[30.99, 0], [31, 0.35], [32.99, 0.35], [33, 0.65], [33.99, 0.65], [34, 1]]) {
    const r = predictRoute(map('2-5'), fleet('CV CVL CL DD DD DD', 10, [score, 99, 99, 99]));
    assert.equal(r.nodes.find(n => n.id === 'I').probability, 1);
    assert.equal(r.edges.find(e => e.from === 'I' && e.to === 'O').probability, p);
    assert.equal(r.paths.every(p => p.nodes.slice(0, 4).join('') === '1CEI'), true);
  }
  const other = predictRoute(map('2-5'), fleet('CA CL DD DD DD DD'));
  assert.deepEqual(other.paths[0].nodes, ['1', 'B', 'F', 'E', 'I', 'O']);
});

test('2-4 F applies both independent 75% chances to the remaining probability', () => {
  const r = predictRoute(map('2-4'), fleet('CV CV CVL CL DD DD'));
  const reach = r.nodes.find(n => n.id === 'F').probability;
  assert.ok(reach > 0);
  assert.equal(r.edges.find(e => e.from === 'F' && e.to === 'J').probability / reach, 0.9375);
});

test('3-2 counts radar ships, not items, and distinguishes fast, fast+ and fastest', () => {
  for (const [speed, ships, viaE, viaH] of [[10, 1, 0, 0.65], [15, 1, 0.4, 0], [20, 1, 0.4, 0],
    [20, 4, 1, 0], [15, 0, 0, 1]]) {
    const base = fleet('CL DD DD DD DD DD', speed);
    for (let i = 0; i < ships; i++) base.ships[i].equipment = new Array(4).fill({ id: 27, type: 12 });
    const result = predictRoute(map('3-2'), new RouteFleet(base.ships, base.scores));
    assert.equal(result.nodes.find(n => n.id === 'E').probability, viaE);
    assert.equal(result.nodes.find(n => n.id === 'H').probability, viaH);
    assert.equal(result.nodes.find(n => n.id === 'L').probability, 1);
  }
});

test('reduced HQ correction applies only to the documented branch nodes', () => {
  const ships = fleet('DD DD DD DD', 10, [22, 22, 22, 22]).ships;
  const reduced = new RouteFleet(ships, [22, 22, 22, 22], 6);
  const plain = new RouteFleet(ships, [22, 22, 22, 22]);
  assert.equal(predictRoute(map('3-5'), reduced).edges.find(e => e.from === 'G' && e.to === 'K').probability, 1);
  assert.equal(predictRoute(map('3-5'), plain).edges.find(e => e.from === 'G' && e.to === 'I').probability, 1);

  const standard = new RouteFleet(fleet('BB BB CA DD DD DD').ships, [34, 34, 34, 34], 6);
  assert.equal(predictRoute(map('3-5'), standard).edges.find(e => e.from === 'H' && e.to === 'J').probability, 1);
});

function overlayHost(overrides = {}) {
  // Exercise the component lifecycle with a fake ArkUI host, not an API server.
  const source = fs.readFileSync(path.join(root, 'ets/app/pages/components/info/RoutePredictionPage.ets'), 'utf8');
  const definition = source.slice(source.indexOf('let pendingMapSave'), source.indexOf('@Builder private Header'))
    .replace('@ComponentV2', '').replace('export default struct', 'class').replace(/@(Event|Local) /g, '') + '}';
  const js = ts.transpileModule(definition, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const data = { ...load(path.join(routes, 'display')), predictRoute, stageChoices, branchGuide,
    loadRoutes: async () => structuredClone(atlas),
    loadLoSBranches: async () => true,
    loadRouteConfig: async () => true,
    Scroller: class {}, getGameServerUrl: () => null, getCombinedFleetType: () => 0,
    getActiveUserKey: () => 'default', kvGetString: async () => '', kvSet: async () => {},
    firstFleet: async () => null, getMapGauges: () => [{mapId: 56, gaugeNum: 3}],
    subscribeGameState: () => () => {}, ...overrides };
  return new Function(...Object.keys(data), js + ';return RoutePredictionPage')(...Object.values(data));
}

async function openOverlay(Overlay = overlayHost()) {
  const page = new Overlay();
  const loadPage = page.load.bind(page);
  let loading;
  page.load = () => (loading = loadPage());
  page.aboutToAppear();
  await loading;
  assert.equal(page.error, '');
  return page;
}

test('the route page loads equipment config before resolving the fleet and retries on refresh', async () => {
  const calls = [];
  let ready = false;
  const page = await openOverlay(overlayHost({
    loadRouteConfig: async () => { calls.push('config'); return ready; },
    firstFleet: async () => { calls.push('fleet'); return null; },
    kvGetString: async () => '5-4',
  }));
  assert.equal(page.current.id, '5-4');
  assert.equal(page.configReady, false);
  assert.deepEqual(calls, ['config', 'fleet']);
  ready = true;
  await page.refresh();
  assert.equal(page.configReady, true);
  assert.equal(page.current.id, '5-4');
  assert.deepEqual(calls, ['config', 'fleet', 'config', 'fleet']);
  page.aboutToDisappear();
});

test('the route page waits for the local LoS table before applying the saved map', async () => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const page = new (overlayHost({ loadLoSBranches: () => wait, kvGetString: async () => '2-5' }))();
  page.unsubscribe = () => {};
  const loading = page.load();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.current, null);
  release(true);
  await loading;
  assert.equal(page.current.id, '2-5');
  page.aboutToDisappear();
});

test('only the last selected map is restored per account, with the current unlock stage', async () => {
  const saved = new Map();
  let user = 'a';
  const Overlay = overlayHost({
    getActiveUserKey: () => user,
    kvGetString: async key => saved.get(key) ?? '',
    kvSet: async (key, value) => {
      if (value === '5-1') await new Promise(resolve => setImmediate(resolve));
      saved.set(key, value);
    },
  });
  const first = await openOverlay(Overlay);
  assert.equal(saved.size, 0);
  first.pickMap(map('5-1'));
  first.pickMap(map('5-6'));
  first.setStage(1);
  first.aboutToDisappear();
  user = 'b';
  const second = await openOverlay(Overlay);
  assert.deepEqual([...saved.values()], ['5-6']);
  assert.equal(second.current.id, '1-1');
  second.pickMap(map('7-3'));
  second.aboutToDisappear();
  user = 'a';
  const restored = await openOverlay(Overlay);
  assert.equal(restored.area, 5);
  assert.equal(restored.current.id, '5-6');
  assert.equal(restored.stage, 4);
  assert.equal(saved.size, 2);
  restored.aboutToDisappear();
});

test('a missing map or unavailable preference store does not block route details', async () => {
  for (const kvGetString of [async () => '9-9', async () => { throw Error('offline'); }]) {
    const page = await openOverlay(overlayHost({ kvGetString }));
    assert.equal(page.current.id, '1-1');
    page.pickMap(map('7-3'));
    page.select('C');
    assert.match(page.guide, /全队≥5 → D/);
    assert.doesNotMatch(page.guide, /去 I|→ I/);
    page.setStage(2);
    page.select('C');
    assert.match(page.guide, /全队最速去 I/);
    page.aboutToDisappear();
  }
});

test('all visible automatic forks have guide text for every exit even without a fleet', () => {
  const forks = new Set();
  for (const m of atlas.maps) {
    for (let stage = 1; stage <= m.breakpoints.length + 1; stage++) {
      const layout = predictRoute(m, null, new Map(), stage);
      for (const node of layout.nodes) {
        const edges = layout.edges.filter(e => e.from === node.id);
        const guide = branchGuide(m.id, stage, node, edges);
        const key = m.id + '/' + node.id;
        if (node.type === 91 || edges.length < 2) {
          assert.equal(guide, '', key);
          continue;
        }
        forks.add(key);
        assert.ok(guide && !guide.includes('undefined'), key);
        const mentioned = new Set(guide.match(/[A-Z]\d*/g));
        for (const edge of edges) assert.ok(mentioned.has(edge.to), key + ' → ' + edge.to);
      }
    }
  }
  assert.equal(forks.size, 209);
});

test('leaving the simulator catches up on map progress without overriding a pinned stage', async () => {
  let update, gaugeNum = 1;
  const page = await openOverlay(overlayHost({
    kvGetString: async () => '5-6',
    getMapGauges: () => [{ mapId: 56, gaugeNum }],
    subscribeGameState: fn => { update = fn; return () => {}; },
  }));
  assert.equal(page.stage, 1);
  page.toggleSimulation();
  gaugeNum = 2;
  update('mapinfo');
  assert.equal(page.stage, 1);
  page.toggleSimulation();
  assert.equal(page.stage, 3);
  page.pinnedStage = true;
  page.setStage(2);
  page.toggleSimulation();
  gaugeNum = 3;
  update('mapinfo');
  page.toggleSimulation();
  assert.equal(page.stage, 2);
  page.aboutToDisappear();
});

test('the overlay follows a fleet change, supports manual branches, and resets choices on map changes', async () => {
  let update;
  let current = fleet('FBB FBB CV CL DD DD');
  const page = await openOverlay(overlayHost({
    firstFleet: async () => current,
    subscribeGameState: fn => { update = fn; return () => { update = null; }; },
  }));
  assert.equal(page.current.id, '1-1');
  page.openMap(map('4-5'));
  assert.deepEqual(page.pending, ['A', 'C']);
  page.select('H');
  assert.equal(page.detail.probability, 0);
  assert.match(page.guide, /轻巡≥1、护卫＝2 且经过 F → T/);
  assert.match(page.guide, /护卫＝驱逐＋海防/);
  for (const [from, to] of [['A','D'], ['C','F'], ['I','J']]) {
    page.select(from);
    assert.equal(page.guide, '');
    page.choose(page.outgoing.find(e => e.to === to));
  }
  assert.deepEqual(page.pending, []);
  page.select('H');
  assert.equal(page.detail.probability, 1);
  assert.ok(page.encounters > 0);
  current = fleet('FBB FBB CV CL DD DD', 15);
  update('ships');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.outgoing.find(e => e.to === 'T').probability, 1);
  // S-03: changing stages on the same map preserves the still available F choice.
  page.openMap(map('7-5'));
  page.setStage(1);
  page.select('F');
  page.choose(page.outgoing.find(e => e.to === 'G'));
  assert.ok(!page.pending.includes('F'));
  page.setStage(2);
  assert.ok(!page.pending.includes('F'));
  assert.equal(page.prediction.edges.find(e => e.from === 'F' && e.to === 'G').probability, 1);
  page.openMap(map('5-6'));
  assert.equal(page.stage, 4);
  page.openMap(map('4-5'));
  assert.deepEqual(page.pending, ['A', 'C']);
  page.aboutToDisappear();
  assert.equal(update, null);
});

test('6-2 keeps the arrival at K certain even when the earlier scouting roll has no known odds', () => {
  const r = predictRoute(map('6-2'), fleet('FBB CV CA CL DD DD', 10, [10, 20, 44, 70]));
  assert.equal(r.paths.length, 2);
  assert.ok(r.paths.every(p => p.probability === null));
  assert.equal(r.nodes.find(n => n.id === 'I').probability, null);
  assert.equal(r.nodes.find(n => n.id === 'K').probability, 1);
  const subs = predictRoute(map('7-1'), fleet('SS SS SS SS SS'));
  assert.equal(subs.nodes.find(n => n.id === 'D').probability, null);
  assert.equal(subs.edges.find(e => e.from === 'C' && e.to === 'E').probability, 1);
});

test('a new atlas appears on reopening without changing the current page or saved map', async () => {
  let snapshot = structuredClone(atlas);
  const Overlay = overlayHost({ loadRoutes: async () => snapshot, kvGetString: async () => '1-1' });
  const page = await openOverlay(Overlay);
  page.select('A');
  const original = page.encounters;
  snapshot = structuredClone(snapshot);
  snapshot.maps[0].nodes[1].enemies[0].count += 123;
  page.select('A');
  assert.equal(page.encounters, original);
  page.aboutToDisappear();
  const second = await openOverlay(Overlay);
  second.select('A');
  assert.equal(second.encounters, original + 123);
});

test('route search rejects excessive expansion and depth without returning partial probabilities', () => {
  const graph = { id: '9-9', breakpoints: [], nodes: [], edges: [] };
  let previous = [''];
  for (let i = 0; i < 12; i++) {
    const next = ['A' + i, 'B' + i];
    for (const to of next) {
      graph.nodes.push({ id: to, type: 1, enemies: [] });
      for (const from of previous) graph.edges.push({ id: graph.edges.length, from, to });
    }
    previous = next;
  }
  assert.throws(() => predictRoute(graph, fleet('DD')), /search limit/);
  const chain = Array.from({ length: 65 }, (_, i) => ({ id: i, from: i ? String(i) : '', to: String(i+1) }));
  assert.throws(() => predictRoute({ ...graph, edges: chain }, fleet('DD')), /search limit/);
});

test('every stage terminates, every chosen edge exists, and fully quantified paths conserve probability', () => {
  const groups = ['DD', 'DE DE DE DE', 'CL DD DD DD DD', 'SS SS SS SS SS AS',
    'FBB FBB CV CL DD DD', 'CV CVL CL DD DD DD', 'CA CAV DD DD CL AV', 'CV CV CV CV CV CV'];
  const changed = structuredClone(atlas);
  for (const m of changed.maps) for (const n of m.nodes) for (const e of n.enemies) e.count++;
  for (const m of atlas.maps) {
    for (let stage = 1; stage <= m.breakpoints.length + 1; stage++) {
      const choices = new Map();
      const layout = predictRoute(m, null, choices, stage);
      for (const node of layout.nodes.filter(n => n.type === 91)) {
        const next = layout.edges.find(e => e.from === node.id);
        if (next) choices.set(node.id, next.to);
      }
      for (const types of groups) {
        for (const speed of [5, 10, 15, 20]) {
          const result = predictRoute(m, fleet(types, speed), choices, stage);
          const context = [m.id, stage, types, speed].join(' ');
          const updated = predictRoute(changed.maps.find(other => other.id === m.id), fleet(types, speed), choices, stage);
          assert.deepEqual(updated.paths, result.paths, context);
          assert.deepEqual(updated.edges, result.edges, context);
          assert.deepEqual(updated.nodes.map(n => n.probability), result.nodes.map(n => n.probability), context);
          assert.ok(result.paths.length > 0, context);
          for (const path of result.paths) {
            assert.ok(!path.pending && new Set(path.nodes).size === path.nodes.length, context);
            assert.ok(!layout.edges.some(e => e.from === path.nodes.at(-1)), context);
          }
          for (const item of result.edges.concat(result.nodes)) {
            assert.ok(item.probability === null || (item.probability >= 0 && item.probability <= 1 + 1e-10), context);
          }
          assert.ok(!result.nodes.some(n => n.reasons.includes('暂无带路规则')), context);
          if (result.paths.every(p => p.probability !== null)) {
            assert.ok(Math.abs(1 - result.paths.reduce((sum, p) => sum + p.probability, 0)) < 1e-10, context);
          }
        }
      }
    }
  }
});

test('a busy 2-4 preview still shows a label on each possible outgoing branch at phone width', () => {
  const { chartLayout } = load(path.join(routes, 'chart'));
  const result = predictRoute(map('2-4'), fleet('CV CVL CL DD DD DD'));
  const view = chartLayout(result, 320);
  assert.equal(view.labels.length, 10); // B, C, F, I and J have two active exits each.
});

test('4-5 waits for manual turns, remembers F after merging at H, sums edges only after routing', () => {
  const f = fleet('FBB FBB CV CL DD DD');
  const waiting = predictRoute(map('4-5'), f);
  assert.deepEqual(waiting.paths.map(p => p.nodes.at(-1)).sort(), ['A', 'C']);
  assert.ok(waiting.paths.every(p => p.pending && p.probability === 0.5));
  const choices = new Map([['A', 'D'], ['C', 'F'], ['I', 'J']]);
  const r = predictRoute(map('4-5'), f, choices);
  assert.equal(r.nodes.find(n => n.id === 'H').probability, 1);
  assert.deepEqual(r.paths.map(p => p.nodes.join('')).sort(), ['1ADHKT', '1CFIJHT']);
  assert.ok(r.paths.every(p => p.probability === 0.5 && !p.pending));
  choices.set('C', 'D');
  const both = predictRoute(map('4-5'), f, choices);
  assert.equal(both.edges.find(e => e.from === 'D' && e.to === 'H').probability, 1);
  assert.equal(both.nodes.find(n => n.id === 'K').probability, 1);
  assert.equal(both.nodes.find(n => n.id === 'T').probability, 1);
});

test('5-4 counts carriers of transport gear and 5-5 remembers M to avoid a loop', () => {
  const base = fleet('CA CA CL DD DD AO');
  base.ships[0].equipment = [{ id: 75 }, { id: 75 }, { id: 68 }];
  base.ships[1].equipment = [{ id: 75 }, { id: 68 }];
  const run = id => predictRoute(map(id), new RouteFleet(base.ships, base.scores));
  assert.equal(run('5-4').nodes.find(n => n.id === 'B').probability, 0);
  base.ships[2].equipment = [{ id: 75 }];
  assert.equal(run('5-4').nodes.find(n => n.id === 'B').probability, 1);
  base.ships[3].equipment = [{ id: 75 }];
  base.ships[3].type = ShipType.CV;
  assert.deepEqual(run('5-5').paths[0].nodes, ['1', 'A', 'C', 'E', 'G', 'I', 'M', 'L', 'N', 'O', 'S']);
});

test('5-6 uses the visible starts and does not expose future edges', () => {
  const f = fleet('FBB CV CL DD DD DD');
  const choices = new Map([['I', 'O'], ['O', 'Q']]);
  const phase = n => predictRoute(map('5-6'), f, choices, n);
  assert.ok(phase(1).nodes.every(n => n.id !== '2'));
  assert.ok(phase(1).edges.every(e => e.id < 18));
  assert.deepEqual(phase(3).paths[0].nodes, ['2', 'I', 'O', 'Q', 'Q2']);
  assert.deepEqual(phase(4).paths[0].nodes, ['2', 'I', 'O', 'Q', 'W', 'X', 'Z']);
});

test('6-4 and 6-5 choose a single origin, including flagship and special ship exceptions', () => {
  const f = fleet('CL BB BB AV DD DD', 5);
  assert.equal(predictRoute(map('6-4'), f).paths[0].nodes[0], '2');
  f.ships[1].name = '長門改二';
  f.ships[2].name = '陸奥改二';
  f.ships[3].name = '秋津洲改';
  assert.deepEqual(predictRoute(map('6-4'), f).paths[0].nodes, ['1', 'A', 'D', 'C', 'F', 'N']);
  const light = fleet('CL CA CA DD DD DD');
  assert.equal(predictRoute(map('6-4'), light).paths[0].nodes[1], 'B');
  const southern = predictRoute(map('6-5'), light);
  assert.deepEqual(southern.paths[0].nodes, ['2', 'B', 'F', 'I', 'J', 'M']);
  assert.equal(southern.nodes.find(n => n.id === '1').probability, 0);
});

test('7-1 light ASW fleet goes DEGHK, 7-3 unlocks Haguro and Kamikaze shortcut in phase two', () => {
  assert.deepEqual(predictRoute(map('7-1'), fleet('CL DD DD DD DD')).paths[0].nodes, ['1', 'D', 'E', 'G', 'H', 'K']);
  const f = fleet('CA CA DD DD DD');
  f.ships[0].name = '羽黒改二';
  f.ships[1].name = '足柄改二';
  f.ships[2].name = '神風改';
  const start = predictRoute(map('7-3'), f);
  assert.equal(start.nodes.some(n => n.id === 'P'), false);
  assert.deepEqual(predictRoute(map('7-3'), f, new Map(), 2).paths[0].nodes, ['1', 'A', 'C', 'I', 'M', 'P']);
});

test('deck 1 includes expansion radar, current speed and actual LoS, and skips incomplete snapshots', async () => {
  const base = path.join(root, 'ets/features');
  const ships = Array.from({ length: 6 }, (_, i) => ({
    uid: i + 1, masterId: i ? 12 : 11, speed: i === 1 ? 10 : 15,
    name: 'ship' + i, slotCount: 1, slots: [-1], exSlot: i === 5 ? 32 : -1, scoutCur: 36,
  }));
  const cache = {
    shipMasterStype: new Map([[11, 3], [12, 2]]), shipMasterNames: new Map(),
    slotItemIndex: new Map([[32, 42]]), slotItemEquipTypes: new Map([[42, 13]]),
    slotItemLos: new Map([[42, 0]]), slotItemLevels: new Map(),
  };
  const state = {
    getDeck: id => id === 1 ? { shipUids: [1, 2, 3, 4, 5, 6] } : null,
    getDeckShips: id => id === 1 ? ships : [], getShip: id => ships.find(s => s.uid === id),
    getAdmiral: () => ({ level: 80 }), getGameState: () => ({getState: () => cache}),
    getEscapedShipUids: () => [2], getCombinedFleetType: () => 0,
  };
  modules.set(path.join(base, 'state'), state);
  const los = path.join(base, 'calc/los');
  const calc = { ...load(path.join(los, 'los_types')), ...load(path.join(los, 'los_calculator')) };
  modules.set(path.join(base, 'calc'), calc);
  Object.assign(calc, load(path.join(los, 'los_services')));
  modules.set(los, calc);
  const { firstFleet } = load(path.join(routes, 'firstFleet'));
  const current = await firstFleet();
  assert.equal(current.radar, 1);
  assert.equal(current.speed, 10);
  assert.equal(current.scores[0], 4); // Six sqrt(36) contributions, no retreats, HQ penalty 32.
  assert.equal(predictRoute(map('3-2'), current).nodes.find(n => n.id === 'H').probability, 0.65);
  cache.slotItemIndex.clear();
  assert.equal(await firstFleet(), null);
  ships.pop();
  assert.equal(await firstFleet(), null);
});

test('all permanent maps validate topology and remove stray encounters reported at non-battle nodes', () => {
  assert.equal(atlas.maps.length, 37);
  let branches = 0, manual = 0, origins = 0;
  for (const m of atlas.maps) {
    const ids = new Set(m.nodes.map(n => n.id));
    assert.equal(ids.size, m.nodes.length);
    for (const e of m.edges) assert.ok((!e.from || ids.has(e.from)) && ids.has(e.to));
    if (m.edges.filter(e => !e.from).length > 1) origins++;
    const empty = predictRoute(m, null, new Map(), m.breakpoints.length + 1);
    assert.equal(empty.paths.length, 0);
    for (const n of empty.nodes) {
      if (m.edges.filter(e => e.from === n.id).length > 1) {
        if (n.type === 91) manual++; else branches++;
      }
      if ([0, 2, 3, 6, 8, 9, 90, 91].includes(n.type)) assert.deepEqual(n.enemies, [], m.id + n.id);
      if (n.type === 5) assert.ok(n.enemies.length, m.id + n.id);
      for (const encounter of n.enemies) {
        assert.ok(encounter.count > 0 && encounter.main.length > 0);
        for (const ship of encounter.main.concat(encounter.escort)) assert.ok(atlas.names[ship]);
      }
    }
  }
  assert.deepEqual([branches, manual, origins], [209, 12, 3]);
});

test('all regular map stages have explicit automatic branch handlers', () => {
  for (const m of atlas.maps) {
    for (let stage = 1; stage <= m.breakpoints.length + 1; stage++) {
      const limit = m.breakpoints[stage - 1] ?? Infinity;
      const choices = new Map();
      for (const node of m.nodes.filter(n => n.type === 91)) {
        const edge = m.edges.find(e => e.from === node.id && e.id < limit);
        if (edge) choices.set(node.id, edge.to);
      }
      const result = predictRoute(m, fleet('CV CVL CL DD DD DD'), choices, stage);
      const fallback = result.nodes.filter(n => n.reasons.includes('暂无带路规则'));
      assert.deepEqual(fallback, [], m.id + ' stage ' + stage);
      assert.ok(result.paths.length > 0, m.id + ' stage ' + stage + ' has no path');
    }
  }
});

test('game atlas uses a versioned local image first, ignores partial downloads, then requests only the game image', async () => {
  const cache = path.join(root, 'ets/features/resourceCache');
  const files = path.join(root, 'ets/features/routePrediction');
  const fsAdapter = {
    listFileSync: () => ['05_image.png__q__version=1', '05_image.png__q__version=2',
      '05_image.png__q__version=3.tmp', '05_image2.png', '04_image.png'],
    statSync: name => ({mtime: name.endsWith('1') ? 1 : 2, size: 32}),
    open: async name => ({fd: name}), closeSync: () => {},
    OpenMode: { READ_ONLY: 0 },
  };
  const requests = [];
  const http = {
    createHttp: () => ({
      request: async url => { requests.push(url); return {responseCode: 200, result: new ArrayBuffer(10)}; },
      destroy() {},
    }),
    RequestMethod: { GET: 0 }, HttpDataType: { ARRAY_BUFFER: 0 },
  };
  const images = {
    createImageSource: source => ({
      createPixelMap: async options => ({ source, ...options }), release: async () => {},
    }),
  };
  for (const base of [cache, files]) {
    modules.set(path.join(base, '@ohos.file.fs'), { default: fsAdapter });
    modules.set(path.join(base, '@ohos.net.http'), { default: http });
    modules.set(path.join(base, '@ohos.multimedia.image'), { default: images });
  }
  load(path.join(cache, 'assetCache')).initResourceCache('/data/files');
  const { mapBackground } = load(path.join(files, 'background'));
  const stored = await mapBackground(map('2-5'), 'https://game.invalid');
  assert.ok(stored.source.endsWith('/kcs2/resources/map/002/05_image.png__q__version=2'));
  assert.deepEqual(stored.desiredRegion, {x:1205, y:0, size:{width:1200, height:720}});
  assert.equal(requests.length, 0);
  fsAdapter.listFileSync = () => [];
  await mapBackground(map('3-2'), 'https://game.invalid');
  assert.deepEqual(requests, ['https://game.invalid/kcs2/resources/map/003/02_image.png']);
  assert.equal(await mapBackground(map('3-2'), null), undefined);
});

test('node details keep enemy formations separate from route probabilities and label rare samples', () => {
  const { nodeType, fleetNames, probabilityText, stageFor } = load(path.join(routes, 'display'));
  const e = map('1-1').nodes.find(n => n.id === 'C').enemies.find(e => e.main.length === 4);
  assert.equal(fleetNames(e.main, atlas.names), '軽巡ホ級、駆逐ハ級、駆逐ロ級 ×2');
  assert.equal(nodeType(91), '能动分歧');
  assert.equal(probabilityText(0.9375), '93.75%');
  assert.equal(probabilityText(null), '未知');
  assert.equal(probabilityText(0.000001), '<0.01%');
  assert.equal(stageFor(map('7-3'), { gaugeNum: 1, cleared: true }), 2);
  assert.equal(stageFor(map('5-6'), { gaugeNum: 2, cleared: false }), 3);
  assert.ok(map('5-6').nodes.find(n => n.id === 'Q1').range);
});

test('route markers use bundled node icons, including the second start and unknown types', () => {
  const { nodeIcon } = load(path.join(routes, 'display'));
  const { chartLayout } = load(path.join(routes, 'chart'));
  const expected = {
    0: 'start_1', 2: 'resource', 3: 'vortex', 4: 'battle', 5: 'boss', 6: 'landing', 7: 'air_battle',
    8: 'port', 9: 'resource', 10: 'air_strike', 11: 'night', 12: 'night_to_day', 13: 'map_main_17',
    14: 'empty', 15: 'map_main_18', 90: 'empty', 91: 'empty', '-1': 'unknown',
  };
  for (const [type, name] of Object.entries(expected)) {
    const file = nodeIcon(Number(type), '1');
    assert.equal(file, 'icons/node/' + name + '.png');
    assert.ok(fs.existsSync(path.join(root, 'resources/rawfile', file)), file);
  }
  assert.equal(nodeIcon(999, '2'), 'icons/node/unknown.png');
  const view = chartLayout(predictRoute(map('5-6'), null, new Map(), 4), 320);
  const second = view.nodes.find(n => n.id === '2');
  assert.equal(second.icon, 'icons/node/start_2.png');
  assert.ok(fs.existsSync(path.join(root, 'resources/rawfile', second.icon)));
  assert.equal(view.nodes.find(n => n.id === 'Q2').icon, 'icons/node/battle.png');
});

test('every visible node and ID is selectable and fork labels fit narrow and wide charts', () => {
  const { chartLayout, nearestNode } = load(path.join(routes, 'chart'));
  for (const m of atlas.maps) {
    const preview = predictRoute(m, fleet('CV CVL CL DD DD DD'), new Map(), m.breakpoints.length + 1);
    for (const width of [300, 320, 360, 720]) {
      const view = chartLayout(preview, width);
      for (const n of view.nodes) {
        assert.equal(nearestNode(view.nodes, n.x, n.y), n.id);
        assert.equal(nearestNode(view.nodes, n.idX, n.idY), n.id, m.id + '/' + n.id);
        assert.ok(n.idX >= 6 && n.idX <= width - 6 && n.idY >= 7 && n.idY <= width * 0.6 - 7);
        assert.ok(!view.labels.some(l => Math.abs(l.x - n.idX) < l.width / 2 + 5 && Math.abs(l.y - n.idY) < 14));
        assert.equal(n.x, n.model.x * width / 1200);
      }
      assert.equal(nearestNode(view.nodes, 0, 0), '');
      for (const label of view.labels) {
        assert.ok(label.x >= label.width / 2 && label.x + label.width / 2 <= width);
        for (const n of view.nodes) {
          assert.ok(Math.abs(n.x - label.x) > n.radius + label.width / 2 ||
            Math.abs(n.y - label.y) > n.radius + 8, [m.id, n.id, label.text].join(' '));
        }
      }
      if (m.id === '1-1') assert.deepEqual(view.labels.map(l => l.text).sort(), ['45%', '55%']);
    }
  }
});
