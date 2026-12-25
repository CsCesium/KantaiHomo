// node scripts/test-ship-capabilities.cjs [path/to/typescript]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ts = require(process.argv[2] || 'typescript');
const root = path.resolve(__dirname, '../entry/src/main/ets');
const cache = new Map();
function load(name, base = root) {
  const resolved = path.resolve(base, name);
  const file = fs.existsSync(resolved + '.ts') ? resolved + '.ts' : path.join(resolved, 'index.ts');
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} }; cache.set(file, module);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  new Function('require','module','exports',code)(spec => load(spec,path.dirname(file)),module,module.exports);
  return module.exports;
}
const { detectAacis, matchesShipRestriction } = load('features/calc/aaci');
const { installAaciShips } = load('features/calc/aaci/shipIndex');
const aaciShips = require('../entry/src/main/resources/rawfile/data/aaci_ships.json');
installAaciShips(aaciShips);
const parameters = require('../entry/src/main/resources/rawfile/data/aaci_parameters.json');
const { installAaciParameters } = load('features/calc/aaci/aaci_types');
installAaciParameters(parameters);
const { buildShipCapabilityTags } = load('features/panel/shipCapabilityTags');
const { OpeningAswIndex } = load('features/panel/openingAswIndex');
const bundled = require('../entry/src/main/resources/rawfile/data/opening_asw.json');
const index = new OpeningAswIndex(bundled);
const { SlotItemEquipType: T, SlotItemIconId: I } = load('domain/models');
const eq = (id,type,aa=0,asw=0,icon=0,name='') => ({id,name,type:{equipType:type,iconId:icon},stats:{aa,asw,los:0}});
const gun = (id=122,aa=10) => eq(id,T.SmallCaliberMainGun,aa,0,I.HighAngleGun);
const radar = (id=27,aa=4) => eq(id,T.SmallRadar,aa);
const mg = (aa=9) => eq(131,T.AAGun,aa);
const types = (id,equips,ctype=0,stype=2) => detectAacis(id,stype,ctype,equips).map(a => a.typeId);
function context(id,stype,stat,equips=[],onslot=0) {
  return {shipMasterId:id,stype,ctype:0,aswCur:stat,
    slots:equips.map((_,i)=>i+1),onslot:equips.map(()=>onslot),exSlot:0,
    slotItemIndex:new Map(equips.map((e,i)=>[i+1,e.id])),
    slotItemEquipTypes:new Map(equips.map(e=>[e.id,e.type.equipType])),
    slotItemIconTypes:new Map(equips.map(e=>[e.id,e.type.iconId])),
    slotItemLos:new Map(),slotItemAa:new Map(equips.map(e=>[e.id,e.stats.aa])),
    slotItemAsw:new Map(equips.map(e=>[e.id,e.stats.asw])),
    slotItemNames:new Map(equips.map(e=>[e.id,e.name])),
  };
}
function asw(id,stype,stat,equips=[],onslot=0,rules=index) {
  return buildShipCapabilityTags(context(id,stype,stat,equips,onslot), rules).includes('先制対潜');
}
const sonar = eq(47,T.Sonar,0,10);

const special = load('features/calc/rate/special_attack_rate');
const { installSpecialAttacks, specialAttacksReady } = load('features/calc/rate/specialAttackIndex');
const attackTable = require('../entry/src/main/resources/rawfile/data/special_attacks.json');
const { ShipType: S } = load('domain/models');

