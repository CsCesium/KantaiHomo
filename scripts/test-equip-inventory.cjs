// node scripts/test-equip-inventory.cjs [path/to/typescript]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require(process.argv[2] || 'typescript');
const root = path.resolve(__dirname, '../entry/src/main/ets');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function compile(source, modules = {}) {
  const exports = {};
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(js, {
    exports, require(id) {
      assert.ok(Object.hasOwn(modules, id), 'Unexpected import ' + id);
      return modules[id];
    },
  });
  return exports;
}

const inventory = compile(read('features/panel/equipInventory.ts'));
const state = compile(read('features/state/game_state.ts'), {
  '../../domain/models': {}, '../../infra/storage/kv': {},
  '../../domain/service/sortie': { getSortieContext: () => null },
});
const pageSource = read('app/pages/components/info/EquipInfoPage.ets');
const logic = pageSource.slice(0, pageSource.indexOf('  @Builder'))
  .replace('@ComponentV2', '').replace('export default struct', 'export default class')
  .replace(/@(Local|Event) /g, '') + '\n}\nexport { levelStars, holderLabel };';
const { default: Page, levelStars, holderLabel } = compile(logic, {
  '../../../../features/state': state,
  '../../../../features/panel/equipInventory': inventory,
  '../../../../features/panel/panelConfig': {},
});
const raw = state.getGameState();
const stocks = page => Array.from(page.visibleEquips, item => item.stock);
const modelIds = page => stocks(page).map(stock => stock.masterId);

function openPage(t) {
  state.clearGameState();
  state.updateSlotItemEquipTypes([
    { id: 11, name: 'Gun', iconType: 1, equipType: 1, fire: 2 },
    { id: 12, name: 'Gun', iconType: 1, equipType: 1, fire: 3 },
    { id: 34, name: 'Plane', iconType: 6, equipType: 6, aa: 9 },
  ]);
  state.updateSlotItemIndex([
    { uid: 101, masterId: 12, level: 10 }, { uid: 102, masterId: 12, level: 10 },
    { uid: 103, masterId: 12, level: 6 }, { uid: 104, masterId: 12 },
    { uid: 105, masterId: 12, level: 0 }, { uid: 106, masterId: 11, level: 3 },
    { uid: 201, masterId: 34, alv: 7 }, { uid: 202, masterId: 34, alv: 4 },
    { uid: 203, masterId: 34, alv: 7 },
  ]);
  const snapshot = raw.getState();
  snapshot.ships.set(1, { uid: 1, name: '吹雪', level: 80, slots: [101, 102, -1], exSlot: 103 });
  snapshot.lbases.push({ areaId: 1, baseId: 1, name: '第一基地', squadrons: [
    { state: 1, slotId: 201 }, { state: 0, slotId: 202 },
  ] });
  const page = new Page();
  page.aboutToAppear();
  t.after(() => page.aboutToDisappear());
  return page;
}

test('one row per master, including identical names, with counts by star and holder', t => {
  const page = openPage(t);
  assert.deepEqual(modelIds(page), [11, 12, 34]);
  assert.equal(page.matchingCount, 9);
  const gun = stocks(page)[1];
  assert.equal(gun.total, 5);
  assert.equal(gun.equipped, 3);
  const levels = inventory.equipLevelRows(gun);
  assert.deepEqual(Array.from(levels, row => [levelStars(row.level), row.count, ...row.holders.map(holderLabel)]), [
    ['★MAX', 2, '吹雪 Lv.80  ×2'], ['★6', 1, '吹雪 Lv.80'], ['★0', 2, '未装备  ×2'],
  ]);
});

test('same-name ships remain separate and a changed owner refreshes an open row', t => {
  const page = openPage(t);
  page.toggleExpand(12);
  raw.getState().ships.set(2, { uid: 2, name: '吹雪', level: 80, slots: [-1], exSlot: 0 });
  state.patchShipSlot(2, 0, 102);
  assert.equal(page.expandedMasterId, 12);
  const holders = inventory.equipLevelRows(stocks(page)[1])[0].holders;
  assert.deepEqual(Array.from(holders, holder => holder.count), [1, 1]);
  page.toggleExpand(34);
  assert.equal(page.expandedMasterId, 34);
  page.toggleExpand(34);
  assert.equal(page.expandedMasterId, -1);
});

