// node scripts/test-air-simulation.cjs [path/to/typescript]
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require(process.argv[2] || 'typescript');
require.extensions['.ts'] = (mod, name) => {
  const result = ts.transpileModule(fs.readFileSync(name, 'utf8'), {
    fileName: name,
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  });
  mod._compile(result.outputText, name);
};
const feature = (name) => require('../entry/src/main/ets/features/' + name);
const air = (name) => feature('airSimulation/' + name);
const { prepare, checkCatalog, buildPattern, dispatchIssue } = air('catalog');
const { begin, simulate, distribution, draw, probability } = air('engine');
const { stageOne, stageTwo, battery, stateOf, Wing, rollCut } = air('combat');
const atlas = require('../entry/src/main/resources/rawfile/data/routes.json');
const ref = require('../entry/src/main/resources/rawfile/data/air_factors.json');
const map = (id) => atlas.maps.find((m) => m.id === id);
const plane = (type = 8, count = 18, aa = 4, more = {}) => ({
  label: '#' + type,
  owner: 'Akagi',
  type,
  count,
  power: Array.from({ length: count + 1 }, (_, n) => Math.floor(Math.sqrt(n) * aa)),
  ...more,
});
const force = () => ({
  planes: [plane(6, 36, 12), plane()],
  guns: [{ weight: 50, fleet: 8 }],
  cuts: [],
  bases: [],
  combined: false,
  warnings: [],
});
const trip = () => ({ map: map('6-5'), path: ['1', 'A', 'C', 'D', 'G', 'M'], stage: 1, hq: 120, formations: {} });
const plan = () => prepare(trip(), force(), ref);
test('M1 full regular atlas references resolve and radii are independent of sample dates', () => {
  checkCatalog(ref);
  let n = 0;
  for (const m of atlas.maps)
    for (const node of m.nodes)
      for (const row of node.enemies) {
        assert.ok(Number.isFinite(buildPattern(row, ref).initial));
        n++;
      }
  assert.equal(n, 1811);
  assert.equal(Object.keys(ref.ships).length, 131);
  assert.equal(Object.values(ref.ships).filter((s) => s.estimated).length, 22);
  assert.equal(ref.radii['6-5'].M, 5);
  assert.throws(() => checkCatalog({ ...ref, radii: { a: { b: 0 } } }));
  assert.throws(() => checkCatalog({ ...ref, ships: { 1: { weight: 1 } } }));
});
test('M1 offline reduction rejects unknown equipment and broken radius references', async () => {
  const { build, reduceShip } = await import('./build-air-catalog.mjs');
  assert.throws(() => reduceShip({ _aa: 9, _equipment: [{ size: 4, equipment: 'unknown' }] }, {}));
  assert.throws(() => build({ maps: [{ id: 'x', nodes: [] }] }, {}, {}, { x: { H: 1 } }, 'v'));
  assert.equal(
    reduceShip(
      { _aa: 9, _equipment: [{ size: 4, equipment: 'f', estimation: true }] },
      { f: { _aa: 6, _type: 6 } }
    ).estimated,
    true
  );
});
test('M1 missing parameters stop at the gap, wrong difficulty cannot backfill', () => {
  const t = structuredClone(trip());
  const node = t.map.nodes.find((n) => n.id === 'D');
  node.enemies[0].main = [88888];
  const p = prepare(t, force(), ref);
  assert.deepEqual(
    p.battles.map((b) => b.id),
    ['A', 'C']
  );
  assert.match(p.blocked, /88888/);
  node.enemies.forEach((e) => (e.scope = { difficulties: ['甲'] }));
  t.difficulty = '乙';
  assert.match(prepare(t, force(), ref).blocked, /D 缺少/);
  assert.ok(p.battles[0].warnings.length);
});
test('M2 stage state thresholds and no engagement', () => {
  assert.deepEqual(
    [300, 299, 150, 149, 67, 66, 34, 33, 0].map((n) => stateOf(n, 100, true)),
    [0, 1, 1, 2, 2, 3, 3, 4, 4]
  );
  assert.equal(stateOf(0, 0, false), 5);
  assert.equal(
    stageOne(100, 4, false, () => 0),
    25
  );
  assert.equal(
    stageOne(100, 0, true, () => 0.9999),
    100
  );
  assert.equal(
    stageOne(100, 0, false, () => 0, 0.6),
    1
  );
});
test('M2 stage 2, formation, cut-in, combined and escort corrections', () => {
  const d = { weight: 40, fleet: 40 };
  const aa = (f, combined = false, raid = false) => battery([d], f, false, combined, raid);
  const roll = () => 0;
  const ci = { rate: 0.7, fixed: 5, multiplier: 1.5, priority: 1 };
  assert.equal(
    rollCut([ci], () => 0.8),
    undefined
  );
  assert.equal(rollCut([ci], roll), ci);
  const hit = stageTwo(100, aa(1), roll);
  assert.equal(hit, 35);
  assert.ok(stageTwo(100, aa(3), roll, ci) > hit);
  assert.equal(stageTwo(100, aa(1, true), roll), 28);
  assert.equal(stageTwo(100, aa(1, true, true), roll), 25);
  // Escort defense uses .48 in both cases: 9 proportional + 6 fixed + 1 guaranteed.
  for (const raid of [false, true]) {
    const escort = battery([{ ...d, escort: true }], 1, false, true, raid);
    assert.equal(stageTwo(100, escort, roll), 16);
  }
  assert.equal(stageTwo(2, aa(1), roll), 2);
});
test('M2 historical vs maximum draw uses the same observed frequencies for ties', () => {
  const rows = [
    { initial: 3, row: { count: 2 } },
    { initial: 5, row: { count: 1 } },
    { initial: 5, row: { count: 2 } },
  ];
  assert.deepEqual(distribution(rows, 'history'), [0.4, 0.6, 1]);
  const bounds = distribution(rows, 'maximum');
  assert.equal(draw(bounds, 0), 1);
  assert.equal(draw(bounds, 0.34), 2);
});
test('M2 seeded resume, no input mutation, reset between sorties and slot conservation', () => {
  const p = plan();
  assert.equal(p.blocked, '');
  const input = structuredClone(p);
  const run = (n) => simulate(p, begin(p, 'history'), n);
  const a = run(1000);
  assert.deepEqual(simulate(p, run(467), 533), a);
  assert.deepEqual(p, input);
  assert.equal(a.nodes[0].slots[1].before, 18000);
  a.nodes.forEach((b, i) => {
    assert.equal(
      b.picked.reduce((a, v) => a + v),
      1000
    );
    for (const ph of b.phases)
      assert.equal(
        ph.states.reduce((a, v) => a + v),
        1000
      );
    b.slots.forEach((slot, k) => {
      assert.equal(
        slot.remaining.reduce((a, v) => a + v),
        1000
      );
      assert.equal(
        slot.after,
        slot.remaining.reduce((a, v, j) => a + v * j, 0)
      );
      if (i) assert.equal(slot.before, a.nodes[i - 1].slots[k].after);
    });
  });
  assert.equal(a.bauxite, (54000 - a.nodes.at(-1).slots.reduce((s, x) => s + x.after, 0)) * 5);
});
test('M2 base dispatch validates both targets and carries planes between waves', () => {
  const f = force(),
    t = trip(),
    base = { id: 1, radius: 4, targets: ['G', 'M'], planes: [plane(47)] };
  f.bases = [base];
  assert.match(dispatchIssue(base, t, ref), /半径/);
  base.radius = 5;
  assert.equal(dispatchIssue(base, t, ref), '');
  const p = prepare(t, f, ref);
  const a = simulate(p, begin(p, 'maximum'), 120);
  assert.equal(a.nodes[3].slots[2].after, a.nodes[4].slots[2].before);
  assert.ok(a.nodes[4].slots[2].after < 18 * 120);
  base.targets = ['M', 'M'];
  const q = prepare(t, f, ref);
  const stats = simulate(q, begin(q, 'history'), 120).nodes.at(-1);
  assert.equal(stats.phases.length, 3);
  assert.ok(stats.phases[1].enemy >= stats.phases[2].enemy);
  base.targets[0] = 'E';
  assert.match(prepare(t, f, ref).blocked, /E/);
});
test('M2 raid omits ship AA on friendly planes, night skips, double phase and jets', () => {
  const p = plan();
  p.battles = p.battles.slice(0, 1);
  p.force.planes = [plane(57, 30, 8)];
  const run = (type) => {
    p.battles[0].type = type;
    return simulate(p, begin(p, 'history'), 100).nodes[0];
  };
  assert.equal(run(10).jetLoss, 0);
  assert.ok(run(7).jetLoss > 0);
  assert.equal(run(7).phases.filter((ph) => ph.kind === 'fleet').length, 2);
  assert.equal(run(7).phases.filter((ph) => ph.kind === 'fleetJet').length, 1);
  assert.equal(run(11).slots[0].after, 3000);
  assert.equal(probability(run(11).phases[0], 1), undefined);
  const w = new Wing([plane(6, 16, 8, { escort: true })]);
  assert.equal(w.power('main'), 0);
  assert.equal(w.power('withEscort'), 32);
});