function replaySpecialAttacks() {
  const hash = require('node:crypto').createHash('sha256');
  const hits = new Set();
  let cases = 0, matches = 0;
  const ids = [151, 152, 178, 184, 360, 364, 392, 439, 492, 541, 546, 571, 572, 573, 576, 577, 591, 592,
    593, 601, 602, 634, 635, 639, 640, 694, 697, 724, 733, 911, 913, 916, 918, 927, 935, 944, 949, 954, 969, 1496, 9000];
  const ship = (masterId, stype = 0, hpNow = 100) => ({ uid: masterId, masterId, stype, hpNow, hpMax: 100, level: 80 });
  const tail = [ship(9101, S.DD), ship(9102, S.DD), ship(9103, S.DD)];
  const contexts = [{}, { formation: 4 }, { formation: 2 }, { formation: 14, combinedType: 2, fleetRole: 'main' },
    { isPractice: true }, { isNightBattle: false }, { isPtNode: true }, { fleetRole: 'escort', combinedType: 1 }];
  const supply = { hasSubmarineSupplyMaterial: true };
  function record(ships, options = {}) {
    const attacks = special.detectFleetSpecialAttacks(ships, options);
    hash.update(JSON.stringify(attacks));
    attacks.forEach(type => hits.add(type));
    if (attacks.length) matches++;
    cases++;
  }
  for (const a of ids) {
    for (const stype of [0, S.BB, S.AS]) for (const level of [30, 31]) {
      const sub = [{ ...ship(a, stype), level }, ship(9104, S.SS), ship(9105, S.SS)];
      record(sub);
      record(sub, supply);
      record([...sub, ship(9106, S.SS, 25)], supply);
    }
    for (const b of ids) {
      const fleet = [ship(a), ship(b), ship(546), ...tail];
      for (const options of contexts) {
        record(fleet, options);
        record(fleet.slice(0, 5), options);
      }
      record(fleet, { triggeredShipUids: [a] });
      record(fleet.slice(0, 5), { triggeredShipCounts: new Map([[a, 3]]) });
      for (const hp of [0, 25, 26, 50, 51]) {
        record([ship(a, 0, hp), ...fleet.slice(1)]);
        record([ship(a), ship(b, 0, hp), ...fleet.slice(2)]);
      }
      for (const stype of [S.DD, S.BB, S.SS, S.CV]) {
        record([ship(a), ship(b, stype), ship(546), ...tail]);
        record([ship(a), ship(546), ship(b, stype), ...tail]);
      }
      for (const c of ids) record([ship(a), ship(b), ship(c), ...tail]);
    }
  }
  return { cases, matches, types: hits.size, digest: hash.digest('hex') };
}

test('special attack detection and priority match the pre-D5 implementation across all ten types', () => {
  installSpecialAttacks(attackTable);
  // Recorded from special_attack_rate.ts before extracting the two tables and inline partner sets.
  assert.deepEqual(replaySpecialAttacks(), { cases: 130175, matches: 19957, types: 10,
    digest: '531d9338ffda782a328b4972ef5f5461bb4fb5b1ec4eb8030cc1ad2fc9c654af' });
  for (const type of Object.values(special.SpecialAttackType)) {
    assert.deepEqual([...special.SPECIAL_ATTACK_FLAGSHIP_IDS[type]], attackTable.flagships[type]);
    assert.deepEqual(special.SPECIAL_ATTACK_PARTNER_SPECS[type].map(s => s.fleetIndex + 1),
      special.getAttackPositions(type).slice(1));
  }
});

