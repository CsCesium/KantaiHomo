const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');
const dir = path.resolve(__dirname, '../entry/src/main/ets/features/calc/transport');
function compile(file, imports = {}) {
  const source = fs.readFileSync(path.join(dir, file + '.ts'), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', code)(name => {
    assert(Object.hasOwn(imports, name), 'Unexpected transport import ' + name);
    return imports[name];
  }, exports);
  return exports;
}

const bundled = require('../entry/src/main/resources/rawfile/data/transport_points.json');
function client() {
  const rules = compile('transportRules');
  const index = compile('transportIndex', { './transportRules': rules });
  const types = compile('tp_types', { './transportIndex': index });
  const calc = compile('tp_calculator', { './tp_types': types, './transportIndex': index });
  return { rules, index, types, calc };
}

// Golden digest captured from the original hardcoded calculator before migration.
function replayTransport(types, calc) {
  const hash = require('node:crypto').createHash('sha256');
  const record = row => hash.update(JSON.stringify(row));
  const ids = [75, 68, 166, 193, 230, 409, 436, 355, 494, 495, 449, 482, 514, 576, 525, 526, 167, 408, 145, 241, 150, 9999];
  let ships = 0, fleets = 0;
  const statuses = [[false, false], [true, false], [false, true], [true, true]];
  for (const id of ids) {
    record(types.isConsumableTPEquipment(id));
    for (const live of [undefined, 0, 24, 30, 43, 46, 99]) {
      record([types.getEquipmentTP(id, live), types.isTransportEquipment(id, live)]);
      const equipment = live === undefined ? undefined : new Map([[id, live]]);
      for (let stype = 0; stype <= 23; stype++) {
        const results = [];
        for (const master of [487, 9998]) for (const [damage, retreat] of statuses) {
          const ship = calc.calcShipTP(1, master, stype, [id, id, 75], damage, retreat, 'sample', equipment);
          record([ship.shipTypeTP, ship.specialBonusTP, ship.equipmentTP, ship.totalTP, ship.contributesToTP,
            ship.hasConsumableEquipment, ship.equipmentDetails.map(e => [e.masterId, e.tp, e.mayBeConsumed])]);
          results.push(ship);
          ships++;
        }
        const main = calc.calcFleetTP(1, results);
        const escort = calc.calcFleetTP(2, [results[0], results[0]]);
        const combined = calc.calcCombinedFleetTP(main, escort);
        const op = calc.calcTransportOperation(types.FleetType.TransportEscort, undefined, combined, 345);
        record([calc.getTPBreakdown(main), main.baseTP, main.aVictoryTP, main.excludedShipCount,
          combined.combinedBaseTP, combined.combinedAVictoryTP, combined.hasConsumableEquipment,
          op.estimatedSortiesS, op.estimatedSortiesA]);
        fleets++;
      }
    }
  }
  return { ships, fleets, digest: hash.digest('hex') };
}

test('bundled transport mapping reproduces pre-migration ship, fleet and operation results', () => {
  const { index, types, calc, rules } = client();
  assert.equal(rules.transportPointCount(bundled), 37);
  index.installTransportPoints(bundled);
  assert.deepEqual(replayTransport(types, calc), {
    ships: 29568, fleets: 3696, digest: '2565997b5505bd924f369e103dac26757cd1a76314e90a34a4e4bc27165ed1b9',
  });
});

