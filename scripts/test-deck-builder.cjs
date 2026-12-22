// node scripts/test-deck-builder.cjs [path/to/typescript]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require(process.argv[2] || 'typescript');
const root = path.resolve(__dirname, '../entry/src/main/ets');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

function compile(source, imports = {}) {
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require(id) {
    assert.ok(Object.hasOwn(imports, id), 'Unexpected import ' + id);
    return imports[id];
  } });
  return exports;
}
const builder = compile(read('features/panel/deckBuilder.ts'), {
  './panelConfig': compile(read('features/panel/panelConfig.ts'), { './equipmentClassification': {} }),
  '../state/strikingForce': compile(read('features/state/strikingForce.ts')),
});
const { buildDeckExport, deckExportChoices } = builder;

function fixture(sizes = [1]) {
  const ships = new Map();
  const decks = sizes.map((count, i) => {
    const shipUids = Array.from({ length: count }, (_, j) => 910001 + i * 10 + j);
    for (const uid of shipUids) {
      ships.set(uid, {
        uid, masterId: 983, name: 'Ship', level: 118, luckCur: 29, hpMax: 74, hpNow: 32, aswCur: 36,
        slotCount: 4, slots: [71001, -1, 71002, 71003, -1], exSlot: 71004, onslot: [0,0,0,18,0],
      });
    }
    return { deckId: i + 1, name: 'My private deck', shipUids };
  });
  return {
    admiral: { level: 112, nickname: 'private name', memberId: 88112233 },
    ships, decks, combinedFleetType: 0, lbases: [],
    slotItemIndex: new Map([[71001, 553], [71002, 122], [71003, 144], [71004, 42]]),
    slotItemLevels: new Map([[71001, 5], [71003, 10]]),
    slotItemAlvs: new Map([[71003, 7]]), slotItemEquipTypes: new Map([[144, 6]]),
  };
}

test('short predeck link and clipboard JSON preserve slots without leaking identifiers', () => {
  const state = fixture();
  const { url, json } = buildDeckExport(state, [1]);
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, 'https://noro6.github.io/kc-web/');
  assert.equal(parsed.searchParams.get('predeck'), json);
  assert.equal(parsed.hash, '');
  assert.deepEqual(JSON.parse(json), {
    version: 4, hqlv: 112,
    f1: { s1: { id: 983, lv: 118, luck: 29, hp: 74, asw: 36, exa: true, items: {
      i1: { id: 553, rf: 5 }, i3: { id: 122, rf: 0 }, i4: { id: 144, rf: 10, mas: 7, ac: 18 },
      ix: { id: 42, rf: 0 },
    } } },
  });
  assert.doesNotMatch(json, /private|88112233|910001|7100/);
});

test('long links round trip via the #import predeck object, with no query string', () => {
  const state = fixture([6,6,6,6]);
  state.combinedFleetType = 2;
  assert.deepEqual([...deckExportChoices(state).defaults], [1,2]);
  const { url, json } = buildDeckExport(state, [1,2,3,4]);
  const parsed = new URL(url);
  assert.equal(parsed.search, '');
  assert.ok(parsed.hash.startsWith('#import:'));
  const payload = JSON.parse(decodeURIComponent(parsed.hash.split('import:')[1]));
  assert.deepEqual(payload, { predeck: JSON.parse(json) });
  assert.equal(payload.predeck.f1.t, 2);
  assert.equal(payload.predeck.f4.s6.items.ix.id, 42);
  const solo = JSON.parse(buildDeckExport(state, [1]).json);
  assert.equal(solo.f1.t, undefined);
  assert.equal(solo.f2, undefined);
});

test('seven-ship striking force keeps f3, fifth slot, expansion and zero aircraft counts', () => {
  const state = fixture([1,0,7]);
  assert.deepEqual([...deckExportChoices(state).defaults], [3]);
  const ship = state.ships.get(state.decks[2].shipUids[6]);
  ship.slotCount = 5;
  ship.slots[4] = 71003;
  ship.luckCur = 0;
  const data = JSON.parse(buildDeckExport(state, [3]).json);
  assert.equal(data.f1, undefined);
  assert.equal(data.f3.s7.luck, -1);
  assert.equal(data.f3.s7.items.i5.ac, 0);
  assert.equal(data.f3.s7.items.ix.id, 42);
});