const { nextStops, selectRoute, connected } = air('routing');
const { Runner, batch } = air('runner');
const { predictRoute } = feature('routePrediction/predict');
const { RouteFleet } = feature('routePrediction/fleet');
const { ShipType } = require('../entry/src/main/ets/domain/models/enums/ship_type');
const fleet = (names, score, radar = 0) =>
  new RouteFleet(
    names.split(' ').map((t, i) => ({
      name: t,
      type: ShipType[t],
      speed: 20,
      equipment: i < radar ? [{ id: 27, type: 12 }] : [],
    })),
    [40, 80, score, 160]
  );
test('M3 3-2 switches to likely path, 6-2 keeps an available unknown path and 6-5 marks a miss', () => {
  const m = map('3-2');
  const radar = predictRoute(m, fleet('CL DD DD DD DD DD', 50, 1));
  assert.equal(selectRoute(m, 1, [...'1CGHFL'], radar, false).path.join(''), '1CGFL');
  const choices = predictRoute(map('6-2'), fleet('FBB CV CA CL DD DD', 44));
  assert.equal(selectRoute(map('6-2'), 1, [...'1CEJK'], choices, false).path.join(''), '1CEJK');
  const low = predictRoute(map('6-5'), fleet('FBB CV CA CL DD DD', 49.99));
  assert.equal(selectRoute(map('6-5'), 1, trip().path, low, false).path.at(-1), 'K');
  const locked = selectRoute(map('6-5'), 1, trip().path, low, true);
  assert.equal(locked.path.at(-1), 'M');
  assert.match(locked.notice, /假想/);
  assert.ok(!connected(m, 1, ['1', 'L']));
  assert.deepEqual(nextStops(m, 1, []), ['1']);
});
test('M3 unresolved choice cannot start a simulation, no implicit initial selection', () => {
  const m = map('4-5'),
    p = predictRoute(m, fleet('FBB FBB CV CL DD DD', 45));
  assert.deepEqual(selectRoute(m, 1, [], p, false).path, []);
  assert.ok(p.paths.every((v) => v.pending));
});
test('M3 worker cancellation discards stale results, cache resumes both modes without duplicate samples', async () => {
  const p = plan();
  let exit,
    calls = 0;
  const runner = new Runner(async (plan, pair, n) => {
    if (!calls++) await new Promise((resolve) => (exit = resolve));
    return batch(plan, structuredClone(pair), n);
  }, 0);
  const old = runner.run(p, () => assert.fail('stale'));
  runner.cancel();
  exit();
  await old;
  const counts = [];
  await runner.run(p, (s) => {
    counts.push(s.history.trials);
    assert.equal(s.maximum.trials, s.history.trials);
  });
  assert.deepEqual(counts, [1000, 4000, 7000, 10000]);
  const mark = calls;
  await runner.run(p, (s) => assert.equal(s.history.trials, 10000));
  assert.equal(calls, mark);
  await runner.run(p, (s) => counts.push(s.history.trials), true);
  assert.equal(counts.at(-1), 100000);
});

const { positions, inventory, move, restore, eligibility, reconcile, draftKey, setEquipmentTables, baseKey } =
  air('inventory');
const { snapshot, virtualSpeed } = air('snapshot');
const setup = { decks: [1], area: 6, full: true, upper: false, virtual: true };
function port() {
  const ship = (uid, name) => ({
    uid,
    masterId: uid,
    name,
    level: 50,
    aaCur: 80,
    luckCur: 15,
    scoutCur: 65,
    slotCount: 2,
    speed: 10,
    slots: [1, 2],
    onslot: [9, 12],
    exSlot: -1,
  });
  const account = {
    mapGauges: [],
    combinedFleetType: 0,
    admiral: { memberId: 9, level: 120 },
    decks: [
      { deckId: 1, shipUids: [1] },
      { deckId: 2, shipUids: [2] },
    ],
    ships: new Map([
      [1, ship(1, 'CV')],
      [2, { ...ship(2, 'CA'), slots: [3, -1] }],
    ]),
    shipMasterSoku: new Map([[1, 10]]),
    shipMasterStype: new Map([
      [1, 11],
      [2, 5],
    ]),
    shipMasterCtype: new Map([[1, 22]]),
    shipMasterNames: new Map(),
    slotItemAa: new Map([
      [10, 10],
      [20, 4],
      [30, 8],
      [40, 3],
      [50, 3],
    ]),
    slotItemLos: new Map([
      [30, 8],
      [50, 9],
    ]),
    slotItemEvasion: new Map(),
    slotItemHit: new Map(),
    slotItemDistance: new Map([
      [40, 5],
      [50, 9],
      [10, 3],
    ]),
    slotItemIndex: new Map([
      [1, 10],
      [2, 20],
      [3, 30],
      [4, 40],
      [5, 50],
      [6, 10],
    ]),
    slotItemNames: new Map([
      [10, '烈风'],
      [20, '鱼雷机'],
      [30, '电探'],
      [40, '陆攻'],
      [50, '陆侦'],
    ]),
    slotItemIconTypes: new Map([[30, 11]]),
    slotItemLevels: new Map([[1, 10]]),
    slotItemAlvs: new Map([[1, 7]]),
    slotItemEquipTypes: new Map([
      [10, 6],
      [20, 8],
      [30, 12],
      [40, 47],
      [50, 49],
    ]),
    lbases: [
      {
        baseId: 1,
        areaId: 6,
        actionKind: 1,
        distanceBase: 5,
        distanceBonus: 2,
        squadrons: [
          { slotId: 4, state: 1, squadronId: 1, count: 12, maxCount: 18 },
          { slotId: 5, state: 1, squadronId: 2, count: 4, maxCount: 4 },
        ],
      },
    ],
  };
  setEquipmentTables({
    classes: { 11: { 6: 1, 8: 1, 12: 1 }, 5: { 12: 1 } },
    capacities: { 1: [18, 36], 2: [2, 2] },
    extra: [21],
  });
  return account;
}
test('M4 real inventory, active owner transfer, previous source, isolation and account-bound replay', () => {
  const state = port(),
    before = structuredClone(state),
    slots = positions(state, [1, 2], 6);
  const d = restore(9);
  const f = inventory(state, slots[0], '烈风', false);
  assert.equal(f.length, 2);
  assert.equal(f[0].uid, 6);
  assert.match(f[1].owner, /CV/);
  const draft = move(state, slots, d, 's1/1', 3);
  assert.equal(draft.edits.length, 2);
  assert.equal(draft.edits.find((e) => e.key === 's2/1').to, 0);
  assert.deepEqual(state, before);
  assert.throws(() => move(state, slots, d, 's1/1', 4));
  assert.throws(() => move(state, slots, d, 's1/增设', 1));
  assert.equal(restore(7, JSON.stringify(draft)).edits.length, 0);
  assert.notEqual(draftKey(9), draftKey(7));
  state.ships.get(2).slots[0] = -1;
  state.ships.get(1).slots[0] = 3;
  assert.deepEqual(reconcile(state, positions(state, [1, 2], 6), draft), { draft: d, conflicts: [] });
  state.slotItemIndex.delete(3);
  assert.ok(reconcile(state, slots, draft).conflicts.length);
});
test('M4 special equipment and expansion rules, no fallback when the ship overrides class', () => {
  const state = port(),
    [normal, , extra] = positions(state, [1], 6);
  const rules = {
    ships: { 1: { api_equip_type: { 6: [10], 12: null } } },
    classes: { 11: { 8: 1 } },
    extraShips: { 9: { api_ctypes: { 22: 1 } } },
    extra: [6],
  };
  assert.equal(eligibility(normal, 10, 6, rules), '');
  assert.equal(eligibility(normal, 11, 6, rules), '不适用');
  assert.equal(eligibility(normal, 20, 8, rules), '不适用');
  assert.equal(eligibility(extra, 9, 12, rules), '');
  assert.equal(eligibility(extra, 11, 12, rules), '不适用');
});
test('M4 slot power and inventory limits, live vs resupplied, base extension, fleet speed and LoS', () => {
  const s = port(),
    slots = positions(s, [1], 6),
    d = restore(9);
  d.assignments[baseKey(6, 1)] = { active: true, targets: ['M', 'M'] };
  const snap = (opts) => snapshot(s, slots, d, { ...setup, ...opts });
  const full = snap({}),
    live = snap({ full: false });
  const fighter = full.force.planes[0];
  assert.equal(fighter.count, 18);
  assert.equal(fighter.power[0], 0);
  assert.equal(fighter.power[18], Math.floor(12 * Math.sqrt(18) + 22 + Math.sqrt(10)));
  assert.equal(live.force.planes[0].count, 9);
  assert.equal(full.force.bases[0].radius, 7);
  assert.ok(snap({ upper: true }).force.planes[0].power.every((v, i) => v >= fighter.power[i]));
  const swapped = snapshot(s, slots, move(s, slots, d, 's1/1', 3), setup);
  assert.ok(swapped.fleet.scores[2] > full.fleet.scores[2]);
  assert.equal(swapped.fleet.radar, 1);
  assert.equal(
    virtualSpeed(10, 1, 11, 22, [
      { id: 33, level: 0 },
      { id: 87, level: 1 },
    ]),
    20
  );
  assert.equal(s.ships.get(1).slots[0], 1);
});

