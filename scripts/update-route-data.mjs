// Rebuild the bundled fallback only. Routine sample releases use the standalone resources project.
// node scripts/update-route-data.mjs <snapshot-dir> [--fetch] [start end] [--extra from to]
// KCNav / TsunDB public, aggregate-only data. Never transmit a user's fleet.
// One atlas + one combined enemy query per map. Keep the raw files outside Git.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [dir, ...options] = process.argv.slice(2);
if (!dir) throw Error('Specify a directory for the downloaded JSON files.');
// Use the same local validator as the client before replacing the offline atlas.
const exporter = fileURLToPath(new URL('export-quest-rules.cjs', import.meta.url));
const rules = execFileSync(process.execPath, [exporter, '--routes'], { windowsHide: true });
const { validateRouteData, sampleDates, ROUTE_TOPOLOGY, routeTopologyText } =
  await import('data:text/javascript;base64,' + rules.toString('base64'));
const dates = options.filter(s => s !== '--fetch');
const offset = dates.indexOf('--extra');
assert(offset < 0 || offset + 3 === dates.length, 'Expected --extra FROM TO');
const [extraStart = '2025-06-01', extraEnd = '2026-12-19'] = offset < 0 ? [] : dates.splice(offset).slice(1);
assert(dates.length === 0 || dates.length === 2, 'Expected START END');
const [start = '2026-06-01', end = '2026-12-01'] = dates;
assert(sampleDates(start, end) && sampleDates(extraStart, extraEnd), 'Invalid sampling dates');
const base = 'https://tsunkit.net/api/routing/maps/';
const maps = [];
const names = {};
const counts = [6, 5, 5, 5, 6, 5, 5];
await mkdir(dir, { recursive: true });

function hqBands(min, max) {
  if (typeof min !== 'number' && typeof max !== 'number') return undefined;
  const lo = typeof min === 'number' ? min : 1;
  const hi = typeof max === 'number' ? max : 120;
  const bands = [];
  if (lo <= 99 && hi >= 1) bands.push('1-99');
  if (lo <= 119 && hi >= 100) bands.push('100-119');
  if (hi >= 120 && lo <= 120) bands.push('120');
  return bands.length ? bands : undefined;
}

// KCNav responses are currently aggregated when this script runs. Preserve
// dimensions when a future endpoint or a saved fixture provides them, so a
// later refresh can split by incoming edge, stage, or HQ band without changing
// the bundled model again.
function encounterScope(enemy) {
  const incoming = [];
  for (const value of [enemy.edge, enemy.edgeId, ...(Array.isArray(enemy.edges) ? enemy.edges : [])]) {
    if (typeof value === 'number' && Number.isInteger(value)) incoming.push(value);
  }
  const stages = [];
  for (const value of [enemy.stage, enemy.phase, enemy.gaugeNum]) {
    if (typeof value === 'number' && Number.isInteger(value) && value > 0) stages.push(value);
  }
  const bands = Array.isArray(enemy.hqBands) ? enemy.hqBands.filter(v => ['1-99', '100-119', '120'].includes(v)) :
    hqBands(enemy.minHqLevel, enemy.maxHqLevel);
  const scope = {};
  if (incoming.length) scope.incomingEdges = [...new Set(incoming)].sort((a, b) => a - b);
  if (stages.length) scope.stages = [...new Set(stages)].sort((a, b) => a - b);
  if (bands?.length) scope.hqBands = [...new Set(bands)];
  return Object.keys(scope).length ? scope : undefined;
}

async function read(file, path) {
  const target = join(dir, file + '.json');
  if (!options.includes('--fetch')) return JSON.parse(await readFile(target, 'utf8')).result;
  await wait(2000);
  const response = await fetch(base + path, { signal: AbortSignal.timeout(90000) });
  if (!response.ok) throw Error(path + ': HTTP ' + response.status);
  const payload = await response.json();
  if (payload.error || !payload.result) throw Error(path + ': ' + payload.error);
  await writeFile(target, JSON.stringify(payload));
  return payload.result;
}

