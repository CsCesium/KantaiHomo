const assert = require('node:assert/strict');
const { test } = require('node:test');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const raw = 'entry/src/main/resources/rawfile/data/expedition_req.json';
const feature = 'entry/src/main/ets/features/expedition/';
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
function compile(source, imports = {}) {
  const target = {};
  const js = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
  } }).outputText;
  new Function('require', 'exports', js)(name => {
    assert.ok(name in imports, 'Unexpected dependency ' + name);
    return imports[name];
  }, target);
  return target;
}
const imports = {
  '../../domain/models/struct/slotitem': compile(read('entry/src/main/ets/domain/models/struct/slotitem.ts')),
};
const { validateExpeditions } = compile(read(feature + 'expeditionRules.ts'));
const { evaluateExpedition, expeditionConditionLines } = compile(read(feature + 'expeditionCheck.ts'), imports);
const { missions } = validateExpeditions(JSON.parse(read(raw)));
const byId = id => structuredClone(missions.find(row => row.id === id));

function fleet(types, { level = 100, morale = 60, drums = 0, sparkle = 6 } = {}) {
  const st = { decks: [{ deckId: 2, shipUids: [] }], ships: new Map(), shipMasterStype: new Map(),
    slotItemIndex: new Map(), slotItemEquipTypes: new Map(), slotItemAsw: new Map() };
  types.forEach((type, i) => {
    const id = i + 1;
    st.decks[0].shipUids.push(id);
    st.shipMasterStype.set(id, type === 27 ? 7 : type);
    const slots = [];
    for (let j = i; j < drums; j += types.length) {
      slots.push(100 + j);
      st.slotItemIndex.set(100 + j, 75);
    }
    st.ships.set(id, { masterId: id, name: type === 27 ? '大鷹' : '舰' + id,
      level, cond: i < sparkle ? morale : 40, needsResupply: false,
      fireCur: 150, aaCur: 150, aswCur: 150, scoutCur: 150, slotCount: slots.length, slots, exSlot: -1 });
  });
  return st;
}

test('both views use all alternatives, even when an ID previously had a local override', () => {
  const multi = missions.filter(m => m.required_shiptype_schemes);
  assert.equal(multi.length, 10);
  for (const req of multi) {
    const lines = expeditionConditionLines(req);
    const checked = evaluateExpedition(req, 2, fleet([])).items.find(item => item.schemes.length);
    assert.equal(checked.schemes.length, req.required_shiptype_schemes.length);
    for (const option of checked.schemes) assert(lines.some(line => line.endsWith(option.text)));
  }
  const req = byId(4);
  const st = fleet([27, 1, 1]);
  assert(evaluateExpedition(req, 2, st).ok);
  req.required_shiptype_schemes = [[{ shiptype: [2], count: 3 }]];
  assert.equal(evaluateExpedition(req, 2, st).ok, false);
  assert(expeditionConditionLines(req).some(line => line.includes('驱逐3')));
  req.required_shiptype_schemes = [[{ shiptype: [7], count: 1 }, { shiptype: [27], count: 1 }]];
  assert.equal(evaluateExpedition(req, 2, st).ok, false, 'cannot double-count a CVE');
});

test('morale, extra stats, flagship and drum values come from the selected row', () => {
  const req = byId(1);
  const st = fleet([3, 2], { morale: 27 });
  assert.equal(evaluateExpedition(req, 2, st).ok, false);
  req.morale_min = 27;
  assert(evaluateExpedition(req, 2, st).ok);
  req.flagship_shiptype = 2;
  req.fleet_lv = 201;
  req.required_extra = { firepower: 301, aa: 302, asw: 303, los: 304 };
  req.drum_ship_count = 1;
  req.drum_count = 2;
  const lines = expeditionConditionLines(req).join(' ');
  for (const label of ['旗舰 驱逐', '总 Lv≥201', '火力≥301', '对空≥302', '对潜≥303', '索敌≥304', '全员士气≥27', '鼓桶总数≥2']) {
    assert(lines.includes(label), label);
  }
  assert.equal(evaluateExpedition(req, 2, st).missing.length, 8);
  const drum = byId(37);
  const state = fleet([3, 2, 2, 2, 2, 2], { drums: 4, sparkle: 4 });
  const original = evaluateExpedition(drum, 2, state).bigSuccess;
  drum.big_success = { kind: 'drum', min: 3, max: 4 };
  assert(evaluateExpedition(drum, 2, state).bigSuccess.rate > original.rate);
  drum.big_success = { kind: 'flagship' };
  state.ships.get(2).level = 120;
  assert.equal(evaluateExpedition(drum, 2, state).bigSuccess.ok, false);
  drum.big_success = { kind: 'normal' };
  assert.equal(evaluateExpedition(drum, 2, state).bigSuccess.rate, 0);
});

// One-time migration comparison, independent of the checked-out B3 data and implementation.
if (process.env.KH_COMPARE_EXPEDITIONS) {
  test('all migrated missions match the previous calculator over representative fleets', () => {
    const previous = file => execFileSync('git', ['show', process.env.KH_COMPARE_EXPEDITIONS + ':' + file],
      { cwd: root, windowsHide: true, encoding: 'utf8' });
    const old = compile(previous(feature + 'expeditionCheck.ts'), imports);
    const baseline = JSON.parse(previous(raw));
    assert.deepEqual(missions.map(r => r.id), baseline.map(r => r.id));
    const fleets = [[], [2,2], [27,1,1], [3,2,2], [21,1,1], [2,1,1,1], [7,3,2,2,2,2], [27,2,2,2,2,2],
      [3,2,2,2,2,2], [5,5,2,2,2,2], [13,14,13,14,2,2], [16,10,11,18,2,2]];
    let checked = 0;
    for (const before of baseline) for (const types of fleets) for (const drums of [0,2,3,4,5,6,8,10]) {
      const st = fleet(types, { drums, level: drums ? 100 : 1, sparkle: drums % 7, morale: drums === 2 ? 12 : 60 });
      const initial = old.evaluateExpedition(before, 2, st);
      const migrated = evaluateExpedition(byId(before.id), 2, st);
      // Only the compact failure hint changed. Full scheme labels and match results must be identical.
      for (const out of [initial, migrated]) out.missing = out.missing.map(m => m.startsWith('编成') ? '编成' : m);
      assert.deepEqual(migrated, initial, 'mission ' + before.id);
      checked++;
    }
    console.log('Compared expedition results:', checked);
  });
}