test('fleet badges use updated flagship and partner IDs together while preserving battle conditions', t => {
  t.after(() => installSpecialAttacks(attackTable));
  const types = new Map();
  const mock = (name, exports) => {
    const key = path.join(root, name);
    const saved = cache.get(key);
    cache.set(key, { exports });
    t.after(() => saved ? cache.set(key, saved) : cache.delete(key));
  };
  mock('features/calc/index.ts', special);
  mock('features/state/index.ts', {
    getGameState: () => ({ getState: () => ({ shipMasterStype: types }) }),
    getBattleStatus: () => null, getSpecialAttackTriggeredShipCounts: () => new Map(),
    getSpecialAttackTriggeredShipUids: () => [], getUseItemCountByName: () => 1,
  });
  mock('domain/service/sortie.ts', { getSortieContext: () => null });
  const { detectSpecialAttackBadges } = load('features/panel/specialAttackBadge');
  const ships = (a, b, c = 546) => [a, b, c, 9201, 9202, 9203].map(masterId =>
    ({ masterId, uid: masterId, level: 70, hpNow: 100, hpMax: 100 }));
  const badges = (a, b, c, length = 6) => detectSpecialAttackBadges(ships(a, b, c).slice(0, length), 0);
  installSpecialAttacks(attackTable);
  assert.deepEqual(badges(9001, 9002), []);
  const next = structuredClone(attackTable);
  next.flagships.richelieu_touch.push(9001);
  next.partners.richelieu_touch[0].validMasterIds = [9002];
  next.flagships.warspite_touch.push(9003);
  next.yamatoPartners.push(9004);
  next.flagships.kongou_night_attack.push(9005);
  next.kongouExtras.push({ flagshipId: 9005, partnerIds: [9006] });
  next.extraBattleships.push(9007);
  next.flagships.submarine_fleet_attack.push(9008);
  next.partners.nelson_touch[1].validMasterIds = [9202];
  installSpecialAttacks(next);
  assert(specialAttacksReady());
  assert.deepEqual(badges(9001, 9002), ['法国砲撃']);
  assert.deepEqual(badges(9001, 392), []);
  assert.deepEqual(badges(9001, 9002, 546, 5), []);
  assert.deepEqual(badges(364, 9003), ['红茶砲撃']);
  assert.deepEqual(badges(911, 9004, 9007), ['大和摸(3)', '大和摸(2)']);
  assert.deepEqual(badges(546, 9004), []);
  assert.deepEqual(badges(9005, 9006, 546, 5), ['金剛突撃']);
  assert.deepEqual(badges(591, 9006, 546, 5), []);
  assert.deepEqual(badges(541, 9007), ['長門斉射']);
  types.set(9007, S.DD);
  assert.deepEqual(badges(541, 9007), []);
  assert.deepEqual(badges(571, 9007), ['NT']);
  types.set(9202, S.CV);
  assert.deepEqual(badges(571, 9007), []);
  types.set(9210, S.SS);
  types.set(9211, S.SS);
  assert.deepEqual(badges(9008, 9210, 9211, 3), ['潜水攻撃']);
  types.set(9008, S.DD);
  assert.deepEqual(badges(9008, 9210, 9211, 3), []);
  next.flagships.richelieu_touch.pop();
  next.kongouExtras[0].flagshipId = -1;
  assert.throws(() => installSpecialAttacks(next), /special attack/);
  assert.deepEqual(badges(9001, 9002), ['法国砲撃']);
});

function replayParameters() {
  const { getAllAaciTypesSorted, calcSingleAaciRate, calcCombinedAaciRate } = load('features/calc/aaci');
  const rows = getAllAaciTypesSorted();
  const hash = require('node:crypto').createHash('sha256');
  let cases = 0;
  for (const [i, info] of rows.entries()) {
    const { id, fixedBonus, variableBonus, baseRate, priority, description, shipRestriction } = info;
    hash.update(JSON.stringify([id, fixedBonus, variableBonus, baseRate, priority, description, shipRestriction]));
    for (const radar of [false, true]) for (const luck of [0, 50, 999]) for (const flag of [false, true]) {
      const pair = [{ info }, { info: rows[(i + 1) % rows.length] }];
      hash.update(JSON.stringify([calcSingleAaciRate(pair[0], radar, luck, flag),
        calcCombinedAaciRate(pair, radar, luck, flag)]));
      cases++;
    }
  }
  return { types: rows.length, cases, digest: hash.digest('hex') };
}

test('the pre-D4 parameter table, tie order, restrictions and rates match even when input is reversed', t => {
  t.after(() => installAaciParameters(parameters));
  // Captured before extracting AACI_DATABASE, including type 18 which the detector does not emit.
  const expected = { types: 49, cases: 588, digest: '45fdccfa04ec543d872e368ddc4bef631f49f6a33f5fddb73d4fb7299a1b7b8e' };
  assert.deepEqual(replayParameters(), expected);
  const reversed = structuredClone(parameters);
  reversed.types.reverse();
  installAaciParameters(reversed);
  assert.deepEqual(replayParameters(), expected);
});

test('a parameter change reaches fleet detection, ship details and rates without changing eligibility', t => {
  t.after(() => installAaciParameters(parameters));
  const { calcSingleAaciRate, calcCombinedAaciRate, getAaciInfo } = load('features/calc/aaci');
  const { detectShipAaciDetails } = load('features/panel/shipCapabilityTags');
  const equips = [gun(), gun(), radar()];
  const id = aaciShips.groups.AKIZUKI_CLASS[0];
  const before = types(id, equips);
  assert(before.length > 1);
  const type = before.at(-1);
  const restriction = getAaciInfo(type).shipRestriction;
  const next = structuredClone(parameters);
  const change = next.types.find(r => r.id === type);
  Object.assign(change, { fixedBonus: 11, variableBonus: 2.25, baseRate: 0.25, priority: 120.5, description: 'Updated' });
  installAaciParameters(next);
  const details = detectShipAaciDetails(context(id, 2, 0, equips));
  assert.deepEqual(details[0].info, { ...change, shipRestriction: restriction });
  assert.deepEqual(types(id, equips), [type, ...before.slice(0, -1)]);
  assert.deepEqual(types(id, []), []);
  assert.equal(calcSingleAaciRate(details[0]), 0.25);
  assert.equal(calcCombinedAaciRate(details.slice(0, 2)), 1 - 0.75 * (1 - details[1].info.baseRate));
  change.description = 'Bogus';
  next.types.at(-1).shipRestriction = 'any';
  assert.throws(() => installAaciParameters(next), /Invalid AACI/);
  assert.equal(getAaciInfo(type).description, 'Updated');
});

