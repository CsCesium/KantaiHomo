// This validator is shared with the standalone resource publisher.
export interface DamageScenarioTable {
  version: number;
  nightDiveBombers: number[];
  otherReducedPlanes: number[];
  photoBombers: number[];
  nightZuiun: number[];
  depthCharges: number[];
  projectors: number[];
  nightCarriers: number[];
  nightCarrierNames: string[];
  nightZuiunFragments: string[];
  mortarFragments: string[];
  projectorFragments: string[];
  depthChargeFragments: string[];
}

export const MAX_DAMAGE_SCENARIOS = 64 * 1024;

function equipmentLists(table: DamageScenarioTable): number[][] {
  return [table.nightDiveBombers, table.otherReducedPlanes, table.photoBombers,
    table.nightZuiun, table.depthCharges, table.projectors];
}

function fragments(table: DamageScenarioTable): string[][] {
  return [table.nightZuiunFragments, table.mortarFragments, table.projectorFragments, table.depthChargeFragments];
}

function validIds(lists: number[][]): boolean {
  const seen = new Set<number>();
  for (const ids of lists) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 1024) return false;
    for (const id of ids) {
      if (!Number.isSafeInteger(id) || id < 1 || id > 1000000 || seen.has(id)) return false;
      seen.add(id);
    }
  }
  return true;
}

function validNames(lists: string[][]): boolean {
  const seen = new Set<string>();
  for (const names of lists) {
    if (!Array.isArray(names) || names.length > 128) return false;
    for (const name of names) {
      if (typeof name !== 'string' || name.trim() !== name || name.length < 2 || name.length > 64 ||
        /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/.test(name) ||
        seen.has(name)) return false;
      seen.add(name);
    }
  }
  return true;
}

export function validateDamageScenarios(table: DamageScenarioTable): DamageScenarioTable {
  if (!table || Object.keys(table).length !== 13 || !Number.isSafeInteger(table.version) || table.version < 1 ||
    !validIds(equipmentLists(table)) || !validIds([table.nightCarriers]) ||
    !validNames([table.nightCarrierNames]) || !validNames(fragments(table))) {
    throw new Error('Invalid damage scenario table');
  }
  return table;
}

export function damageScenarioCount(table: DamageScenarioTable): number {
  let total = table.nightCarriers.length + table.nightCarrierNames.length;
  for (const ids of equipmentLists(table)) total += ids.length;
  for (const names of fragments(table)) total += names.length;
  return total;
}