const { PackageStore, decodeBundle, conditions, packageStage } = air('packages');
const example = require('./fixtures/air-event.json');
// A fleet keeps its original equipment classification even after the tables arrive.
let coldStart;
test.before(() => {
  const s = port();
  coldStart = snapshot(s, positions(s, [1], 6), restore(9), setup);
  const bundled = (file) => require('../entry/src/main/resources/rawfile/data/' + file + '.json');
  feature('routePrediction/configIndex').installRouteConfig(bundled('route_config'));
  feature('calc/los/branchIndex').installLoSBranches(bundled('los_branches'));
  feature('calc/aaci/shipIndex').installAaciShips(bundled('aaci_ships'));
  feature('calc/aaci/aaci_types').installAaciParameters(bundled('aaci_parameters'));
});

test('M1 missing local tables leave radar forks unknown and identify missing anti-air cut-ins', () => {
  const pkg = decodeBundle(JSON.stringify(example));
  const prediction = predictRoute(pkg.graphs.sample, coldStart.fleet, new Map(), 2, conditions(pkg.rules.sample));
  assert.deepEqual(
    prediction.paths.map((p) => [p.nodes.at(-1), p.probability]),
    [['B', null], ['C', null]]
  );
  assert.ok(coldStart.force.warnings.some((w) => w.includes('对空 CI')));
  const s = port();
  const after = snapshot(s, positions(s, [1], 6), restore(9), setup);
  assert.equal(after.fleet.equipmentReady, true);
  assert.ok(!after.force.warnings.some((w) => w.includes('对空 CI')));
});

test('M5 stages, declared rules, difficulty and last-dance filters work without network', () => {
  const bundle = decodeBundle(JSON.stringify(example));
  const d = bundle.manifest.maps[0],
    m = bundle.graphs.sample;
  assert.equal(packageStage(d, { gaugeNum: 2 }), 2);
  assert.equal(packageStage(d, { gaugeNum: 2 }, 'transport'), 1);
  const route = (n, stage = 2) =>
    predictRoute(m, fleet('CL DD', 30, n), new Map(), stage, conditions(bundle.rules.sample)).paths[0].nodes;
  assert.deepEqual(route(1, 1), ['1', 'A']);
  assert.deepEqual(route(0), ['1', 'A', 'C']);
  assert.deepEqual(route(1), ['1', 'A', 'B']);
  const t = { ...trip(), map: m, path: route(1), event: true, difficulty: '甲', stage: 2, phase: '斩杀' };
  assert.equal(prepare(t, force(), bundle.catalog).blocked, '');
  assert.ok(prepare({ ...t, phase: '前哨' }, force(), bundle.catalog).blocked);
  assert.ok(prepare({ ...t, difficulty: '乙' }, force(), bundle.catalog).blocked);
  assert.throws(() => decodeBundle(JSON.stringify({ ...example, graphs: {} })));
});
test('M5 local test key only, failed signatures, incompatible version, cache failure, offline recovery', async () => {
  const crypto = require('node:crypto');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  function sign(data) {
    const payload = JSON.stringify(data);
    return { payload, signature: crypto.sign(null, Buffer.from(payload), privateKey).toString('base64') };
  }
  let pages = [],
    next = sign(example),
    fail = false,
    calls = 0;
  const ports = {
    verify: async (s, sig) => crypto.verify(null, Buffer.from(s), publicKey, Buffer.from(sig, 'base64')),
    read: async () => pages,
    commit: async (v) => {
      if (fail) throw Error('disk');
      pages = v;
    },
    pull: async () => {
      calls++;
      return next;
    },
  };
  const store = new PackageStore(ports);
  await store.check();
  await store.check();
  assert.equal(calls, 1);
  const initial = store.current;
  next = { ...next, payload: '{}' };
  await store.check(true);
  assert.match(store.message, /签名/);
  next = sign({ ...example, revision: 6, minEngine: 2 });
  await store.check(true);
  assert.equal(store.current, initial);
  next = sign({ ...example, revision: 6 });
  fail = true;
  await store.check(true);
  assert.equal(store.current, initial);
  fail = false;
  await store.check(true);
  assert.equal(store.current.revision, 6);
  next = sign(example);
  await store.check(true);
  assert.equal(store.current.revision, 6);
  pages[0].signature = 'no';
  const offline = new PackageStore(ports);
  await offline.restore();
  assert.equal(offline.current.revision, 5);
});

const { AirWorkspace, summary, difference } = air('workspace');
const { rows, breakdown, slotLines, enemyLines } = air('presentation');
const flush = () => new Promise((resolve) => setImmediate(resolve));
function workspace(state, mapId = '6-5', draft = restore(9), library) {
  const saves = [],
    emissions = [];
  const app = new AirWorkspace(
    state,
    map(mapId),
    1,
    atlas.names,
    ref,
    draft,
    async (plan, pair, n) => batch(structuredClone(plan), structuredClone(pair), n),
    () => emissions.push(app.view()),
    (d) => saves.push(structuredClone(d)),
    library
  );
  app.init([], new Map());
  return { app, saves, emissions };
}
test('M6 actual to draft comparison, two waves, slot details and invalid targets after changing route', async (t) => {
  const state = port(),
    original = structuredClone(state);
  const { app, saves } = workspace(state);
  t.after(() => app.close());
  assert.equal(app.view().selected.plan, undefined);
  app.setManual(true);
  for (const id of trip().path) app.step(id);
  assert.match(app.view().selected.plan.blocked, /两波/);
  app.concentrate();
  await flush();
  const { selected, virtual } = app.view();
  assert.equal(selected.results.history.trials, 1000);
  assert.equal(selected.results, virtual.results);
  assert.match(difference(selected, virtual, 1), /百分点/);
  const lagging = structuredClone(virtual);
  lagging.results.maximum.trials = 500;
  assert.equal(difference(selected, lagging, 1), '');
  assert.match(summary(selected, 1), /^M .*% \/ .*%$/);
  assert.deepEqual(
    rows(selected, 1, false).map((r) => r.id),
    ['A', 'C', 'D', 'G', 'M']
  );
  const detail = breakdown(selected, 'M', false).join(' ');
  assert.match(detail, /基地 1 第 2 波/);
  assert.match(detail, /攻击机全灭/);
  assert.match(detail, /铝耗/);
  assert.match(slotLines(selected, 'M', true)[0], /烈风.*初始 18/);
  assert.match(enemyLines(selected.plan.battles.at(-1), atlas.names)[0], /初始制空/);
  app.assign('s1/1', 6);
  await flush();
  const edit = app.view();
  assert.equal(edit.changes.length, 1);
  assert.ok(edit.selected.plan.force.planes[0].power[18] < edit.reference.plan.force.planes[0].power[18]);
  assert.notEqual(edit.selected.results, edit.reference.results);
  assert.equal(saves.at(-1).edits[0].to, 6);
  app.setPath(['1', 'A', 'C']);
  assert.match(app.view().selected.plan.blocked, /M 不在/);
  assert.equal(app.view().selected.results, undefined);
  app.assignment(1, 2, 'C');
  await flush();
  assert.equal(summary(app.view().selected, 1), '未到达 Boss');
  app.setFormation('', 3);
  assert.ok(app.view().selected.plan.battles.every((b) => b.formation === 3));
  app.restoreReal();
  assert.deepEqual(app.view().changes, []);
  assert.deepEqual(state, original);
});

