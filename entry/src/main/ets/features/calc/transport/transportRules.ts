export interface TransportValue {
  id: number;
  tp: number;
}

export type TransportKind = 'landingCraft' | 'drum' | 'ration' | 'amphibious' | 'other';

export interface TransportEquipment {
  kind: TransportKind;
  tp: number;
  types: number[];
  ids: number[];
}

export interface TransportTable {
  version: number;
  shipTypes: TransportValue[];
  equipment: TransportEquipment[];
  shipBonuses: TransportValue[];
}

export const MAX_TRANSPORT_POINTS = 64 * 1024;

function amount(tp: number): boolean {
  return Number.isSafeInteger(tp) && tp > 0 && tp <= 1000;
}

function addId(id: number, seen: Set<number>, max: number): boolean {
  if (!Number.isSafeInteger(id) || id < 1 || id > max || seen.has(id)) return false;
  seen.add(id);
  return true;
}

function values(rows: TransportValue[], max: number): boolean {
  const seen = new Set<number>();
  return Array.isArray(rows) && rows.length <= 4096 &&
    rows.every(row => !!row && Object.keys(row).length === 2 && addId(row.id, seen, max) && amount(row.tp));
}

export function validateTransportPoints(data: TransportTable): TransportTable {
  if (!data || Object.keys(data).length !== 4 || !Number.isSafeInteger(data.version) || data.version < 1 ||
    !values(data.shipTypes, 10000) || !data.shipTypes.length || !values(data.shipBonuses, 1000000) ||
    !Array.isArray(data.equipment) || data.equipment.length > 256) {
    throw new Error('Invalid transport table');
  }

  // Class IDs and master IDs are distinct namespaces. An ID may occur only once in its namespace.
  const required = new Map<number, TransportKind>([
    [24, 'landingCraft'], [30, 'drum'], [43, 'ration'], [46, 'amphibious'],
  ]);
  const types = new Set<number>();
  const ids = new Set<number>();
  const kinds = ['landingCraft', 'drum', 'ration', 'amphibious', 'other'];
  for (const group of data.equipment) {
    if (!group || Object.keys(group).length !== 4 || !kinds.includes(group.kind) || !amount(group.tp) ||
      !Array.isArray(group.types) || !Array.isArray(group.ids) || !(group.types.length + group.ids.length) ||
      !group.ids.every(id => addId(id, ids, 1000000))) {
      throw new Error('Invalid transport equipment');
    }
    for (const type of group.types) {
      if (!addId(type, types, 10000) || (required.has(type) && required.get(type) !== group.kind)) {
        throw new Error('Invalid transport equipment type');
      }
      required.delete(type);
    }
  }
  // Preserve the four existing live categories even when their point values change.
  if (!ids.size || ids.size > 4096 || required.size > 0) {
    throw new Error('Incomplete transport equipment table');
  }
  return data;
}

export function transportPointCount(data: TransportTable): number {
  let count = data.shipTypes.length + data.shipBonuses.length;
  for (const group of data.equipment) count += group.types.length + group.ids.length;
  return count;
}
