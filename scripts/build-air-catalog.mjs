// Offline numeric reduction. No player data, network or production publishing.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const read = async (path) => JSON.parse(await readFile(path, 'utf8'));
const data = new URL('../entry/src/main/resources/rawfile/data/', import.meta.url);
function integer(value, description) {
  assert(Number.isSafeInteger(value) && value >= 0, 'Invalid ' + description);
  return value;
}

// Reduce equipment to combat factors. No upstream names, item lists or art in the app.
export function reduceShip(ship, items) {
  let aa = integer(ship._aa, 'AA');
  let fixed = 0,
    fleet = 0,
    estimated = false;
  const planes = [];
  for (const slot of ship._equipment) {
    const count = integer(slot.size, 'capacity');
    estimated ||= !!slot.estimation;
    if (slot.equipment === false) continue;
    const item = items[slot.equipment];
    assert(item, 'Unknown equipment ' + slot.equipment);
    const type = integer(item._type, 'type');
    const power = item._aa === false ? 0 : integer(item._aa, 'item AA');
    const angle = item._icon === 16 || type === 36;
    const radar = type === 12 || type === 13;
    aa += power;
    fixed += power * (angle ? 2 : type === 21 ? 3 : type === 12 ? 1.5 : type === 13 ? 1.8 : 0);
    fleet += power * (angle ? 35 : type === 18 ? 60 : radar ? 40 : 20);
    if (count && [6, 7, 8, 9, 10, 11, 45, 47, 48, 49, 53, 56, 57, 58, 59, 91, 94].includes(type)) {
      planes.push({ count, aa: power, type });
    }
  }
  return {
    weight: Math.floor(Math.floor(Math.sqrt(aa)) + fixed),
    fleet: Math.floor(fleet / 100),
    planes,
    estimated,
    ...([13, 14].includes(ship._type) ? { submarine: true } : {}),
  };
}

export function build(atlas, entries, items, radii, source) {
  assert(source && atlas.maps.length);
  const ids = new Set(),
    ships = {};
  const index = new Map(Object.values(entries).map((ship) => [ship._api_id, ship]));
  for (const m of atlas.maps)
    for (const n of m.nodes)
      for (const e of n.enemies) {
        assert(e.count > 0 && e.main.length);
        for (const id of [...e.main, ...e.escort]) ids.add(id);
      }
  for (const id of ids) {
    assert(index.has(id), 'Missing ship ' + id);
    ships[id] = reduceShip(index.get(id), items);
  }
  for (const [id, row] of Object.entries(radii))
    for (const [node, distance] of Object.entries(row)) {
      assert(
        atlas.maps.find((m) => m.id === id)?.nodes.some((n) => n.id === node),
        'Unknown target ' + id + node
      );
      assert(integer(distance, 'radius') > 0);
    }
  return { schema: 1, source, ships, radii };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, source, output, radius, atlas] = process.argv.slice(2);
  assert(
    dir && source,
    'node scripts/build-air-catalog.mjs <wiki-dir> <source-version> [output] [radii] [routes]'
  );
  const result = build(
    await read(atlas || new URL('routes.json', data)),
    await read(join(dir, 'enemy.json')),
    await read(join(dir, 'enemyEquipment.json')),
    await read(radius || new URL('air-radii.json', import.meta.url)),
    source
  );
  await writeFile(output || new URL('air_factors.json', data), JSON.stringify(result) + '\n');
  console.log(
    'ships',
    Object.keys(result.ships).length,
    'estimated',
    Object.values(result.ships).filter((s) => s.estimated).length
  );
}