test('M6 real equipment reconciliation, deletion, missing capacity and account change', () => {
  const s = port();
  const { app, saves } = workspace(s, '6-1');
  assert.equal(app.view().bases.length, 0);
  app.assign('s1/1', 6);
  s.ships.get(1).slots[0] = 6;
  app.refresh(s);
  assert.equal(saves.at(-1).edits.length, 0);
  app.assign('s1/1', 1);
  s.slotItemIndex.delete(1);
  app.refresh(s);
  assert.match(app.view().virtual.problem, /冲突/);
  assert.equal(app.view().reference.problem, '');
  app.restoreReal();
  assert.equal(app.view().conflicts.length, 0);
  assert.throws(() => app.refresh({ ...s, admiral: { memberId: 5 } }), /账号/);
  const noMax = port();
  setEquipmentTables({ classes: { 11: { 6: 1 } }, capacities: {} });
  const slots = positions(noMax, [1], 6);
  const draft = move(noMax, slots, restore(9), 's1/1', 6);
  const partial = snapshot(noMax, slots, draft, setup);
  assert.equal(partial.force.planes[0].count, 9);
  assert.match(partial.force.warnings[0], /无满载/);
  noMax.ships.get(1).onslot[0] = 0;
  assert.throws(() => snapshot(noMax, slots, draft, setup), /搭载数未知/);
});

test('M6 combined and seven-ship striking forces stay manual, fleets use different formations', (t) => {
  const s = port();
  s.combinedFleetType = 2;
  s.decks.push({ deckId: 3, shipUids: [3, 4, 5, 6, 7, 8, 9] });
  for (const uid of s.decks[2].shipUids) s.ships.set(uid, { ...s.ships.get(2), uid, slots: [-1, -1] });
  const { app } = workspace(s);
  t.after(() => app.close());
  assert.equal(app.manual, true);
  assert.equal(app.allowPrediction, false);
  app.setManual(false);
  app.setPath(trip().path);
  assert.equal(app.view().selected.plan.force.combined, true);
  assert.deepEqual(
    app.view().selected.plan.force.guns.map((g) => g.escort),
    [false, true]
  );
  assert.equal(app.formation('G'), 13);
  app.fleet(2);
  app.setPath(trip().path);
  assert.equal(app.view().selected.plan.force.guns.length, 7);
  assert.equal(app.formation('G'), 3);
  assert.equal(app.allowPrediction, false);
});

test('M6 event progress, explicit override, radar rerouting and missing difficulty', async (t) => {
  const s = port();
  s.mapGauges = [{ mapId: 901, gaugeNum: 2, difficulty: '甲' }];
  const pack = decodeBundle(JSON.stringify(example));
  const { app } = workspace(s, '1-1', restore(9), pack);
  t.after(() => app.close());
  app.selectMap(1);
  assert.equal(app.stage, 2);
  app.setPhase('斩杀');
  app.setPath(['1', 'A', 'C']);
  app.assign('s1/1', 3);
  await flush();
  assert.deepEqual(app.view().virtual.path, ['1', 'A', 'B']);
  assert.match(app.view().virtual.notice, /切换/);
  assert.deepEqual(app.view().reference.path, ['1', 'A', 'C']);
  assert.match(summary(app.view().virtual, 1), /^B /);
  assert.equal(difference(app.view().reference, app.view().virtual, 1), '');
  app.setStage(1);
  app.refresh(s);
  assert.equal(app.stage, 1);
  assert.equal(app.phase, '斩杀');
  app.followGame();
  assert.equal(app.stage, 2);
  assert.equal(app.phase, '');
  s.mapGauges[0].difficulty = '乙';
  app.refresh(s);
  assert.match(app.view().selected.problem, /缺少当前难度 乙/);
  assert.equal(app.view().selected.results, undefined);
  app.selectMap(1);
  assert.equal(app.view().selected.problem, '');
});

test('M6 mapinfo and start2 parsers carry difficulty, capacity and eligibility tables', () => {
  const { parseMapInfo } = feature('parsers/module/mapinfo');
  const { parseStart2 } = feature('parsers/module/start2');
  const dump = (url, data, requestBody = '') => ({
    url,
    requestBody,
    responseText: 'svdata=' + JSON.stringify({ api_data: data }),
  });
  const selected = parseMapInfo(
    dump('/api_req_map/select_eventmap_rank', { api_max_maphp: 4500 }, 'api_maparea_id=90&api_map_no=1&api_rank=3')
  )[0];
  assert.equal(selected.payload[0].difficulty, '乙');
  const progress = parseMapInfo(
    dump('/api_get_member/mapinfo', {
      api_map_info: [
        { api_id: 901, api_eventmap: { api_gauge_num: 2, api_selected_rank: 4, api_max_maphp: 5000 } },
      ],
    })
  )[0];
  assert.equal(progress.payload[0].difficulty, '甲');
  const events = parseStart2(
    dump('/api_start2/getData', {
      api_mst_ship: [{ api_id: 1, api_maxeq: [12, 34] }],
      api_mst_stype: [{ api_id: 11, api_equip_type: { 6: 1 } }],
      api_mst_equip_ship: { 1: { api_equip_type: { 6: [10] } } },
    })
  );
  const tables = events.find((e) => e.type === 'EQUIPMENT_TABLES').payload;
  assert.deepEqual(tables.capacities[1], [12, 34]);
  assert.deepEqual(tables.ships[1].api_equip_type[6], [10]);
  assert.equal(tables.classes[11][6], 1);
});

