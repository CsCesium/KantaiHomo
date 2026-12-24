// equipment.v1 covers the existing panel consumers only. Combat uses its own master data.
export interface EquipmentGroup {
  includeMasterIds: number[];
  excludeMasterIds?: number[];
  equipTypes?: number[];
  iconIds?: number[];
  nameIncludesAny?: string[];
  nameExcludesAny?: string[];
}
export interface EquipmentRules {
  version: number;
  equipmentGroups: Record<string, EquipmentGroup>;
}

export const RESISTANCE_GROUPS = ['antiAirResistanceType1', 'antiAirResistanceType2',
  'antiAirResistanceType3', 'antiAirResistanceType4', 'antiAirResistanceType5'];
const TAGS = ['landAttackBomber', ...RESISTANCE_GROUPS];
const GROUPS = ['depthCharge', ...TAGS];
const FIELDS = ['includeMasterIds', 'excludeMasterIds', 'equipTypes', 'iconIds', 'nameIncludesAny', 'nameExcludesAny'];

function fields(value: object, keys: string[]): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every(key => actual.includes(key));
}
function ids(values?: number[]): boolean {
  return Array.isArray(values) && values.length <= 4096 && new Set(values).size === values.length &&
    values.every(id => Number.isSafeInteger(id) && id > 0 && id <= 1000000);
}
function names(values?: string[]): boolean {
  return Array.isArray(values) && values.length <= 64 && new Set(values).size === values.length &&
    values.every(name => typeof name === 'string' && name.trim().length > 0 && name.length <= 80);
}

export function validateEquipment(data: EquipmentRules): EquipmentRules {
  if (!fields(data, ['version', 'equipmentGroups']) || !Number.isSafeInteger(data.version) || data.version < 2 ||
    !fields(data.equipmentGroups, GROUPS)) throw new Error('Invalid equipment classification');
  const depth = data.equipmentGroups.depthCharge;
  if (!fields(depth, ['includeMasterIds']) || !ids(depth.includeMasterIds) || !depth.includeMasterIds.length) {
    throw new Error('Invalid depth charge icon IDs');
  }
  const resistance = new Set<number>();
  for (const key of TAGS) {
    const group = data.equipmentGroups[key];
    if (!fields(group, FIELDS) || !ids(group.includeMasterIds) || !ids(group.excludeMasterIds) ||
      !ids(group.equipTypes) || !ids(group.iconIds) || !names(group.nameIncludesAny) || !names(group.nameExcludesAny) ||
      !(group.includeMasterIds.length || group.equipTypes?.length || group.iconIds?.length || group.nameIncludesAny?.length) ||
      group.nameIncludesAny?.some(name => group.nameExcludesAny?.includes(name))) {
      throw new Error('Invalid equipment tag ' + key);
    }
    const excluded = new Set(group.excludeMasterIds);
    for (const id of group.includeMasterIds) {
      if (excluded.has(id)) throw new Error('Conflicting equipment ID');
      if (key === 'landAttackBomber') continue;
      if (resistance.has(id)) throw new Error('Conflicting resistance tiers');
      resistance.add(id);
    }
  }
  return data;
}

// The original rawfile contains extra documentation and groups with no runtime consumers.
export function bundledEquipmentRules(raw: EquipmentRules): EquipmentRules {
  const groups: Record<string, EquipmentGroup> = {};
  groups.depthCharge = { includeMasterIds: raw.equipmentGroups.depthCharge.includeMasterIds };
  for (const key of TAGS) {
    const rule = raw.equipmentGroups[key];
    groups[key] = {
      includeMasterIds: rule.includeMasterIds, excludeMasterIds: rule.excludeMasterIds,
      equipTypes: rule.equipTypes, iconIds: rule.iconIds,
      nameIncludesAny: rule.nameIncludesAny, nameExcludesAny: rule.nameExcludesAny,
    };
  }
  return validateEquipment({ version: raw.version, equipmentGroups: groups });
}
