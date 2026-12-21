// node scripts/test-battle-damage-control.cjs [path/to/typescript]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require(process.argv[2] || 'typescript');
const root = path.resolve(__dirname, '../entry/src/main/ets');
const modules = new Map();
function load(file) {
  if (modules.has(file)) return modules.get(file);
  const source = fs.readFileSync(path.join(root, file + '.ts'), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  modules.set(file, exports);
  vm.runInNewContext(code, {
    exports, AppStorage: { setOrCreate() {} },
    require: id => load(path.posix.join(path.posix.dirname(file), id)),
    console: { ...console, info() {} },
  }, { filename: file });
  return exports;
}

const handlers = {};
let risk, record;
modules.set('infra/storage/kv', {});
modules.set('domain/models', {
  ...load('domain/models/struct/sortie'), ...load('domain/models/struct/battle'),
  safeParseJson: JSON.parse,
});
const mapper = load('domain/models/mapper/battle');
Object.assign(modules.get('domain/models'), mapper);
const sortie = load('domain/service/sortie');
modules.set('domain/service', { ...sortie, ...load('domain/service/battle_prediction') });
const state = load('features/state/game_state');
modules.set('features/state', state);
const simulator = load('features/simulator/index');
modules.set('features/simulator', simulator);
modules.set('features/router/persist/registry', { registerHandler: (name, handler) => { handlers[name] = handler; } });
modules.set('features/calc', { isSpecialAttackApiCode: () => false });
modules.set('features/alerts/bus', { publishAlert() {} });
modules.set('features/alerts/lastBattleState', {
  setLastBattleHasTaihaRisk(value) { risk = value; }, setLastBattleTaihaShips() {},
});
load('features/router/handlers/battle');
const { normalizeBattleSegment } = load('domain/models/normalizer/battle');
const { buildEngagementSteps } = load('app/pages/components/info/sortieLogModel');
const send = (type, payload) => handlers[type].handle({ type, payload },
  { repos: { battle: { insert: async row => { record = mapper.rowToBattleRecord(row); } } } });

const hp = [5, 25, 14, 38, 12, 4];
const max = [16, 69, 62, 38, 33, 33];
function setup(ex = 42, slots = [], combined = false) {
  state.clearGameState();
  sortie.clearSortieContext();
  simulator.initBattlePredictionService(simulator.gameStateAdapter);
  const raw = state.getGameState().getState();
  const deck = deckId => {
    const ships = hp.map((hpNow, i) => ({
      uid: deckId * 10 + i, masterId: 100 + i, name: 'ship' + i, hpNow, hpMax: max[i], slots: [], exSlot: -1,
    }));
    raw.decks.push({ deckId, shipUids: ships.map(ship => ship.uid) });
    for (const ship of ships) raw.ships.set(ship.uid, ship);
    return { deckId, ships };
  };
  const main = deck(1);
  const escort = combined ? deck(2) : undefined;
  const target = (escort ?? main).ships[5];
  const items = [ex, ...slots].map((masterId, i) => ({ uid: 700 + i, masterId }));
  state.updateSlotItemIndex(items.filter(item => item.masterId > 0));
  target.exSlot = ex ? 700 : -1;
  target.slots = items.slice(1).map(item => item.uid);
  const ctx = sortie.startSortie({ api_maparea_id: 5, api_mapinfo_no: 3, api_cell_id: 16 },
    1, main, combined ? 1 : 0, escort);
  return { ctx, target };
}
function shell(...attacks) {
  return {
    api_at_list: attacks.map(() => 2), api_at_eflag: attacks.map(() => 1),
    api_sp_list: attacks.map(() => 5), api_df_list: attacks.map(hits => hits.map(() => 5)),
    api_damage: attacks, api_cl_list: attacks.map(hits => hits.map(() => 1)),
  };
}
const night = 'api_req_battle_midnight/sp_midnight';
const day = 'api_req_sortie/battle';
async function battle(apiPath, data) {
  const apiData = {
    api_deck_id: 1, api_f_nowhps: hp, api_f_maxhps: max,
    api_ship_ke: [1558,1558,1558,1526,1576,1576],
    api_e_nowhps: [130,130,130,80,37,37], api_e_maxhps: [130,130,130,80,37,37],
    ...data,
  };
  await send(apiPath.includes('midnight') ? 'BATTLE_NIGHT' : 'BATTLE_DAY', {
    apiPath, apiData, isPractice: apiPath.includes('practice'),
    segment: normalizeBattleSegment(apiPath, apiData),
  });
  return state.getBattleStatus();
}
const finish = () => send('BATTLE_RESULT', { result: { rank: 'A', mvp: { main: 1 }, exp: { base: 1 } } });

test('5-3 opening night: 4/33 HP, 61 damage, repair team in expansion slot', async () => {
  const { ctx, target } = setup(42, [122, 122, 129, 456]);
  const status = await battle(night, { api_hougeki: shell([61]) });
  const ship = status.friendMain.ships[5];
  assert.equal(ship.hpAfter, 6);
  assert.equal(ship.hpBefore, 4);
  assert.equal(ship.isTaiha, true);
  assert.equal(ship.isSunk, false);
  assert.equal(ship.hasSinkRisk, true);
  assert.equal(status.hasSunkRisk, false);
  assert.equal(status.friendMain.sunkCount, 0);
  assert.equal(state.getShipSpecialEquip(target.uid).hasDamageControl, false);
  await finish();
  assert.equal(risk, true);
  assert.equal(state.getBattleResult().friendMain.ships[5].hpAfter, 6);
  assert.equal(ctx.pendingHpPatches.find(p => p.uid === target.uid).hpNow, 6);
  assert.equal(record.hpEnd.friend.main.now[5], 6);
  assert.equal(buildEngagementSteps(record)[0].hpAfter, 6);
  assert.equal(state.getSlotItemMasterId(target.exSlot), 42);
  assert.equal(target.hpNow, 4);
});

test('expansion slot first, then normal slots in order, including duplicate master IDs', async () => {
  const { ctx, target } = setup(42, [11, 43, 42]);
  const a = await battle(day, { api_hougeki1: shell([4, 80]) });
  assert.equal(a.friendMain.ships[5].hpAfter, 6);
  assert.equal(a.friendMain.ships[5].hasSinkRisk, false);
  assert.equal(state.getShipSpecialEquip(target.uid).hasGoddess, true);
  const b = await battle('api_req_battle_midnight/battle', {
    api_f_nowhps: [...hp.slice(0, 5), 6], api_hougeki: shell([6], [3]),
  });
  assert.equal(b.friendMain.ships[5].hpAfter, 30);
  assert.equal(state.getShipSpecialEquip(target.uid).hasGoddess, false);
  assert.equal(state.getShipSpecialEquip(target.uid).hasDamageControl, true);
  await finish();
  assert.deepEqual([...ctx.usedDamageControlUids], [700, 702]);
  assert.equal(record.hpEnd.friend.main.now[5], 30);
  const steps = buildEngagementSteps(record);
  assert.deepEqual(Array.from(steps, step => step.hpAfter), [0, 6, 33, 30]);
  assert.equal(steps.some(step => step.sunk), false);
});

test('one normal-slot team cannot trigger twice across different nodes of a sortie', async () => {
  const { target } = setup(0, [42]);
  const a = await battle(day, { api_hougeki1: shell([2], [2], [1]) });
  assert.equal(a.friendMain.ships[5].hpAfter, 5);
  await finish();
  sortie.moveToNextCell({ api_cell_id: 17 });
  const b = await battle(night, { api_f_nowhps: [...hp.slice(0,5), 5], api_hougeki: shell([5]) });
  assert.equal(b.friendMain.ships[5].isSunk, true);
  assert.equal(b.friendMain.sunkCount, 1);
  assert.equal(b.hasSunkRisk, true);
  sortie.clearSortieContext();
  assert.equal(state.getShipSpecialEquip(target.uid).hasDamageControl, true);
});

test('combined fleet night damage restores only the targeted escort ship', async () => {
  setup(43, [], true);
  const status = await battle('api_req_combined_battle/sp_midnight', {
    api_f_nowhps_combined: hp, api_f_maxhps_combined: max, api_active_deck: [2, 1],
    api_hougeki: shell([61]),
  });
  assert.equal(status.friendMain.ships[5].hpAfter, 4);
  assert.equal(status.friendEscort.ships[5].hpAfter, 33);
  assert.equal(status.friendEscort.ships[5].isTaiha, false);
  await finish();
  assert.equal(record.hpEnd.friend.escort.now[5], 33);
  assert.equal(record.hpEnd.friend.main.now[5], 4);
});

test('torpedoes hitting simultaneously consume one item before the next phase', async () => {
  for (const attack of [
    { api_frai: [], api_erai: [5,5], api_eydam: [10,20], api_ecl: [1,1] },
    { api_erai_list_items: [[5,5]], api_eydam_list_items: [[10,20]], api_ecl_list_items: [[1,1]] },
  ]) {
    const { target } = setup(42, [43]);
    const status = await battle(day, { api_opening_flag: 1, api_opening_atack: attack, api_hougeki1: shell([2]) });
    assert.equal(status.friendMain.ships[5].hpAfter, 4);
    assert.equal(state.getShipSpecialEquip(target.uid).hasGoddess, true);
    await finish();
    const steps = buildEngagementSteps(record);
    assert.deepEqual(Array.from(steps, step => step.hpAfter), [0, 6, 4]);
    assert.equal(steps.some(step => step.sunk), false);
  }
});

test('airstrike uses the only team and another lethal hit is not covered', async () => {
  setup();
  const status = await battle(day, {
    api_kouku: { api_stage3: { api_fdam: [0,0,0,0,0,11], api_fbak_flag: [0,0,0,0,0,1] } },
    api_hougeki1: shell([7]),
  });
  assert.equal(status.friendMain.ships[5].isSunk, true);
  await finish();
  const steps = buildEngagementSteps(record);
  assert.deepEqual(Array.from(steps, step => step.hpAfter), [6, 0]);
  assert.deepEqual(Array.from(steps, step => step.sunk), [false, true]);
});

test('nonlethal damage, an already sunk ship and practice cannot consume equipment', async () => {
  for (const [apiPath, initial, damage] of [[day, 4, 3], [day, 0, 5], ['api_req_practice/battle', 4, 9]]) {
    const { ctx, target } = setup();
    await battle(apiPath, { api_f_nowhps: [...hp.slice(0, 5), initial], api_hougeki1: shell([damage]) });
    assert.equal(state.getShipSpecialEquip(target.uid).hasDamageControl, true);
    assert.equal(ctx.usedDamageControlUids?.size ?? 0, 0);
    assert.equal(simulator.getBattlePredictionService().getCurrentSnapshot().mainFleet[5].repairs.length, 0);
  }
});

test('a slot UID equal to a repair master ID does not prevent sinking', async () => {
  const { target } = setup(0);
  target.slots = [42, 43];
  state.updateSlotItemIndex([{ uid: 42, masterId: 122 }]);
  const status = await battle(night, { api_hougeki: shell([61]) });
  assert.equal(status.friendMain.ships[5].isSunk, true);
});