function replayAaci() {
  const { AaciShipRestriction, getAllAaciTypesSorted } = load('features/calc/aaci');
  const lists = aaciShips;
  const ids = [...new Set([...Object.values(lists.groups).flat(), 0, 699, 700, 1400])].sort((a, b) => a - b);
  const cases = [[2,0],[9,0],[10,0],[13,0],[14,0],[2,54],[2,91],[2,99],[8,67],[9,78],[2,88],[2,93],[2,108]];
  const director = eq(121,T.AADirector,3), shell = eq(12,T.AAShell,5), rocket = eq(274,T.AAGun,8);
  const large = id => eq(id,T.LargeCaliberMainGun,5);
  const loads = [[], [gun()], [gun(),gun()], [gun(),radar()], [gun(),gun(),radar()],
    [gun(533),gun(533),radar(),director], [gun(553),gun(553),director], [gun(533),mg(5),radar()],
    [gun(275),mg(),radar()], [gun(275),rocket,radar()], [gun(),mg(2),radar()], [gun(1,3),gun(1,3),director],
    [gun(308),gun(308)], [gun(308),gun(313)], [gun(313),gun(313),radar(307)],
    [gun(363),gun(363)], [gun(363),gun(362),radar(307)], [gun(362),gun(362)],
    [gun(464),gun(464),radar(142)], [rocket,shell,radar()], [large(502),mg(),radar()],
    [gun(529),radar()], [large(300),eq(191,T.AAGun,6),radar()], [mg()], [mg(2)],
    [large(1),shell,director,radar()], [gun(1,3),director,radar()], [mg(),mg(2),radar()],
    [gun(1,3),mg()], [gun(1,3),mg(2)], [gun(1,3),gun(1,3),gun(1,3)], [gun(1,3),gun(1,3),radar()],
  ];
  const hash = require('node:crypto').createHash('sha256');
  const restrictions = Object.values(AaciShipRestriction);
  const covered = new Set();
  let detections = 0, checks = 0;
  for (const id of ids) for (const [stype,ctype] of cases) {
    const mask = restrictions.map(r => matchesShipRestriction(r,id,stype,ctype));
    checks += mask.length;
    hash.update(JSON.stringify([id,stype,ctype,mask]));
    for (const equips of loads) {
      const hits = types(id,equips,ctype,stype);
      for (const hit of hits) covered.add(hit);
      hash.update(JSON.stringify(hits));
      detections++;
    }
  }
  return { detections, checks, covered: covered.size,
    missing: getAllAaciTypesSorted().filter(a => !covered.has(a.id)).map(a => a.id), digest: hash.digest('hex') };
}

test('AACI detections in priority order and all restriction checks match the pre-D3 implementation', () => {
  // 5bb892d defines type 18 in the metadata but never emits it. Keep that behavior during migration.
  assert.deepEqual(replayAaci(), {
    detections: 30784, checks: 33670, covered: 48, missing: [18],
    digest: 'f07581ec56d0d22e9581b33ded1c23185528c9a19b4d0c458d180a6f6fd93344',
  });
});

