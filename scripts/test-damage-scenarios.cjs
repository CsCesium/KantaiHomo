const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');
const main = path.resolve(__dirname, '../entry/src/main/ets');
const damage = 'features/calc/damage/';
function compile(file, imports = {}, probe = '') {
  const source = fs.readFileSync(path.join(main, file + '.ts'), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', code + '\n' + probe)(name => {
    assert(Object.hasOwn(imports, name), 'Unexpected import ' + name);
    return imports[name];
  }, exports);
  return exports;
}

const models = { ...compile('domain/models/struct/slotitem'), ...compile('domain/models/enums/ship_type') };
const { SlotItemEquipType: E, SlotItemIconId: I, ShipType: S } = models;
const types = compile(damage + 'damage_types');
const rates = compile('features/calc/rate/rate_types');
const deps = {
  '../../../domain/models': models,
  './damage_types': types,
  './attack_power': compile(damage + 'attack_power'),
  './day_attack_rate': compile(damage + 'day_attack_rate', { './damage_types': types }),
  './improvement_bonus': compile(damage + 'improvement_bonus', { '../../../domain/models': models }),
  '../rate/night_cutin_rate': compile('features/calc/rate/night_cutin_rate', { './rate_types': rates }),
  '../rate/rate_types': rates,
};

function equip(masterId, equipType, name = '', onslot = 12, iconType = 0) {
  return { masterId, equipType, name, onslot, iconType, firepower: 2, torpedo: 3, bomb: 4, level: 2, los: 5, asw: 8 };
}
function input(stype, equips, hpNow = 100, shipMasterId = 9000, shipName = '') {
  return { stype, equips, hpNow, hpMax: 100, shipMasterId, shipName, firepower: 80, torpedo: 40, asw: 90, luck: 35,
    level: 95, isFlagship: true, fleetLoSTerm: 70, airState: 'supremacy', fleetSearchlight: true, fleetStarShell: false };
}
const gun = equip(1, E.SmallCaliberMainGun);
const night = equip(257, E.CarrierTorpedoBomber, '', 18, I.NightAttacker);
const sonar = equip(14, E.Sonar);

function replay(build, data) {
  const hash = require('node:crypto').createHash('sha256');
  let count = 0;
  function record(...args) {
    hash.update(JSON.stringify(build(input(...args))));
    count++;
  }
  for (const hp of [100, 50, 25, 0]) {
    for (const stype of [S.CV, S.CVB, S.CVL]) {
      for (const id of [...data.nightCarriers, 9999]) {
        for (const name of [...data.nightCarrierNames, 'Saratoga改', '']) record(stype, [], hp, id, name);
      }
      for (const id of [...data.nightDiveBombers, ...data.otherReducedPlanes, ...data.photoBombers, 9999]) {
        for (const slots of [0, 12]) for (const icon of [0, I.NightFighter, I.NightAttacker]) {
          const plane = equip(id, E.CarrierDiveBomber, '', slots, icon);
          for (const set of [[plane], [night, plane], [plane, night, plane]]) record(stype, set, hp);
        }
      }
    }
    for (const stype of [S.CL, S.CAV, S.BBV, S.DD]) {
      for (const id of [...data.nightZuiun, 9999]) for (const name of [...data.nightZuiunFragments, '']) {
        for (const slots of [0, 3]) record(stype, [gun, gun, equip(id, E.SeaplaneBomber, '試製 ' + name, slots)], hp);
      }
    }
    for (const stype of [S.DD, S.CAV, S.CVL]) {
      for (const id of [...data.depthCharges, ...data.projectors, 9999]) {
        for (const name of [...data.mortarFragments, ...data.depthChargeFragments, ...data.projectorFragments, '爆雷投射機', '']) {
          for (const type of [E.DepthCharge, E.Sonar]) {
            const item = equip(id, type, 'x' + name + 'x');
            for (const set of [[item, sonar], [item, equip(44, E.DepthCharge)], [item, equip(226, E.DepthCharge), sonar],
              [item, equip(47, E.LargeSonar)]]) record(stype, set, hp);
          }
        }
      }
    }
  }
  return { count, digest: hash.digest('hex') };
}

const data = require('../entry/src/main/resources/rawfile/data/damage_scenarios.json');
const rules = compile(damage + 'scenarioRules');
function client() {
  const index = compile(damage + 'scenarioIndex', { './scenarioRules': rules });
  const { buildShipBattleScenarios: build } = compile(damage + 'scenario_builder', { ...deps, './scenarioIndex': index });
  return { index, build };
}

