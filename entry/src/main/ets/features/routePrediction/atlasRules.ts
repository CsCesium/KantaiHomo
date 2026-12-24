import type { Encounter, EnemyEncounterScope, RouteAtlas, RouteMap, RouteNode } from './model';

// routes.v1 is tied to the map order, chart geometry, node types, stage boundaries and all directed edges.
// A new graph requires reviewing the local rule modules and guides before changing this digest.
export const ROUTE_TOPOLOGY = '557b695e0cd9bedf99c46b9c6f8692c528bafe4256fac7f34d62a582a3c616a3';

export function routeTopologyText(atlas: RouteAtlas): string {
  return JSON.stringify(atlas.maps.map(m => [m.id, m.x, m.y, m.breakpoints,
    m.nodes.map(n => [n.id, n.x, n.y, n.type]), m.edges.map(e => [e.id, e.from, e.to])]));
}

function fields(value: object, allowed: string[]): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(k => allowed.includes(k));
}

function numberIn(n: number, min: number, max: number): boolean {
  return Number.isSafeInteger(n) && n >= min && n <= max;
}

export function sampleDates(start: string, end: string): boolean {
  for (const date of [start, end]) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) return false;
  }
  return start < end;
}

function choices<T>(items: T[], max: number): boolean {
  return Array.isArray(items) && numberIn(items.length, 1, max) && new Set(items).size === items.length;
}

function validScope(scope: EnemyEncounterScope, map: RouteMap, node: RouteNode): boolean {
  if (!fields(scope, ['incomingEdges', 'stages', 'hqBands']) || !Object.keys(scope).length) return false;
  const { incomingEdges, stages, hqBands } = scope;
  if (incomingEdges !== undefined && (!choices(incomingEdges, 128) ||
    !incomingEdges.every(id => map.edges.some(e => e.id === id && e.to === node.id)))) return false;
  if (stages !== undefined && (!choices(stages, map.breakpoints.length + 1) ||
    !stages.every(stage => numberIn(stage, 1, map.breakpoints.length + 1) &&
      map.edges.some(e => e.to === node.id && e.id < (map.breakpoints[stage - 1] ?? Infinity) &&
        (!incomingEdges || incomingEdges.includes(e.id)))))) return false;
  if (incomingEdges && stages && !incomingEdges.every(id =>
    stages.some(stage => id < (map.breakpoints[stage - 1] ?? Infinity)))) return false;
  return hqBands === undefined || (choices(hqBands, 3) && hqBands.every(b => ['1-99', '100-119', '120'].includes(b)));
}

function validEnemy(e: Encounter, names: Record<string, string>, map: RouteMap, node: RouteNode): boolean {
  return fields(e, ['formation', 'main', 'escort', 'count', 'scope']) &&
    [1, 2, 3, 4, 5, 6, 11, 12, 13, 14].includes(e.formation) && numberIn(e.count, 1, 1000000000) &&
    Array.isArray(e.main) && numberIn(e.main.length, 1, 6) && Array.isArray(e.escort) && e.escort.length <= 6 &&
    e.main.concat(e.escort).every(id => numberIn(id, 1, 1000000) && typeof names[String(id)] === 'string') &&
    (e.scope === undefined || validScope(e.scope, map, node));
}

