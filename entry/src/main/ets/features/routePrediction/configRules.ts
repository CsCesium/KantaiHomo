// Shared with the standalone resource validator. Node icons refer only to bundled PNGs.
export interface RouteNodeStyle {
  type: number;
  name: string;
  icon: string;
}

export interface RouteConfigTable {
  version: number;
  landingCraftIds: number[];
  drumIds: number[];
  radarTypes: number[];
  nodeTypes: RouteNodeStyle[];
  secondStartIcon: string;
}

export const MAX_ROUTE_CONFIG = 64 * 1024;
export const ROUTE_ICONS: ReadonlyArray<string> = [
  'air_base_1', 'air_battle', 'air_strike', 'battle', 'boss', 'empty', 'landing', 'map_main_17',
  'map_main_18', 'night', 'night_to_day', 'port', 'resource', 'start_1', 'start_2', 'vortex',
];

function validIds(ids: number[], maxId: number, seen: Set<number>): boolean {
  if (!Array.isArray(ids) || !ids.length || ids.length > 1024) return false;
  for (const id of ids) {
    if (!Number.isSafeInteger(id) || id < 1 || id > maxId || seen.has(id)) return false;
    seen.add(id);
  }
  return true;
}

export function validateRouteConfig(table: RouteConfigTable): RouteConfigTable {
  const equipment = new Set<number>();
  if (!table || Object.keys(table).length !== 6 || !Number.isSafeInteger(table.version) || table.version <= 0 ||
    !validIds(table.landingCraftIds, 1000000, equipment) || !validIds(table.drumIds, 1000000, equipment) ||
    !validIds(table.radarTypes, 10000, new Set<number>()) || !ROUTE_ICONS.includes(table.secondStartIcon) ||
    !Array.isArray(table.nodeTypes) || table.nodeTypes.length !== 18) {
    throw new Error('Invalid route config');
  }
  // The v1 map topology fixes the node types. Unknown types always use the local fallback.
  const types = new Set<number>();
  for (const row of table.nodeTypes) {
    if (!row || Object.keys(row).length !== 3 || !Number.isSafeInteger(row.type) ||
      !((row.type >= 0 && row.type <= 15) || row.type === 90 || row.type === 91) || types.has(row.type) ||
      typeof row.name !== 'string' || row.name !== row.name.trim() ||
      !/^[\u3400-\u9fffA-Za-z0-9 ·（）()-]{1,16}$/.test(row.name) || !ROUTE_ICONS.includes(row.icon)) {
      throw new Error('Invalid route config node');
    }
    types.add(row.type);
  }
  return table;
}

export function routeConfigCount(table: RouteConfigTable): number {
  return table.landingCraftIds.length + table.drumIds.length + table.radarTypes.length + table.nodeTypes.length + 1;
}