test('a new ship uses the same membership in the detector and restrictions, with no partial installs', t => {
  t.after(() => installAaciShips(aaciShips));
  const { AaciShipRestriction: R } = load('features/calc/aaci');
  const next = structuredClone(aaciShips);
  next.groups.KITAKAMI_K3.push(9001);
  next.groups.AKIZUKI_CLASS.push(9002, 9003);
  next.groups.AKIZUKI_48.push(9003);
  next.groups.KASUMI_16_EXTRA.push(9004);
  next.groups.ATLANTA.push(9005);
  installAaciShips(next);
  const maya = [gun(),mg(),radar()];
  assert(types(9001,maya).includes(10));
  assert(!types(9001,maya).includes(11));
  assert(matchesShipRestriction(R.MAYA_HIRYU_KITAKAMI,9001,2,0));
  assert(!matchesShipRestriction(R.MAYA_HIRYU,9001,2,0));
  const guns = [gun(533),gun(533),radar()];
  assert(types(9002,guns).includes(1));
  assert(!types(9002,guns).includes(48));
  assert(types(9003,guns).includes(48));
  assert(types(9004,maya).includes(16));
  assert(!types(9004,maya).includes(17));
  assert(types(9005,[gun(363),gun(363)]).includes(38));
  next.groups.KITAKAMI_K3.length = 0;
  assert.throws(() => installAaciShips(next), /Invalid AACI/);
  assert(types(9001,maya).includes(10));
});

function replayOpeningAsw() {
  const { ShipType: S } = load('domain/models');
  const table = bundled;
  const ids = [...new Set(Object.values(table.ships).flat()), 894, 899, 707, 1036, 901, 1400];
  const plane = n => eq(83,T.CarrierTorpedoBomber,0,n);
  const dive = n => eq(99,T.CarrierDiveBomber,0,n);
  const rotor = id => eq(id,T.Autogyro,0,10);
  const patrol = eq(70,T.AntiSubPatrol,0,4);
  const sea = eq(26,T.SeaplaneBomber,0,4);
  const depth = eq(226,T.DepthCharge,0,8);
  const cases = [
    [0], [99], [100], [59,[sonar]], [60,[sonar]], [74,[patrol]], [75,[patrol]], [75,[plane(3)]],
    [99,[sonar]], [100,[sonar]], [100,[sonar,depth]], [100,[sonar,sea]], [100,[sonar,sea],1],
    [49,[sonar,plane(7)]], [50,[sonar,plane(7)]], [64,[plane(7)]], [65,[plane(7)]], [65,[plane(6)]],
    [0,[dive(1)]], [0,[plane(1)]], [0,[rotor(69)]], [0,[patrol]],
    [100,[sonar,dive(0)]], [100,[sonar,dive(0)],1], [100,[sonar,dive(1)],1],
    [100,[sonar,plane(0)],1], [100,[sonar,plane(0),dive(1)],1], [100,[sonar,patrol],1],
    [100,[sonar,rotor(69)],1], [0,[rotor(69),rotor(324)]], [0,[rotor(325),rotor(325)]],
    [0,[rotor(326)]], [0,[rotor(327)]], [0,[rotor(328)]],
  ];
  const results = [];
  for (const id of ids) for (const type of [S.DE, S.DD, S.CVL, S.BBV, S.AO]) {
    assert.ok(Number.isInteger(type));
    for (const args of cases) results.push([id, type, asw(id, type, ...args)]);
  }
  return { count: results.length, digest: require('node:crypto').createHash('sha256')
    .update(JSON.stringify(results)).digest('hex') };
}

test('opening ASW agrees with the pre-migration implementation on 9010 inputs', () => {
  // Captured from shipCapabilityTags.ts at 5bb892d before extracting the ID sets.
  assert.deepEqual(replayOpeningAsw(), {
    count: 9010, digest: 'ca2e94d078eafa8dd1fb493390579db9a235972266c326a1e6faa962321e5ce5',
  });
});

test('new ship and equipment IDs affect only the selected snapshot', () => {
  const next = structuredClone(bundled);
  next.version++;
  next.ships.unconditional.push(1400);
  next.ships.rotorCount.push(1401);
  next.equipment.ka.push(1700);
  next.equipment.s51.push(1701);
  const updated = new OpeningAswIndex(next);
  next.ships.unconditional.push(1402);
  assert.equal(asw(1400,2,0),false);
  assert.equal(asw(1400,2,0,[],0,updated),true);
  assert.equal(asw(1402,2,0,[],0,updated),false);
  const ka = eq(1700,T.Autogyro);
  const s51 = eq(1701,T.Autogyro);
  assert.equal(asw(1401,10,0,[ka],0,updated),false);
  assert.equal(asw(1401,10,0,[ka,ka],0,updated),true);
  assert.equal(asw(1401,10,0,[s51],0,updated),true);
  assert.equal(asw(554,10,0,[s51]),false);
  assert.equal(asw(554,10,0,[s51],0,updated),true);
  next.ships.escortExcluded.push(1400);
  assert.throws(() => new OpeningAswIndex(next), /Conflicting/);
  assert.equal(asw(1400,2,0,[],0,updated),true);
});