function validateGraph(map: RouteMap): void {
  if (!fields(map, ['id', 'x', 'y', 'breakpoints', 'nodes', 'edges']) || typeof map.id !== 'string' ||
    !/^[1-7]-[1-6]$/.test(map.id) || !numberIn(map.x, 0, 8192) || !numberIn(map.y, 0, 8192) ||
    !Array.isArray(map.nodes) || !numberIn(map.nodes.length, 1, 64) ||
    !Array.isArray(map.edges) || !numberIn(map.edges.length, 1, 128) ||
    !Array.isArray(map.breakpoints) || map.breakpoints.length > 8) throw new Error('Invalid route map');
  const ids = new Set<string>();
  for (const node of map.nodes) {
    if (!fields(node, ['id', 'x', 'y', 'type', 'enemies', 'range']) || typeof node.id !== 'string' ||
      !/^[A-Z0-9]{1,4}$/.test(node.id) || ids.has(node.id) || !numberIn(node.x, 0, 1200) ||
      !numberIn(node.y, 0, 720) || !numberIn(node.type, -1, 91)) throw new Error('Invalid route node');
    ids.add(node.id);
  }
  const edges = new Set<number>();
  for (const edge of map.edges) {
    if (!fields(edge, ['id', 'from', 'to']) || !numberIn(edge.id, 0, 999) || edges.has(edge.id) ||
      (edge.from !== '' && !ids.has(edge.from)) || !ids.has(edge.to) || edge.from === edge.to ||
      (edge.from === '' && !map.nodes.some(n => n.id === edge.to && n.type === 0))) throw new Error('Invalid route edge');
    edges.add(edge.id);
  }
  let previous = 0;
  for (const boundary of map.breakpoints) {
    if (!edges.has(boundary) || boundary <= previous) throw new Error('Invalid route breakpoint');
    previous = boundary;
  }
  // Some legal maps contain a loop. Check connectivity per stage without recursively enumerating paths.
  for (const limit of [...map.breakpoints, Infinity]) {
    const reachable = new Set<string>(['']);
    const visible = map.edges.filter(edge => edge.id < limit);
    for (const from of reachable) {
      for (const edge of visible) if (edge.from === from) reachable.add(edge.to);
    }
    if (reachable.size < 2 || visible.some(e => !reachable.has(e.from)) ||
      (limit === Infinity && reachable.size !== ids.size + 1)) throw new Error('Unreachable route stage');
  }
}

// Both clients and the publisher must also compare routeTopologyText with the pinned topology digest.
export function validateRouteData(atlas: RouteAtlas): RouteAtlas {
  if (!fields(atlas, ['source', 'start', 'end', 'maps', 'names']) || atlas.source !== 'KCNav/TsunDB' ||
    !sampleDates(atlas.start, atlas.end) || !Array.isArray(atlas.maps) || atlas.maps.length !== 37 ||
    !atlas.names || typeof atlas.names !== 'object' || Array.isArray(atlas.names)) throw new Error('Invalid route atlas');
  const names = Object.keys(atlas.names);
  if (!numberIn(names.length, 1, 2048) || !names.every(id => /^[1-9]\d{0,5}$/.test(id) &&
    typeof atlas.names[id] === 'string' && atlas.names[id].trim().length > 0 && atlas.names[id].length <= 128)) {
    throw new Error('Invalid enemy names');
  }
  const maps = new Set<string>();
  for (const map of atlas.maps) {
    validateGraph(map);
    if (maps.has(map.id)) throw new Error('Duplicate route map');
    maps.add(map.id);
    for (const node of map.nodes) {
      const battle = [4, 5, 7, 10, 11, 13, 15].includes(node.type);
      if (!Array.isArray(node.enemies) || node.enemies.length > 128 || battle !== (node.enemies.length > 0)) {
        throw new Error('Invalid battle samples at ' + map.id + '/' + node.id);
      }
      if (node.range !== undefined) {
        const dates = typeof node.range === 'string' ? node.range.split(' – ') : [];
        if (!battle || dates.length !== 2 || !sampleDates(dates[0], dates[1])) throw new Error('Invalid sample range');
      }
      const keys = new Set<string>();
      for (const e of node.enemies) {
        if (!validEnemy(e, atlas.names, map, node)) throw new Error('Invalid enemy at ' + map.id + '/' + node.id);
        const key = JSON.stringify([e.formation, e.main, e.escort, e.scope?.incomingEdges?.slice().sort(),
          e.scope?.stages?.slice().sort(), e.scope?.hqBands?.slice().sort()]);
        if (keys.has(key)) throw new Error('Duplicate enemy sample');
        keys.add(key);
      }
    }
  }
  return atlas;
}