test('star and proficiency filters count individual matches without losing total ownership', t => {
  const page = openPage(t);
  page.setStatusFilter('kaisyuu');
  assert.deepEqual(modelIds(page), [11, 12]);
  assert.equal(page.matchingCount, 4);
  assert.equal(stocks(page)[1].total, 5);
  assert.deepEqual(Array.from(inventory.equipLevelRows(stocks(page)[1]), r => r.level), [10, 6]);
  page.setStatusFilter('mastered');
  assert.deepEqual(modelIds(page), [34]);
  const row = inventory.equipLevelRows(stocks(page)[0])[0];
  assert.equal(row.count, 3);
  assert.deepEqual(Array.from(row.holders, holderLabel), [
    '陆航 · 第一基地  熟MAX', '未装备  熟MAX', '未装备  熟4',
  ]);
  page.setStatusFilter('equipped');
  assert.equal(page.matchingCount, 4);
  page.setStatusFilter('spare');
  assert.equal(page.matchingCount, 5);
  assert.equal(stocks(page).find(s => s.masterId === 34).total, 3);
});

test('sort and search apply to grouped rows and hidden rows lose expansion', t => {
  const page = openPage(t);
  for (const [sort, first] of [['count_desc', 12], ['level_desc', 12], ['alv_desc', 34], ['aa_desc', 34]]) {
    page.setSortKey(sort);
    assert.equal(modelIds(page)[0], first);
  }
  page.toggleExpand(34);
  page.setTypeFilter('i-1');
  assert.equal(page.expandedMasterId, -1);
  assert.deepEqual(modelIds(page), [11, 12]);
  page.setSearch(' PLANE ');
  assert.deepEqual(modelIds(page), [34]);
  assert.equal(page.matchingCount, 3);
  page.setSearch('absent');
  assert.equal(page.matchingCount, 0);
});

test('pagination counts models and live updates keep the expanded second batch', t => {
  const page = openPage(t);
  state.updateSlotItemIndex(Array.from({ length: 60 }, (_, i) => ({ uid: 500 + i, masterId: 700 + i })));
  assert.equal(page.renderedEquips.length, 60);
  page.loadMoreEquips();
  assert.equal(page.renderedEquips.length, 63);
  assert.equal(page.renderedEquips.at(-1).name, '未知装备');
  page.toggleExpand(759);
  state.updateSlotItemIndex([{ uid: 700, masterId: 759, level: 2 }]);
  assert.equal(page.renderedEquips.at(-1).stock.total, 2);
  assert.equal(page.expandedMasterId, 759);
});

test('equipment locks, development, disposal and refits refresh the spare inventory immediately', async () => {
  state.clearGameState();
  let handler;
  const { patchEquipment }=compile(read('features/router/handlers/slotitem.ts'), {
    '../../state':state,'../../../domain/models':{},
    '../persist/registry':{registerHandler:(_,h)=>{handler=h;}},
  });
  await handler.handle({type:'SLOTITEMS_UPDATE',payload:[{uid:1,masterId:19,locked:true}]},{});
  const s=raw.getState();
  assert.equal(s.slotItemLocks.get(1),true);
  patchEquipment('/api_req_kaisou/lock',{api_locked:0},1,'');
  assert.equal(s.slotItemLocks.get(1),false);
  patchEquipment('/api_req_kousyou/createitem',{api_get_items:[{api_id:2,api_slotitem_id:20}]},0,'');
  assert.equal(s.slotItemLocks.get(2),false);
  patchEquipment('/api_req_kousyou/remodel_slot',{api_use_slot_id:[2],api_after_slot:{api_id:1,api_slotitem_id:19,api_level:1}},0,'');
  assert.equal(s.slotItemIndex.has(2),false);
  assert.equal(s.slotItemLocks.get(1),false);
  patchEquipment('/api_req_kousyou/destroyitem2',{},0,'1');
  assert.equal(s.slotItemIndex.size,0);
  assert.equal(s.slotItemLocks.size,0);
});

test('partial updates preserve copies and full inventory events remove discarded copies', async t => {
  const page = openPage(t);
  state.updateSlotItemIndex([{ uid: 101, masterId: 12, level: 5 }]);
  assert.equal(page.matchingCount, 9);
  let handler;
  compile(read('features/router/handlers/slotitem.ts'), {
    '../../state': state,
    '../../../domain/models': {},
    '../persist/registry': { registerHandler: (_, h) => { handler = h; } },
  });
  await handler.handle({ type: 'SLOTITEMS_UPDATE', payload: [{ uid: 104, masterId: 12 }] }, {});
  assert.equal(page.matchingCount, 1);
  assert.equal(stocks(page)[0].total, 1);
  assert.equal(raw.getState().slotItemLevels.has(101), false);
  assert.equal(raw.getState().slotItemAlvs.has(201), false);
  await handler.handle({ type: 'SLOTITEMS_UPDATE', payload: [] }, {});
  assert.equal(page.visibleEquips.length, 0);
});