test('both fleet row builders keep AACI while waiting for the local ASW snapshot', () => {
  const table = structuredClone(bundled);
  table.ships.unconditional.push(963);
  const updated = new OpeningAswIndex(table);
  const ship = { uid: 1, masterId: 963, slots: [1, 2], slotCount: 2, onslot: [0, 0], exSlot: 3, aswCur: 0 };
  const equipment = [gun(), gun(), radar()];
  const map = fn => new Map(equipment.map(item => [item.id, fn(item)]));
  const slotData = [new Map(equipment.map((item, i) => [i + 1, item.id])),
    map(e => e.type.equipType), map(e => e.type.iconId), new Map(), new Map(), new Map(),
    map(e => e.stats.aa), new Map(), new Map(), new Map([[963, 2]]), new Map()];
  for (const file of ['overlay/BottomPanel', 'bottom/FloatOverlayPanel']) {
    const source = fs.readFileSync(path.join(root, 'app/pages/components/panel', file + '.ets'), 'utf8');
    const body = source.slice(source.indexOf('function shipStateToItem('), source.indexOf('function formatFleetSpeed('));
    const js = ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const row = new Function('buildShipCapabilityTags', js + '\nreturn shipStateToItem;')(buildShipCapabilityTags);
    assert.deepEqual(row(ship, ...slotData, null).tags, ['対空CI']);
    assert.deepEqual(row(ship, ...slotData, index).tags, ['対空CI']);
    assert.deepEqual(row(ship, ...slotData, updated).tags, ['対空CI', '先制対潜']);
  }
});

test('new remodels and new class members retain their class-specific AACI', () => {
  for (const id of [357,533,538,963,968,1041,1046]) assert.ok(types(id,[gun(),gun(),radar()]).includes(1),id);
  for (const id of [699,700]) assert.ok(!types(id,[gun(),gun(),radar()]).includes(1),id);
  assert.ok(types(1400,[gun(),gun(),radar()],54).includes(1),'master class covers future class members');
  for (const id of [941,726,942,737,689,692]) assert.ok(types(id,[gun(313,7),gun(313,7)]).includes(37),id);
  assert.ok(!types(597,[gun(313,7),gun(313,7)]).includes(37),'Atlanta is not a Fletcher');
  assert.ok(!types(562,[gun(284,6),gun(284,6)]).includes(37),'unmodified Mk.30 cannot replace Mk.30 Kai');
});

test('Hiryuu Kai San and Kitakami Kai San share only their verified special types', () => {
  const equips = [gun(),mg(),radar()];
  for (const id of [1031,1071]) assert.ok(types(id,equips).includes(10),id);
  assert.ok(types(1031,equips).includes(11));
  assert.ok(!types(1071,equips).includes(11));
  for (const id of [1031,1071]) {
    assert.ok(types(id,[gun(275,9),radar()]).includes(53));
    assert.ok(!types(id,[gun(130,8),radar()]).includes(53));
    assert.ok(!types(id,[gun(275,9),radar(27,3)]).includes(53));
  }
  assert.ok(types(1071,[gun(),mg(2),radar()]).includes(14));
  assert.ok(types(1071,[gun(),radar()]).includes(21));
  assert.ok(types(1071,[gun(),gun(),radar()]).includes(49));
  const rocket = eq(274,T.AAGun,8);
  for (const id of [321,1031]) assert.ok(types(id,[gun(275,9),rocket,radar()]).includes(27));
  assert.ok(!types(1071,[gun(275,9),rocket,radar()]).includes(27));
});