test('bundled scenarios reproduce all pre-migration attack rates and attack powers', () => {
  const { index, build } = client();
  index.installDamageScenarios(data);
  assert.equal(rules.damageScenarioCount(data), 54);
  // Recorded from the original ID sets, exact ship names and literal equipment fragments.
  assert.deepEqual(replay(build, data), {
    count: 20628, digest: '3f7f52e1f9fed874fddd9ca7aec602a1513d694c5f8c268abe45dce996b1aa6b',
  });
});

test('unavailable scenario rules affect only night and ASW estimates, then recover on installation', () => {
  const { index, build } = client();
  const dd = input(S.DD, [gun, gun, sonar, equip(44, E.DepthCharge)]);
  const missing = build(dd);
  assert(missing.day.length && missing.torpedo.length);
  assert.deepEqual(missing.night, []);
  assert.deepEqual(missing.asw, []);
  index.installDamageScenarios(data);
  const loaded = build(dd);
  assert.deepEqual(loaded.day, missing.day);
  assert.deepEqual(loaded.torpedo, missing.torpedo);
  assert(loaded.night.length && loaded.asw.length);
});

test('night carrier IDs, exact names and literal Zuiun fragments can change independently', () => {
  const { index, build } = client();
  const changed = structuredClone(data);
  changed.nightCarriers = [9001];
  changed.nightCarrierNames = ['Test Ship'];
  changed.nightZuiun = [9002];
  changed.nightZuiunFragments = ['Z.1'];
  index.installDamageScenarios(changed);
  const cv = (id, name) => build(input(S.CV, [], 100, id, name)).night.length;
  assert.equal(cv(529, 'Graf Zeppelin'), 0);
  assert.equal(cv(9001, ''), 1);
  assert.equal(cv(1, 'Test Ship'), 1);
  assert.equal(cv(1, 'Test Ship改'), 0);
  const cl = (id, name, slots = 1) =>
    build(input(S.CL, [gun, gun, equip(id, E.SeaplaneBomber, name, slots)])).night;
  assert.equal(cl(490, '夜間瑞雲').length, 2);
  assert.equal(cl(9002, '').length, 3);
  assert.equal(cl(1, 'new Z.1 plane')[0].modifier, 1.24);
  assert.equal(cl(1, 'new Za1 plane').length, 2);
  assert.equal(cl(9002, 'Z.1', 0).length, 2);
});

test('new night aircraft use the correct modifier and empty slots cannot trigger cut-ins', () => {
  const { index, build } = client();
  index.installDamageScenarios(data);
  const pair = (id, slots = 12) => build(input(S.CV, [night, equip(id, E.CarrierDiveBomber, '', slots)])).night;
  const full = pair(552), photo = pair(320), reduced = pair(242), unknown = pair(9003);
  const changed = structuredClone(data);
  changed.nightDiveBombers = [9003];
  changed.photoBombers = [9004];
  changed.otherReducedPlanes = [9005];
  index.installDamageScenarios(changed);
  assert.deepEqual(pair(9003), full);
  assert.deepEqual(pair(9004), photo);
  assert.deepEqual(pair(9005), reduced);
  assert.deepEqual(pair(320), unknown);
  assert.equal(pair(9004, 0).length, 1);
  assert.equal(pair(9004)[0].modifier, 1.2);
  assert.notEqual(full[0].normal, photo[0].normal);
  assert.notEqual(reduced[0].normal, unknown[0].normal);
});

test('ASW uses equipment type, charge and projector IDs and name fallbacks without retaining mutable input', () => {
  const { index, build } = client();
  const power = (id, name, type = E.DepthCharge) => build(input(S.DD, [sonar, equip(id, type, name),
    equip(9006, E.DepthCharge)])).asw[0].normal;
  const changed = structuredClone(data);
  changed.projectors = [9006];
  changed.depthCharges = [9007];
  changed.depthChargeFragments = ['charge'];
  changed.projectorFragments = ['launcher'];
  changed.mortarFragments = ['mortar'];
  index.installDamageScenarios(changed);
  const good = index.scenarioIndex;
  changed.depthCharges[0] = 9006;
  changed.depthChargeFragments.length = 0;
  assert.throws(() => index.installDamageScenarios(changed));
  assert.equal(index.scenarioIndex, good);
  const active = power(9007, '');
  const plain = power(226, '爆雷');
  assert(active > plain);
  assert.equal(power(9999, 'new charge'), active);
  assert.equal(power(9999, 'charge launcher'), plain);
  assert.equal(power(9999, 'charge mortar'), plain);
  assert.equal(power(9007, '', E.Sonar), power(9999, '', E.Sonar));
});