test('M6 every regular battle is reachable along an ordered route with finite dual-mode results', () => {
  const visited = new Set();
  assert.equal(atlas.maps.length, 37);
  for (const m of atlas.maps) {
    const stage = m.breakpoints.length + 1;
    const seen = new Set(),
      queue = [[]];
    for (const path of queue) {
      for (const id of nextStops(m, stage, path)) {
        if (seen.has(id)) continue;
        seen.add(id);
        const next = [...path, id];
        queue.push(next);
        if (!m.nodes.find((n) => n.id === id).enemies.length) continue;
        const p = prepare({ ...trip(), map: m, path: next, stage }, force(), ref);
        assert.equal(p.blocked, '', m.id + ' ' + next.join() + ' ' + p.blocked);
        assert.equal(p.battles.at(-1).id, id);
        for (const mode of ['history', 'maximum']) {
          const sample = simulate(p, begin(p, mode), 8);
          for (const ph of sample.nodes.at(-1).phases) {
            assert.ok(ph.ownAfter >= 0 && ph.ownAfter <= ph.own);
            assert.ok(ph.enemyAfter >= 0 && ph.enemyAfter <= ph.enemy);
            assert.equal(
              ph.states.reduce((a, b) => a + b),
              8
            );
          }
        }
        visited.add(m.id + '/' + id);
      }
    }
  }
  assert.equal(visited.size, 300);
});
test('M6 malformed packages cannot introduce cycles, wrong phases or unsupported rules', () => {
  const reject = (change) => {
    const bad = structuredClone(example);
    change(bad);
    assert.throws(() => decodeBundle(JSON.stringify(bad)));
  };
  reject((b) => b.graphs.sample.edges.push({ id: 5, from: 'B', to: 'A' }));
  reject((b) => (b.graphs.sample.nodes[2].enemies[0].scope.incomingEdges = [4]));
  reject((b) => (b.graphs.sample.nodes[2].enemies[0].scope.stages = [3]));
  reject((b) => (b.manifest.maps[0].stages[0].breakpoint = 6));
  reject((b) => (b.rules.sample[0].minShips = 6));
  reject((b) => (b.rules.sample[0].alternate = 'X'));
  const manual = structuredClone(example);
  manual.manifest.maps[0].ruleModule = 'manual';
  manual.rules = {};
  manual.catalog.ships = {};
  assert.equal(decodeBundle(JSON.stringify(manual)).manifest.maps[0].ruleModule, 'manual');
});
test('M6 incomplete choice, inactive bases and unrelated draft conflicts survive a refresh', () => {
  const m = map('4-5'),
    p = predictRoute(m, fleet('FBB FBB CV CL DD DD', 45));
  const pending = selectRoute(m, 1, p.paths[0].nodes, p, false);
  assert.equal(pending.pending, true);
  assert.deepEqual(pending.path, []);
  const s = port();
  const { app } = workspace(s);
  app.assignment(1, 2, 'M');
  s.lbases[0].actionKind = 2;
  app.refresh(s);
  app.virtual = true;
  assert.equal(app.view().bases[0].active, false);
  const draft = move(s, positions(s, [1], 6), app.draft, 's1/1', 6);
  s.ships.get(1).slots[0] = 3;
  const slots = positions(s, [1], 6);
  const changed = move(s, slots, draft, 's1/2', 0);
  assert.match(reconcile(s, slots, changed).conflicts.join(), /原装备已变更/);
  app.close();
});

// Run just the lifecycle methods and task boundary with fake platform services.
// No ArkUI layout, HarmonyOS runtime, production keys or network are involved.
function platformModule(relative, mocks, panel = false) {
  const { createRequire } = require('node:module');
  const name = path.resolve(__dirname, '../entry/src/main/ets', relative);
  let src = fs.readFileSync(name, 'utf8').replace('@Concurrent', '');
  if (panel) {
    src =
      src
        .slice(0, src.indexOf('@Builder'))
        .replace('struct AirSimulationPanel', 'class AirSimulationPanel')
        .replace(/@(ComponentV2|Local|Require|Param)\b/g, '') + '\n}';
  }
  const result = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true,
  });
  assert.deepEqual(result.diagnostics, []);
  const exports = {},
    local = createRequire(name);
  new Function('require', 'exports', result.outputText)((id) => mocks[id] ?? local(id), exports);
  return exports;
}
test('M6 panel lifecycle loads real catalog, dispatches batches, persists draft and isolates accounts', async (t) => {
  let state = port(),
    listener,
    workerCalls = 0;
  const data = new Map();
  let finishAaci;
  const aaci = new Promise((resolve) => (finishAaci = resolve));
  const deps = {
    '../../../../features/referenceData': { loadAaciData: () => aaci },
    '@ohos.taskpool': {
      default: {
        execute: async (fn, ...args) => {
          workerCalls++;
          return fn(...structuredClone(args));
        },
      },
    },
    '@ohos.util': {
      default: {
        TextDecoder: { create: () => ({ decodeToString: (bytes) => Buffer.from(bytes).toString('utf8') }) },
      },
    },
    '../../../../features/state': {
      getGameState: () => ({ getState: () => state }),
      subscribeGameState: (fn) => {
        listener = fn;
        return () => (listener = undefined);
      },
    },
    '../../../../infra/storage/kv': {
      kvGetString: async (k, d) => data.get(k) ?? d,
      kvSet: async (k, v) => {
        data.set(k, v);
      },
    },
  };
  deps['../../../../infra/work/AirBatch'] = platformModule('infra/work/AirBatch.ets', deps);
  const Panel = platformModule('app/pages/components/info/AirSimulationPanel.ets', deps, true).default;
  const panel = new Panel();
  panel.getUIContext = () => ({
    getHostContext: () => ({
      resourceManager: {
        getRawFileContent: async (file) =>
          fs.readFileSync(path.resolve(__dirname, '../entry/src/main/resources/rawfile', file)),
      },
    }),
  });
  panel.map = map('6-5');
  panel.aboutToAppear();
  t.after(() => panel.aboutToDisappear());
  await flush();
  assert.ok(!panel.view, 'do not start a simulation before the startup AACI tables settle');
  finishAaci(true);
  await flush();
  assert.ok(panel.view, panel.message);
  assert.equal(workerCalls, 0);
  panel.session.setManual(true);
  panel.session.setPath(trip().path);
  panel.session.concentrate();
  await flush();
  assert.equal(panel.node, 'M');
  assert.equal(panel.view.selected.results.history.trials, 1000);
  assert.ok(workerCalls > 0);
  panel.slot = 's1/1';
  panel.query = '烈风';
  panel.search();
  assert.equal(panel.items[0].uid, 6);
  panel.apply(6);
  await flush();
  assert.equal(JSON.parse(data.get(draftKey(9))).edits[0].to, 6);
  listener('all');
  assert.equal(panel.view.selected.path.at(-1), 'M');
  state = port();
  state.admiral.memberId = 7;
  listener('admiral');
  await flush();
  assert.equal(panel.view.changes.length, 0);
  assert.equal(panel.view.selected.results, undefined);
  assert.equal(panel.view.bases[0].targets[0], '');
  panel.airFactors = { ...ref, source: 'verified route snapshot' };
  panel.getUIContext = () => { throw Error('remote snapshot must not read bundled data'); };
  await panel.open(false);
  assert.equal(panel.session.catalog.source, 'verified route snapshot');
  panel.aboutToDisappear();
  assert.equal(listener, undefined);
});

test('M6 fixed enemy values, attack loss, AA cut-in and dual-mode sampling', () => {
  const p = plan();
  assert.deepEqual([...new Set(p.battles.at(-1).patterns.map((x) => x.initial))].sort(), [209, 312]);
  p.battles = p.battles.slice(-1);
  const battle = p.battles[0];
  p.force.cuts = [{ priority: 1, rate: 1, multiplier: 1.5, fixed: 4 }];
  const history = simulate(p, begin(p, 'history'), 10000).nodes[0];
  const max = simulate(p, begin(p, 'maximum'), 10000).nodes[0];
  const total = battle.patterns.reduce((sum, b) => sum + b.row.count, 0);
  assert.equal(max.phases[0].enemy, 312 * 10000);
  assert.equal(max.phases[0].cutIns, 10000);
  assert.ok(max.phases[0].enemyAfter < max.phases[0].enemy);
  battle.patterns.forEach((pattern, i) => {
    assert.ok(Math.abs(history.picked[i] / 10000 - pattern.row.count / total) < 0.02);
    if (pattern.initial < 312) assert.equal(max.picked[i], 0);
  });
});

test('S-01 a base with equipped but empty slots cannot launch in current-load mode', () => {
  const f = force();
  f.bases = [{ id: 1, radius: 5, targets: ['M', 'M'], planes: [plane(47, 0), plane(49, 0)] }];
  const journey = prepare(trip(), f, ref);
  assert.match(journey.blocked, /没有可出击/);
  assert.equal(journey.battles.length, 0);
});

test('S-01 a wiped first wave leaves the enemy intact on the skipped second wave', () => {
  const f = force();
  f.bases = [{ id: 1, radius: 5, targets: ['M', 'M'], planes: [plane(47, 1, 4)] }];
  const p = prepare(trip(), f, ref);
  let wiped = 0;
  for (let seed = 1; seed <= 64; seed++) {
    const boss = simulate(p, begin(p, 'maximum', seed), 1).nodes.at(-1);
    const [, first, second] = boss.phases;
    if (first.ownAfter === 0) {
      wiped++;
      assert.deepEqual(second.states, [0, 0, 0, 0, 0, 1]);
      assert.equal(second.enemy, first.enemyAfter);
      assert.equal(second.enemyAfter, first.enemyAfter);
      assert.equal(boss.slots.at(-1).after, 0);
    } else {
      assert.equal(second.states[5], 0);
    }
  }
  assert.ok(wiped > 0 && wiped < 64);
});

