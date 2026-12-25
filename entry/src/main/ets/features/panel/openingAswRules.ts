// Only membership is data-driven. The client owns thresholds, branch order and equipment predicates.
export interface OpeningAswTable {
  version: number;
  ships: Record<string, number[]>;
  equipment: Record<string, number[]>;
}

export const MAX_OPENING_ASW = 64 * 1024;
const SHIP_GROUPS = ['unconditional', 'standardExtra', 'requireEmbarkedAttackAsw', 'escortExcluded',
  'specialCarrier', 'lightCarrierExcluded', 'seaplaneOrDepthCharge', 'diveOrPatrol', 'seaplaneOrRotor', 'rotorCount'];
const EQUIPMENT_GROUPS = ['ka', 's51'];

function fields(value: object, keys: string[]): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every(key => actual.includes(key));
}

function validateGroups(groups: Record<string, number[]>, keys: string[]): void {
  if (!fields(groups, keys)) throw new Error('Invalid opening ASW groups');
  const seen = new Set<number>();
  for (const key of keys) {
    const ids = groups[key];
    if (!Array.isArray(ids) || !ids.length || ids.length > 4096 || new Set(ids).size !== ids.length) {
      throw new Error('Invalid opening ASW list ' + key);
    }
    for (const id of ids) {
      if (!Number.isSafeInteger(id) || id < 1 || id > 1000000) throw new Error('Invalid opening ASW ID');
      if (key === 'requireEmbarkedAttackAsw') {
        // This extra restriction applies inside the standard 100-ASW branch only.
        if (!groups.standardExtra.includes(id)) throw new Error('Invalid opening ASW subset');
      } else {
        if (seen.has(id)) throw new Error('Conflicting opening ASW groups');
        seen.add(id);
      }
    }
  }
}

export function validateOpeningAsw(data: OpeningAswTable): OpeningAswTable {
  if (!fields(data, ['version', 'ships', 'equipment']) || !Number.isSafeInteger(data.version) || data.version < 1) {
    throw new Error('Invalid opening ASW table');
  }
  validateGroups(data.ships, SHIP_GROUPS);
  validateGroups(data.equipment, EQUIPMENT_GROUPS);
  return data;
}

export function openingAswShipCount(data: OpeningAswTable): number {
  return SHIP_GROUPS.reduce((sum, key) => key === 'requireEmbarkedAttackAsw' ? sum : sum + data.ships[key].length, 0);
}