test('missing HQ and spent repair teams are omitted, empty expansion remains unlocked', () => {
  const state = fixture();
  state.admiral = null;
  const data = JSON.parse(buildDeckExport(state, [1], 0, new Set([71004])).json);
  assert.equal(data.hqlv, undefined);
  assert.equal(data.f1.s1.exa, true);
  assert.equal(data.f1.s1.items.ix, undefined);
  assert.equal(state.ships.get(910001).exSlot, 71004);
});

test('optional air bases are scoped to one area and retain squadron positions', () => {
  const state = fixture();
  state.lbases = [
    { areaId: 6, baseId: 2, actionKind: 2, squadrons: [{ squadronId: 3, slotId: 71003, count: 9 }] },
    { areaId: 5, baseId: 1, actionKind: 1, squadrons: [{ squadronId: 1, slotId: 71003, count: 18 }] },
    { areaId: 5, baseId: 2, actionKind: 0, squadrons: [] },
  ];
  assert.deepEqual([...deckExportChoices(state).areas], [5, 6]);
  assert.equal(JSON.parse(buildDeckExport(state, [1]).json).a2, undefined);
  const data = JSON.parse(buildDeckExport(state, [1], 6).json);
  assert.equal(data.a1, undefined);
  assert.deepEqual(data.a2, { mode: 2, items: { i3: { id: 144, rf: 10, mas: 7, ac: 9 } } });
});

test('empty selections and unsynced items or ships cannot produce misleading exports', () => {
  const state = fixture([0,1]);
  assert.deepEqual([...deckExportChoices(state).defaults], [2]);
  assert.throws(() => buildDeckExport(state, []), /选择/);
  assert.throws(() => buildDeckExport(state, [1]), /舰队/);
  assert.throws(() => buildDeckExport(state, [2], 6), /陆航/);
  state.slotItemIndex.clear();
  assert.throws(() => buildDeckExport(state, [2]), /装备/);
  state.ships.clear();
  assert.throws(() => buildDeckExport(state, [2]), /舰娘/);
});

test('panel opens externally only on request, and copies fresh JSON or URL without opening a browser', async () => {
  const state = fixture([1,1]);
  const copies = [], links = [];
  let listener;
  const source = read('app/pages/components/info/DeckExportPage.ets');
  const logic = source.slice(0, source.indexOf('  @Builder')).replace('@ComponentV2', '')
    .replace('export default struct', 'export default class').replace(/@(Local|Event) /g, '') + '\n}';
  const Page = compile(logic, {
    '../../../../features/panel/deckBuilder': builder,
    '../../../../features/state': { getGameState: () => ({ getState: () => state }),
      subscribeGameState: fn => { listener = fn; return () => { listener = null; }; } },
    '../../../../domain/service/sortie': { getSortieContext: () => null },
    '@kit.BasicServicesKit': { pasteboard: { MIMETYPE_TEXT_PLAIN: 'text/plain',
      createData: (mime, value) => ({ mime, value }),
      getSystemPasteboard: () => ({ setData: async data => copies.push(data) }) } },
  }).default;
  const page = new Page();
  page.getUIContext = () => ({ getHostContext: () => ({ openLink: async url => links.push(url) }),
    getPromptAction: () => ({ showToast() {} }) });
  page.aboutToAppear();
  assert.equal(copies.length + links.length, 0);
  page.toggle(1);
  await page.send('open');
  assert.equal(links.length, 0);
  page.toggle(2);
  state.ships.get(910011).level = 119;
  listener('ships');
  await page.send('json');
  await page.send('link');
  assert.equal(links.length, 0);
  assert.equal(copies[0].mime, 'text/plain');
  assert.equal(JSON.parse(copies[0].value).f2.s1.lv, 119);
  assert.equal(new URL(copies[1].value).searchParams.get('predeck'), copies[0].value);
  await page.send('open');
  assert.deepEqual(links, [copies[1].value]);
  page.getUIContext = () => ({ getHostContext: () => ({ openLink: async () => { throw Error(); } }) });
  await page.send('open');
  assert.match(page.error, /复制/);
  assert.equal(copies.length, 2);
  assert.equal(page.busy, false);
  page.aboutToDisappear();
  assert.equal(listener, null);
});