test('TP categories follow live types and remain distinct when point values collide', () => {
  const { index, calc, types } = client();
  const data = structuredClone(bundled);
  const values = { landingCraft: 1, ration: 8, drum: 8, amphibious: 8 };
  for (const group of data.equipment) group.tp = values[group.kind];
  data.equipment.push({ kind: 'other', tp: 1, types: [900], ids: [9000] });
  index.installTransportPoints(data);
  assert.equal(types.getEquipmentTP(68, 0), 1);
  assert.equal(types.getEquipmentTP(68, 99), 0);
  assert.equal(types.getEquipmentTP(8888, 900), 1);
  assert(types.isConsumableTPEquipment(75, 43));
  assert(!types.isConsumableTPEquipment(145, 24));
  assert(!types.isConsumableTPEquipment(68));
  const ship = calc.calcShipTP(1, 1, 0, [68, 75, 145, 167, 9000], false, false, 'test',
    new Map([[75, 43], [145, 30]]));
  assert.deepEqual(ship.equipmentDetails.map(e => e.mayBeConsumed), [false, true, false, false, false]);
  assert.deepEqual(calc.getTPBreakdown(calc.calcFleetTP(1, [ship])), {
    shipTypeTP: 0, specialBonusTP: 0, drumCanTP: 8, daihatsuTP: 1, type2AmphibiousTP: 8,
    rationTP: 8, otherEquipmentTP: 1, total: 26,
  });
});

test('new TP rows are installed atomically and the largest bonus applies once across both fleets', () => {
  const { index, calc, types } = client();
  const data = structuredClone(bundled);
  data.shipTypes.push({ id: 101, tp: 4 });
  data.shipBonuses.push({ id: 1234, tp: 9 });
  data.equipment.push({ kind: 'ration', tp: 3, types: [], ids: [9001] });
  index.installTransportPoints(data);
  data.shipTypes.at(-1).tp = 99;
  data.shipBonuses.length = 0;
  data.equipment.at(-1).tp = 99;
  data.equipment.at(-1).ids.push(75);
  assert.throws(() => index.installTransportPoints(data));
  assert.equal(types.SHIP_TYPE_TP.get(101), 4);
  assert.equal(types.SPECIAL_SHIP_TP.get(1234), 9);
  assert.equal(types.EQUIPMENT_TP.get(9001), 3);
  assert(types.CONSUMABLE_TP_EQUIPMENT.has(9001));
  const main = calc.calcFleetTP(1, [calc.calcShipTP(1, 487, 101, [9001])]);
  const escort = calc.calcFleetTP(2, [calc.calcShipTP(2, 1234, 101, [])]);
  const combined = calc.calcCombinedFleetTP(main, escort);
  assert.equal(combined.combinedBaseTP, 20);
  assert.equal(combined.combinedAVictoryTP, 14);
  index.installTransportPoints(bundled);
  assert.equal(types.getShipTypeTP(101), 0);
  assert.equal(types.getSpecialShipTP(1234), 0);
  assert(!types.CONSUMABLE_TP_EQUIPMENT.has(9001));
});

test('fleet service and simulation wait for TP data and respect live equipment, expansion slots and exclusions', async () => {
  const { index, calc, types } = client();
  const game = {
    slotItemIndex: new Map([[11, 68], [12, 145]]),
    slotItemEquipTypes: new Map([[68, 30]]),
  };
  const state = {
    getEscapedShipUids: () => [3],
    getDeck: id => id === 1 ? { shipUids: [1, 2, 3, -1] } : null,
    getShip: uid => ({ uid, masterId: 487, hpNow: uid === 2 ? 5 : 20, hpMax: 20,
      slots: [11, -1], slotCount: 2, exSlot: 12 }),
    getShipMasterStype: () => 2,
    getGameState: () => ({ getState: () => game }),
  };
  const service = compile('tp_service', { '..': { ...types, ...calc }, '../../state': state, './transportIndex': index });
  const mods = [{ shipUid: 1, newEquipMasterIds: [167] }];
  assert.equal(await service.getFleetTP(1), null);
  assert.equal(await service.simulateFleetTP(1, mods), null);
  index.installTransportPoints(bundled);
  const fleet = await service.getFleetTP(1);
  assert.equal(fleet.baseTP, 19);
  assert.equal(fleet.excludedShipCount, 2);
  assert(fleet.hasConsumableEquipment);
  const simulated = await service.simulateFleetTP(1, mods);
  assert.equal(simulated.baseTP, 15);
  assert.equal(simulated.excludedShipCount, 2);
  assert(!simulated.hasConsumableEquipment);
  assert.equal((await service.getFleetTP(1)).baseTP, 19);
});