test('Suzunami remodels, Fubuki/Shigure and Akizuki expanded types respect individual restrictions', () => {
  for (const id of [1034,745]) assert.ok(types(id,[gun(),gun(),radar()]).includes(49));
  for (const id of [141,1035,961]) assert.ok(types(id,[gun(),mg(2)]).includes(15));
  for (const id of [470,622,1035,961]) assert.ok(types(id,[gun(),mg(2),radar()]).includes(16));
  assert.ok(!types(1040,[gun(),mg(2),radar()]).includes(16));
  const director = eq(121,T.AADirector,3);
  const upgraded = [gun(533,13),gun(533,13),radar(),director];
  assert.ok(types(963,upgraded).includes(48));
  assert.ok(types(963,upgraded).includes(50));
  assert.ok(!types(421,upgraded).includes(48),'type 48 requires a remodel');
  assert.ok(types(1046,[gun(553,8),gun(553,8),director]).includes(52));
});

test('Reno and Atlanta use correct guns and require actual GFCS radar for type 40', () => {
  const plain = gun(362,11), gfcs = gun(363,14);
  for (const id of [597,696,991,747]) {
    assert.ok(types(id,[gfcs,gfcs]).includes(38));
    assert.ok(types(id,[gfcs,plain]).includes(39));
    assert.ok(types(id,[plain,plain]).includes(41));
    assert.ok(types(id,[plain,plain,radar(307,7)]).includes(40));
    assert.ok(!types(id,[plain,plain,radar()]).includes(40));
  }
  assert.ok(!types(622,[gfcs,gfcs]).includes(38),'Yuubari is not Atlanta');
  assert.ok(types(911,[gun(464,9),radar(142,8)]).includes(42));
  assert.ok(!types(911,[gfcs,radar(142,8)]).includes(42));
});

test('detected modern AACIs agree with their ship restriction metadata', () => {
  const equips = [gun(533,13),gun(533,13),gun(275,9),gun(308,11),gun(313,7),
    gun(362,11),gun(363,14),radar(307,7),mg(),eq(274,T.AAGun,8),eq(121,T.AADirector,3)];
  for (const id of [963,1046,1031,1071,745,1035,1040,961,622,747,737]) {
    for (const a of detectAacis(id,2,0,equips)) assert.ok(matchesShipRestriction(a.info.shipRestriction,id,2,0),`${id}: ${a.typeId}`);
  }
});

test('automatic opening ASW distinguishes exact remodels, including new destroyers', () => {
  for (const id of [141,478,624,394,893,906,681,920,562,689,596,692,628,629,726,737,1062,1067,1040]) {
    assert.equal(asw(id,2,50),true,id);
  }
  for (const id of [901,941,942,1035]) assert.equal(asw(id,2,99),false,id);
  assert.equal(asw(1035,2,100,[sonar]),true);
  assert.equal(asw(1071,4,99,[sonar]),false);
  assert.equal(asw(1071,4,100,[sonar]),true);
});

test('light carrier opening ASW handles small sonar, aircraft loss and raw aircraft ASW threshold', () => {
  const plane = eq(83,T.CarrierTorpedoBomber,0,7);
  assert.equal(asw(1036,7,50,[sonar,plane]),true,'Independence Flight II small sonar');
  assert.equal(asw(534,7,50,[sonar,plane]),true,'Shinyou can equip small sonar');
  assert.equal(asw(560,7,65,[plane]),true,'empty aircraft slot remains eligible');
  assert.equal(asw(560,7,64,[plane]),false);
  assert.equal(asw(560,7,99,[eq(83,T.CarrierTorpedoBomber,0,6)]),false);
  for (const id of [380,529,381,536,382,889,646]) assert.equal(asw(id,7,0,[eq(82,T.CarrierTorpedoBomber,0,1)]),true);
  for (const id of [508,509]) assert.equal(asw(id,7,120,[sonar,plane]),false);
});

test('special aviation battleships use remodel and aircraft IDs rather than translated names', () => {
  for (const id of [411,412,748,749]) assert.equal(asw(id,10,100,[sonar,eq(226,T.DepthCharge,0,8)]),true);
  assert.equal(asw(411,10,99,[sonar,eq(226,T.DepthCharge,0,8)]),false);
  assert.equal(asw(554,10,0,[eq(324,T.Autogyro,0,10),eq(325,T.Autogyro,0,11)]),true);
  assert.equal(asw(554,10,0,[eq(326,T.Autogyro,0,12)]),true);
  assert.equal(asw(554,10,100,[sonar,eq(324,T.Autogyro,0,10)]),false);
  for (const id of [998,999,738,739]) assert.equal(asw(id,1,100,[sonar]),false);
});