test('S-02 manual 4-5 checks speed after the chosen forks, including a revised branch', (t) => {
  const s = port();
  for (const [uid, id] of [
    [7, 33],
    [8, 34],
  ]) {
    s.slotItemIndex.set(uid, id);
    s.slotItemEquipTypes.set(id, 17);
    s.slotItemAa.set(id, 0);
  }
  Object.assign(s.ships.get(1), { slots: [7, 8], speed: 15 });
  const { app } = workspace(s, '4-5');
  t.after(() => app.close());
  app.setManual(true);
  for (const id of '1ADHT') app.step(id);
  app.assign('s1/2', 0);
  assert.deepEqual(app.view().virtual.path, [...'1ADHT']);
  assert.equal(app.view().reference.notice, '');
  assert.match(app.view().virtual.notice, /假想/);
  app.setPath([...'1ABEK']);
  assert.match(app.view().reference.notice, /假想/);
  assert.equal(app.view().virtual.notice, '');
  app.setPath([...'1CFIJHT']);
  assert.equal(app.view().reference.notice, '');
  assert.match(app.view().virtual.notice, /假想/);
  app.setPath([...'1CFI']);
  assert.equal(app.view().virtual.notice, '');
});

test('S-02 6-5 dropping a radar crosses the G gate and invalidates M only on the rerouted sortie', (t) => {
  const s = port();
  // Six bare scouts of 64 cancel the HQ120 penalty. Each radar adds 14.4 at coefficient 3.
  s.decks = [{ deckId: 1, shipUids: [1, 2, 3, 4, 5, 6] }];
  s.ships.get(1).scoutCur = 64;
  for (let uid = 2; uid <= 6; uid++) {
    const radar = uid <= 5 ? uid + 10 : -1;
    if (radar > 0) s.slotItemIndex.set(radar, 30);
    s.ships.set(uid, { ...s.ships.get(2), uid, masterId: uid, slots: [radar, -1], scoutCur: radar > 0 ? 72 : 64 });
    s.shipMasterStype.set(uid, uid === 2 ? ShipType.CA : ShipType.DD);
  }
  const { app } = workspace(s);
  t.after(() => app.close());
  app.setPath(trip().path);
  app.concentrate();
  app.assign('s2/1', 0);
  const v = app.view();
  assert.deepEqual(v.reference.path, trip().path);
  assert.equal(v.reference.plan.blocked, '');
  assert.deepEqual(v.virtual.path, [...'1ACDGK']);
  assert.match(v.virtual.notice, /低于 50.*切换/);
  assert.match(v.virtual.plan.blocked, /M 不在/);
  assert.deepEqual(v.bases[0].targets, ['M', 'M']);
  app.setManual(true);
  app.setPath(trip().path);
  assert.deepEqual(app.view().virtual.path, trip().path);
  assert.match(app.view().virtual.notice, /低于 50/);
  assert.equal(app.view().virtual.plan.blocked, '');
});

test('S-03 manual stages preserve legal paths and formations; a closed edge requests reselection', (t) => {
  const { app } = workspace(port(), '7-3');
  t.after(() => app.close());
  app.setManual(true);
  const path = [...'1ACD'];
  app.setPath(path);
  app.setFormation('', 3);
  app.setStage(1);
  assert.deepEqual(app.view().selected.path, path);
  app.setStage(2);
  assert.deepEqual(app.view().selected.path, path);
  assert.ok(app.view().selected.plan.battles.some((b) => b.formation === 3));
  app.step('G');
  assert.deepEqual(app.view().selected.path, [...path, 'G']);
  app.setStage(1);
  assert.deepEqual(app.view().selected.path, []);
  assert.match(app.view().selected.notice, /重选/);
  assert.equal(app.view().selected.results, undefined);
});

function eventWithSecondStageBranch() {
  const pkg = structuredClone(example);
  const graph = pkg.graphs.sample;
  pkg.manifest.maps[0].stages[0].breakpoint = 5;
  graph.breakpoints = [5];
  graph.nodes.push({ id: 'D', x: 530, y: 80, type: 1, enemies: [] });
  graph.edges.push({ id: 5, from: 'A', to: 'D' });
  return pkg;
}

test('S-03 prediction after a gauge rollback prefers the old Boss over a more likely route', (t) => {
  const pkg = eventWithSecondStageBranch();
  pkg.graphs.sample.edges.push({ id: 6, from: 'D', to: 'C' });
  pkg.rules.sample = [
    { at: 'A', stage: 2, to: 'D' },
    { at: 'A', stage: 1, to: 'B', alternate: 'C', percent: 80 },
  ];
  const s = port();
  s.mapGauges = [{ mapId: 901, gaugeNum: 2, difficulty: '甲' }];
  const { app } = workspace(s, '1-1', restore(9), decodeBundle(JSON.stringify(pkg)));
  t.after(() => app.close());
  app.selectMap(1);
  app.setPath([...'1ADC']);
  assert.deepEqual(app.view().selected.path, [...'1ADC']);
  s.mapGauges[0].gaugeNum = 1;
  app.refresh(s);
  assert.deepEqual(app.view().selected.path, [...'1AC']);
  assert.match(app.view().selected.notice, /阶段.*切换/);
  app.setStage(2);
  assert.deepEqual(app.view().selected.path, [...'1ADC']);
});

test('S-03 fork choices persist across unlocks only while their edge is valid', (t) => {
  const pkg = eventWithSecondStageBranch();
  pkg.graphs.sample.nodes.find((n) => n.id === 'A').type = 91;
  const { app } = workspace(port(), '1-1', restore(9), decodeBundle(JSON.stringify(pkg)));
  t.after(() => app.close());
  app.selectMap(1);
  app.choose('A', 'C');
  app.setPath([...'1AC']);
  app.setStage(2);
  assert.deepEqual(app.view().selected.path, [...'1AC']);
  app.choose('A', 'D');
  assert.deepEqual(app.view().selected.path, [...'1AD']);
  app.setStage(1);
  assert.deepEqual(app.view().selected.path, []);
  assert.match(app.view().selected.notice, /能动/);
  app.setStage(2);
  assert.equal(app.view().routes[0].path.pending, true);
});

test('S-04 fleet jets alone take the opening loss before normal AP is evaluated', () => {
  const p = plan();
  p.battles = p.battles.slice(-1);
  p.force.planes = [plane(57, 36, 8), plane(6, 36, 8)];
  const sample = simulate(p, begin(p, 'maximum'), 100);
  const boss = sample.nodes[0];
  const opening = boss.phases.find((ph) => ph.kind === 'fleetJet');
  assert.ok(opening);
  assert.deepEqual(opening.states, [100, 0, 0, 0, 0, 0]);
  assert.equal(opening.own, 4800);
  assert.ok(opening.ownAfter < opening.own);
  assert.ok(opening.jetLoss > 0);
  assert.equal(opening.enemy, 31200);
  assert.equal(opening.enemyAfter, opening.enemy);
  const main = boss.phases[0];
  assert.equal(main.kind, 'fleet');
  assert.equal(main.own, opening.ownAfter + 4800);
  assert.equal(main.enemy, opening.enemyAfter);
  assert.equal(main.states[4], 100);
  assert.equal(probability(main, 1), 0);
});