for (const [index, count] of counts.entries()) {
  for (let no = 1; no <= count; no++) {
    const id = (index + 1) + '-' + no;
    const { route, spots, mapSet } = await read(id, id);
    const edges = Object.entries(route).map(([key, [from, to]]) => ({ id: Number(key), from: from ?? '', to }));
    const ids = edges.filter(e => e.from).map(e => e.id).join(',');
    const path = id + '/edges/' + ids + '/enemycomps?start=' + start + '&end=' + end;
    const { entries, entryCount } = await read(id + '-enemies', path);
    assert(entries.length > 0 && entries.length === entryCount, 'Incomplete enemies for ' + id);

    const battle = new Set(Object.values(route)
      .filter(([, , kind]) => [4, 5, 7, 10, 11, 13, 15].includes(kind)).map(([, to]) => to));
    const missing = new Set([...battle].filter(node => !entries.some(e => e.node === node)));
    // Q1 and T on 5-6 are extremely rare. Never mix the longer sample into
    // a node that already has records in the standard window.
    if (missing.size) {
      assert(extraStart <= start && extraEnd >= end, 'Provide --extra FROM TO covering the sample dates');
      const extraIds = edges.filter(e => missing.has(e.to)).map(e => e.id).join(',');
      const extra = await read(id + '-extra', id + '/edges/' + extraIds + '/enemycomps?start=' + extraStart + '&end=' + extraEnd);
      assert(extra.entries.length === extra.entryCount, 'Incomplete supplemental samples for ' + id);
      entries.push(...extra.entries.filter(e => missing.has(e.node)));
    }

    // Group by ordered fleets and formation. Do not conflate the hit rate of
    // enemy encounters with a routing probability or an individual drop rate.
    const groups = new Map();
    for (const enemy of entries) {
      assert(enemy.map === id && spots[enemy.node] && enemy.count > 0, 'Unexpected encounter in ' + id);
      if (!battle.has(enemy.node)) continue; // e.g. a lone report at a resource or manual choice point
      const main = enemy.mainFleet.map(s => s.id);
      const escort = enemy.escortFleet.map(s => s.id);
      for (const ship of [...enemy.mainFleet, ...enemy.escortFleet]) names[ship.id] = ship.name;
      if (!groups.has(enemy.node)) groups.set(enemy.node, new Map());
      const group = groups.get(enemy.node);
      const formation = enemy.formation;
      const scope = encounterScope(enemy);
      const key = JSON.stringify([formation, main, escort, scope ?? null]);
      const item = group.get(key) ?? { formation, main, escort, count: 0 };
      item.count += enemy.count;
      if (scope) item.scope = scope;
      group.set(key, item);
    }

    const nodes = Object.entries(spots).map(([node, [x, y]]) => {
      const incoming = Object.values(route).find(r => r[1] === node);
      assert(incoming, id + '/' + node);
      const enemies = [...(groups.get(node)?.values() ?? [])].sort((a, b) => b.count - a.count);
      const range = missing.has(node) && enemies.length ? extraStart + ' – ' + extraEnd : undefined;
      return { id: node, x, y, type: incoming[2], enemies, range };
    });
    // Crop only the background out of the player's locally cached image atlas.
    // The game artwork itself is not part of this dataset.
    const background = Object.entries(mapSet.frameSet.frames).find(([key, { frame }]) =>
      !key.includes('point') && frame.w === 1200 && frame.h === 720);
    assert(background, 'Missing background for ' + id);
    const { x = 0, y = 0 } = background[1].frame;
    maps.push({ id, x, y, breakpoints: mapSet.breakpoints, nodes, edges });
  }
}

const atlas = validateRouteData({ source: 'KCNav/TsunDB', start, end, names, maps });
assert.equal(createHash('sha256').update(routeTopologyText(atlas)).digest('hex'), ROUTE_TOPOLOGY,
  'Map topology changed. Review route rules and guides before updating the bundled fallback.');
const out = new URL('../entry/src/main/resources/rawfile/data/routes.json', import.meta.url);
const header = JSON.stringify({ source: 'KCNav/TsunDB', start, end, names }).slice(0, -1);
await writeFile(out, header + ',"maps":[\n' + maps.map(m => JSON.stringify(m)).join(',\n') + '\n]}\n');
console.log('Updated', maps.length, 'maps and', Object.keys(names).length, 'enemy ship types.');
