import { TransportKind, TransportTable, validateTransportPoints } from './transportRules';

export interface TransportItem {
  kind: TransportKind;
  tp: number;
}

class TransportIndex {
  readonly shipTypes = new Map<number, number>();
  readonly bonuses = new Map<number, number>();
  readonly byType = new Map<number, TransportItem>();
  readonly byId = new Map<number, TransportItem>();
  readonly equipment = new Map<number, number>();
  readonly consumables = new Set<number>();

  constructor(data?: TransportTable) {
    if (!data) return;
    for (const row of data.shipTypes) this.shipTypes.set(row.id, row.tp);
    for (const row of data.shipBonuses) this.bonuses.set(row.id, row.tp);
    for (const group of data.equipment) {
      const item: TransportItem = { kind: group.kind, tp: group.tp };
      for (const type of group.types) this.byType.set(type, item);
      for (const id of group.ids) {
        this.byId.set(id, item);
        this.equipment.set(id, item.tp);
        if (item.kind === 'ration') this.consumables.add(id);
      }
    }
  }
}

let current = new TransportIndex();
export let SHIP_TYPE_TP: ReadonlyMap<number, number> = current.shipTypes;
export let SPECIAL_SHIP_TP: ReadonlyMap<number, number> = current.bonuses;
export let EQUIPMENT_TP: ReadonlyMap<number, number> = current.equipment;
export let CONSUMABLE_TP_EQUIPMENT: ReadonlySet<number> = current.consumables;

export function installTransportPoints(data: TransportTable): void {
  const next = new TransportIndex(validateTransportPoints(data));
  current = next;
  SHIP_TYPE_TP = next.shipTypes;
  SPECIAL_SHIP_TP = next.bonuses;
  EQUIPMENT_TP = next.equipment;
  CONSUMABLE_TP_EQUIPMENT = next.consumables;
}

export function transportPointsReady(): boolean {
  return current.shipTypes.size > 0;
}

export function getShipTypeTP(stype: number): number {
  return current.shipTypes.get(stype) ?? 0;
}

export function getSpecialShipTP(masterId: number): number {
  return current.bonuses.get(masterId) ?? 0;
}

// A live api_type[2] is authoritative even if this build has no TP entry for that type.
export function transportItem(masterId: number, equipType?: number): TransportItem | undefined {
  return equipType === undefined || equipType === 0 ? current.byId.get(masterId) : current.byType.get(equipType);
}

export function getEquipmentTP(masterId: number, equipType?: number): number {
  return transportItem(masterId, equipType)?.tp ?? 0;
}

export function isTransportEquipment(masterId: number, equipType?: number): boolean {
  return getEquipmentTP(masterId, equipType) > 0;
}

export function isConsumableTPEquipment(masterId: number, equipType?: number): boolean {
  return transportItem(masterId, equipType)?.kind === 'ration';
}