test('S-04 concentrated base jets open once per target, separated sorties open at both targets', () => {
  const f = force();
  f.bases = [
    { id: 1, radius: 5, targets: ['M', 'M'], planes: [plane(57, 18, 8)] },
    { id: 2, radius: 5, targets: ['C', 'M'], planes: [plane(57, 18, 8)] },
  ];
  const p = prepare(trip(), f, ref);
  const sample = simulate(p, begin(p, 'maximum'), 200);
  const atC = sample.nodes[1].phases.filter((ph) => ph.kind === 'baseJet');
  const boss = sample.nodes.at(-1);
  const openings = boss.phases.filter((ph) => ph.kind === 'baseJet');
  const waves = boss.phases.filter((ph) => ph.kind === 'base');
  assert.equal(atC.length, 1);
  assert.equal(openings.length, 2);
  assert.equal(waves.length, 3);
  assert.equal(openings[0].own, 33 * 200);
  assert.equal(openings[0].enemy, 318 * 200);
  assert.equal(openings[0].enemyAfter, waves[0].enemy);
  assert.equal(openings[0].ownAfter, waves[0].own);
  assert.equal(waves[0].ownAfter, waves[1].own);
  assert.equal(waves[1].enemyAfter, openings[1].enemy);
  assert.equal(openings[1].ownAfter, waves[2].own);
  assert.ok(openings[0].jetLoss > 0);
  assert.equal(boss.jetLoss, openings[0].jetLoss + openings[1].jetLoss);
  assert.equal(boss.phases[0].kind, 'fleet');
});

test('S-04 details keep translated phases in sortie order and report each jet loss separately (C-03)', () => {
  const f = force();
  f.planes = [plane(57, 36, 8)];
  f.bases = [{ id: 2, radius: 5, targets: ['M', 'M'], planes: [plane(57, 18, 8)] }];
  const p = prepare(trip(), f, ref);
  p.battles = p.battles.slice(-1);
  const sample = simulate(p, begin(p, 'maximum'), 100);
  for (const ph of sample.nodes[0].phases) ph.name = 'EN ' + ph.name;
  const lines = breakdown({ plan: p, results: { maximum: sample } }, 'M', true);
  assert.deepEqual(
    lines.slice(0, 5).map((l) => l.split(' · ')[0]),
    ['EN 基地 2 喷气强袭', 'EN 基地 2 第 1 波', 'EN 基地 2 第 2 波', 'EN 本队喷气强袭', 'EN 本队']
  );
  assert.match(lines[0], /平均损耗/);
  assert.match(lines[3], /平均损耗/);
  assert.match(lines[3], /无敌机拦截/);
});

test('S-04 sortie skips fleet openings over submarines, at air raids, and for escort-only jets', () => {
  const jets = force();
  jets.planes = [plane(57, 36, 8)];
  const sub = prepare({ ...trip(), path: ['2', 'B'] }, jets, ref);
  assert.equal(sub.blocked, '');
  const atB = simulate(sub, begin(sub, 'history'), 100).nodes[0];
  assert.equal(atB.jetLoss, 0);
  assert.equal(atB.phases[0].own, 4800);
  const route = prepare(trip(), jets, ref);
  const atG = simulate(route, begin(route, 'history'), 100).nodes[3];
  assert.equal(
    atG.phases.some((ph) => ph.kind === 'fleetJet'),
    false
  );
  jets.combined = true;
  jets.planes[0].escort = true;
  const p = prepare(trip(), jets, ref);
  const atM = simulate(p, begin(p, 'maximum'), 100).nodes.at(-1);
  assert.equal(atM.jetLoss, 0);
  assert.equal(atM.phases[0].own, 4800);
});

test('S-05 nested encounter groups use only the finest matching cohort for both modes', () => {
  const pkg = structuredClone(example);
  const a = pkg.graphs.sample.nodes.find((n) => n.id === 'A');
  const row = a.enemies[0];
  pkg.catalog.ships[9998] = { ...pkg.catalog.ships[9999], planes: [{ type: 6, count: 36, aa: 20 }] };
  a.enemies = [
    { ...row, count: 1000, main: [9998], scope: { difficulties: ['甲'] } },
    { ...row, count: 100, scope: { difficulties: ['甲'], incomingEdges: [2], stages: [1, 2] } },
    { ...row, count: 2000, main: [9998] },
    { ...row, count: 2400, main: [9998], scope: { difficulties: ['甲', '乙'] } },
    { ...row, count: 200, formation: 3, scope: { stages: [2, 1], incomingEdges: [2], difficulties: ['甲'] } },
  ];
  const pack = decodeBundle(JSON.stringify(pkg));
  const t = { ...trip(), map: pack.graphs.sample, path: ['1', 'A'], event: true };
  const pool = (difficulty) => prepare({ ...t, difficulty }, force(), pack.catalog).battles[0].patterns;
  for (const mode of ['maximum', 'history']) {
    const chosen = pool('甲');
    assert.deepEqual(
      chosen.map((p) => p.row.count),
      [100, 200]
    );
    assert.deepEqual(distribution(chosen, mode), [1 / 3, 1]);
  }
  assert.deepEqual(
    pool('乙').map((p) => p.row.count),
    [2400]
  );
  assert.deepEqual(
    pool('丙').map((p) => p.row.count),
    [2000]
  );
});

test('S-05 crossed overlapping scopes are rejected; disjoint cohorts remain usable', () => {
  const pkg = structuredClone(example);
  const m = pkg.graphs.sample;
  const a = m.nodes.find((n) => n.id === 'A');
  const row = a.enemies[0];
  a.enemies = [
    { ...row, scope: { difficulties: ['甲'], phases: ['斩杀', '前哨'] } },
    { ...row, scope: { difficulties: ['甲', '乙'], phases: ['斩杀'] } },
  ];
  const encode = () => decodeBundle(JSON.stringify(pkg));
  assert.throws(encode, /重叠/);
  const t = { ...trip(), map: m, path: ['1', 'A'], difficulty: '甲', phase: '斩杀', event: true };
  assert.match(prepare(t, force(), pkg.catalog).blocked, /重叠/);
  a.enemies[1].scope.difficulties = ['乙'];
  assert.doesNotThrow(encode);
  assert.equal(prepare(t, force(), pkg.catalog).battles[0].patterns.length, 1);
});

test('S-06 when the real base catches up, its old action stays cleared across later changes and reload', (t) => {
  for (const initial of [1, 2]) {
    const s = port();
    s.lbases[0].actionKind = initial;
    const { app, saves } = workspace(s);
    t.after(() => app.close());
    app.virtual = true;
    app.assignment(1, 2, 'M');
    app.assignment(1, -1, '');
    assert.equal(app.view().bases[0].active, initial !== 1);
    assert.equal(app.view().changes.length, 1);
    s.lbases[0].actionKind = initial === 1 ? 2 : 1;
    app.refresh(s);
    assert.deepEqual(app.view().changes, []);
    s.lbases[0].actionKind = initial;
    app.refresh(s);
    assert.equal(app.view().bases[0].active, initial === 1);
    const restored = workspace(s, '6-5', restore(9, JSON.stringify(saves.at(-1)))).app;
    t.after(() => restored.close());
    restored.virtual = true;
    assert.equal(restored.view().bases[0].active, initial === 1);
    assert.deepEqual(restored.view().bases[0].targets, ['M', 'M']);
  }
});

test('S-07 reverse dispatch is blocked without silently reordering either wave', (t) => {
  const { app } = workspace(port());
  t.after(() => app.close());
  app.setManual(true);
  app.setPath(trip().path);
  app.assignment(1, 0, 'M');
  app.assignment(1, 1, 'G');
  const view = app.view();
  assert.match(view.selected.plan.blocked, /第一波.*M.*第二波.*G.*重选/);
  assert.deepEqual(view.bases[0].targets, ['M', 'G']);
  assert.equal(view.selected.plan.battles.length, 0);
  assert.equal(view.selected.results, undefined);
  app.assignment(1, 0, 'G');
  assert.equal(app.view().selected.plan.blocked, '');
  app.assignment(1, 1, 'M');
  assert.equal(app.view().selected.plan.blocked, '');
});

/** Fixed one-sortie examples, calculated by hand. AA-weight 50 on our side,
 * 40 on theirs, no fleet bonuses/CI. Both sides start with 36 attackers
 * (60 AP). Escorts add 16 attackers (40 AP) and 9 fighters (30 AP).
 * Seed 102957 gives enemy Stage 1 rolls .1252/.1309 (no main loss);
 * main defends and both Stage 2 rolls succeed. Main enemy survivors:
 * 36-(9+10+1)=16 single, 36-(7+8+1)=20 combined, 36-(6+7+1)=22 combined raid.
 * The opposing escort fighter ends on 9 (denial) or 8 (parity). Our Stage 1
 * main roll is .3060 vs single, .3940 vs combined. Raids skip hostile AA.
 * A participating escort survives Stage 1 on 14, then loses 1+3 to the
 * enemy escort at factor .48 in a surface battle.
 */
