import { EquipmentGroup, EquipmentRules, RESISTANCE_GROUPS, validateEquipment } from './equipmentRules';

class TagIndex {
  private included: Set<number>;
  private excluded: Set<number>;
  private types: Set<number>;
  private icons: Set<number>;
  private names: string[];
  private rejected: string[];

  constructor(group: EquipmentGroup) {
    this.included = new Set(group.includeMasterIds);
    this.excluded = new Set(group.excludeMasterIds);
    this.types = new Set(group.equipTypes);
    this.icons = new Set(group.iconIds);
    this.names = (group.nameIncludesAny ?? []).slice();
    this.rejected = (group.nameExcludesAny ?? []).slice();
  }

  matches(id: number, type: number, icon: number, name: string): boolean {
    if (id <= 0 || this.excluded.has(id) || this.rejected.some(part => name.includes(part))) return false;
    return this.included.has(id) || this.types.has(type) || this.icons.has(icon) ||
      this.names.some(part => name.includes(part));
  }
}

// Fully build a replacement before exposing it to synchronous panel and icon lookups.
export class EquipmentIndex {
  private depth: Set<number>;
  private land: TagIndex;
  private resistance: TagIndex[];

  constructor(rules: EquipmentRules) {
    const groups = validateEquipment(rules).equipmentGroups;
    this.depth = new Set(groups.depthCharge.includeMasterIds);
    this.land = new TagIndex(groups.landAttackBomber);
    this.resistance = RESISTANCE_GROUPS.map(key => new TagIndex(groups[key]));
  }

  depthCharge(id: number): boolean { return this.depth.has(id); }

  landAttack(id: number, type: number, icon: number, name: string): boolean {
    return this.land.matches(id, type, icon, name);
  }

  resistanceType(id: number, type: number, icon: number, name: string): number {
    return this.resistance.findIndex(tag => tag.matches(id, type, icon, name)) + 1;
  }
}

interface CurrentIndex {
  key: string;
  index: EquipmentIndex;
}
let current: CurrentIndex | null = null;

export function installEquipmentClassification(key: string, rules: EquipmentRules): void {
  if (current?.key === key) return;
  current = { key, index: new EquipmentIndex(rules) };
}

export function isDepthChargeIconMasterId(masterId: number): boolean {
  return current?.index.depthCharge(masterId) ?? false;
}

export function isLandAttackBomber(masterId: number, equipType: number = 0, iconId: number = 0, name: string = ''): boolean {
  return current?.index.landAttack(masterId, equipType, iconId, name) ?? false;
}

export function getAntiAirResistanceType(masterId: number, equipType: number = 0, iconId: number = 0, name: string = ''): number {
  return current?.index.resistanceType(masterId, equipType, iconId, name) ?? 0;
}