function checkAirBattle(friendlyCombined, enemyCombined, raid, expected) {
  const f = force();
  f.combined = friendlyCombined;
  f.guns = [{ weight: 50, fleet: 0 }];
  f.planes = [plane(8, 36, 10)];
  if (friendlyCombined) {
    f.guns.push({ weight: 50, fleet: 0, escort: true });
    f.planes.push(plane(8, 16, 10, { owner: 'Escort', escort: true }));
  }
  const ship = { weight: 40, fleet: 0, estimated: false, planes: [{ type: 8, count: 36, aa: 10 }] };
  const escort = { ...ship, planes: [{ type: 6, count: 9, aa: 10 }] };
  const journey = structuredClone(trip());
  journey.path = ['1', 'A'];
  const node = journey.map.nodes.find((n) => n.id === 'A');
  node.type = raid ? 10 : 4;
  node.enemies = [{ count: 1, formation: enemyCombined ? 14 : 1, main: [1], escort: enemyCombined ? [2] : [] }];
  const p = prepare(journey, f, { ...ref, ships: { 1: ship, 2: escort } });
  for (const mode of ['history', 'maximum']) {
    const result = simulate(p, begin(p, mode, 102957), 1);
    const battle = result.nodes[0],
      ph = battle.phases[0];
    assert.deepEqual(
      [
        ph.own,
        ph.enemy,
        ph.states.indexOf(1),
        ph.ownAfter,
        ph.enemyAfter,
        battle.slots.map((s) => s.after),
        result.bauxite,
      ],
      expected,
      mode
    );
  }
}

// Expected: pre-AP, enemy pre-AP, state, post-AP, enemy post-AP, survivors, bauxite.
for (const [friendlyCombined, enemyCombined, raid, expected] of [
  [false, false, false, [60, 60, 2, 41, 40, [17], 95]],
  [false, false, true, [60, 60, 2, 54, 40, [30], 30]],
  [false, true, false, [60, 90, 3, 41, 74, [17], 95]],
  [false, true, true, [60, 90, 3, 51, 76, [27], 45]],
  [true, false, false, [60, 60, 2, 41, 44, [17, 16], 95]],
  [true, false, true, [60, 60, 2, 54, 46, [30, 16], 30]],
  [true, true, false, [100, 90, 2, 75, 72, [20, 10], 110]],
  [true, true, true, [100, 90, 2, 91, 74, [30, 14], 40]],
]) {
  const friendly = friendlyCombined ? 'combined' : 'single';
  const enemy = enemyCombined ? 'combined' : 'single';
  test('matrix ' + friendly + ' vs ' + enemy + (raid ? ' raid' : ' surface'), () => {
    checkAirBattle(friendlyCombined, enemyCombined, raid, expected);
  });
}

test('C-01 draft keys keep the v1 account namespace and use the shared storage key policy', () => {
  const { sanitizeUserKey } = require('../entry/src/main/ets/infra/storage/userKey');
  assert.equal(sanitizeUserKey('  port/17.a-B  '), 'port_17_a-B');
  assert.equal(sanitizeUserKey('  '), 'default');
  assert.equal(sanitizeUserKey('x'.repeat(65)), 'x'.repeat(64));
  assert.equal(draftKey(1234), 'air_draft_v1_1234');
  for (const id of [0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1, '9']) {
    assert.throws(() => draftKey(id), /同步母港/);
  }
});

test('C-04 difficulty selection and progress use the same four ranks and ignore invalid values', () => {
  const { parseMapInfo } = feature('parsers/module/mapinfo');
  const read = (url, data, requestBody = '') =>
    parseMapInfo({ url, requestBody, responseText: 'svdata=' + JSON.stringify({ api_data: data }) })[0].payload[0]
      .difficulty;
  for (const [rank, label] of [
    [1, '丁'],
    [2, '丙'],
    [3, '乙'],
    [4, '甲'],
    [0, undefined],
    [5, undefined],
    [true, undefined],
    ['1e0', undefined],
  ]) {
    assert.equal(
      read('/api_get_member/mapinfo', {
        api_map_info: [{ api_id: 901, api_eventmap: { api_selected_rank: rank, api_max_maphp: 1500 } }],
      }),
      label
    );
    assert.equal(
      read(
        '/api_req_map/select_eventmap_rank',
        { api_max_maphp: 1500 },
        'api_maparea_id=90&api_map_no=1&api_rank=' + rank
      ),
      label
    );
  }
});

test('C-04 slot details and replacement cost use fleet then each dispatched base in input order', () => {
  const f = force();
  f.planes = [plane(8, 36, 10, { label: 'CV' })];
  f.bases = [
    {
      id: 2,
      radius: 5,
      targets: ['M', 'M'],
      planes: [plane(47, 18, 8, { label: 'B2' }), plane(49, 4, 2, { label: 'B2 recon' })],
    },
    { id: 1, radius: 5, targets: ['C', 'M'], planes: [plane(47, 12, 4, { label: 'B1' })] },
  ];
  const p = prepare(trip(), f, ref);
  const result = batch(p, { history: begin(p, 'history', 1), maximum: begin(p, 'maximum', 2) }, 10);
  const l = { plan: p, results: result };
  for (const high of [true, false]) {
    assert.deepEqual(
      slotLines(l, 'M', high).map((line) => line.split('\n')[0]),
      ['CV · 初始 36', 'B2 · 初始 18', 'B2 recon · 初始 4', 'B1 · 初始 12']
    );
    const bauxite = high ? result.maximum.bauxite : result.history.bauxite;
    assert.equal(breakdown(l, 'M', high).at(-1), '截至此点预计补机铝耗 ' + (bauxite / 10).toFixed(1));
    assert.deepEqual(slotLines(l, 'X', high), []);
    assert.deepEqual(breakdown(l, 'X', high), []);
  }
});
test('S-06 partial supply data cannot confirm a saved standby order even when targeting changes', (t) => {
  const s = port();
  const before = workspace(s);
  before.app.virtual = true;
  before.app.assignment(1, -1, '');
  before.app.close();
  const full = s.lbases;
  const { parseLbas } = feature('parsers/module/lbas');
  s.lbases = parseLbas({
    url: '/api_req_air_corps/supply',
    requestBody: 'api_area_id=6&api_base_id=1',
    responseText: 'svdata={"api_data":{"api_plane_info":[]}}',
  })[0].payload;
  assert.equal(s.lbases[0].actionKind, -1);
  const { app, saves } = workspace(s, '6-5', restore(9, JSON.stringify(before.saves.at(-1))));
  t.after(() => app.close());
  app.virtual = true;
  app.assignment(1, 2, 'M');
  s.lbases = full;
  app.refresh(s);
  assert.equal(app.view().bases[0].active, false);
  assert.deepEqual(app.view().bases[0].targets, ['M', 'M']);
  assert.equal(saves.at(-1).assignments['b6-1'].active, false);
  s.lbases[0].actionKind = 0;
  app.refresh(s);
  assert.deepEqual(saves.at(-1).assignments['b6-1'], { targets: ['M', 'M'] });
});
test('S-03 7-5 keeps a selected endpoint before a newly unlocked pending fork', (t) => {
  const s = port();
  s.ships.get(1).speed = 15;
  const { app } = workspace(s, '7-5');
  t.after(() => app.close());
  const path = [...'1ABDEFJ'];
  app.choose('F', 'J');
  app.setPath(path);
  assert.deepEqual(app.view().selected.path, path);
  app.setStage(2);
  const v = app.view();
  assert.ok(v.routes.some((r) => r.path.pending && r.path.nodes.at(-1) === 'O'));
  assert.deepEqual(v.selected.path, path);
  assert.equal(v.selected.plan.battles.at(-1).id, 'J');
  app.choose('O', 'P');
  assert.deepEqual(app.view().selected.path, path);
});
