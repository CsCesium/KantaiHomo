import type { GameState } from '../state/type';

export type EquipStatusFilter = 'all' | 'kaisyuu' | 'mastered' | 'equipped' | 'spare';

interface EquipOwner {
  key: string;
  label: string;
}

interface EquipCopy {
  level: number;
  alv: number;
  owner?: EquipOwner;
}

export interface EquipStock {
  masterId: number;
  total: number;
  equipped: number;
  matches: EquipCopy[];
  maxLevel: number;
  maxAlv: number;
}

export interface EquipHolder {
  label: string;
  equipped: boolean;
  alv: number;
  count: number;
}

export interface EquipLevelRow {
  level: number;
  count: number;
  holders: EquipHolder[];
}

export function indexOwners(state: Readonly<GameState>): Map<number, EquipOwner> {
  const owners = new Map<number, EquipOwner>();
  for (const base of state.lbases) {
    const owner: EquipOwner = {
      key: `base-${base.areaId}-${base.baseId}`,
      label: base.name ? `陆航 · ${base.name}` : `第${base.baseId}基地航空队`,
    };
    for (const squad of base.squadrons) {
      if (squad.slotId > 0 && squad.state !== 0) owners.set(squad.slotId, owner);
    }
  }
  state.ships.forEach(ship => {
    const name = state.shipMasterNames.get(ship.masterId) || ship.name;
    const owner: EquipOwner = {
      key: `ship-${ship.uid}`,
      label: `${name && !/^#\d+$/.test(name) ? name : '未知舰娘'} Lv.${ship.level}`,
    };
    for (const uid of ship.slots) {
      if (uid > 0) owners.set(uid, owner);
    }
    if (ship.exSlot > 0) owners.set(ship.exSlot, owner);
  });
  return owners;
}

function matchesStatus(copy: EquipCopy, status: EquipStatusFilter): boolean {
  switch (status) {
    case 'kaisyuu': return copy.level > 0;
    case 'mastered': return copy.alv > 0;
    case 'equipped': return copy.owner !== undefined;
    case 'spare': return copy.owner === undefined;
    default: return true;
  }
}

/** 按图鉴型号合并。筛选只限制明细和排序，持有总数始终包含该型号的全部实例。 */
export function buildEquipInventory(state: Readonly<GameState>, status: EquipStatusFilter): EquipStock[] {
  const owners = indexOwners(state);
  const inventory = new Map<number, EquipStock>();
  state.slotItemIndex.forEach((masterId, uid) => {
    let stock = inventory.get(masterId);
    if (!stock) {
      stock = { masterId, total: 0, equipped: 0, matches: [], maxLevel: 0, maxAlv: 0 };
      inventory.set(masterId, stock);
    }
    const copy: EquipCopy = {
      level: state.slotItemLevels.get(uid) ?? 0,
      alv: state.slotItemAlvs.get(uid) ?? 0,
      owner: owners.get(uid),
    };
    stock.total++;
    if (copy.owner) stock.equipped++;
    if (!matchesStatus(copy, status)) return;
    stock.matches.push(copy);
    stock.maxLevel = Math.max(stock.maxLevel, copy.level);
    stock.maxAlv = Math.max(stock.maxAlv, copy.alv);
  });
  return Array.from(inventory.values());
}

/** 仅在展开时按改修星级整理。相同装备者的同熟练度副本合计，保留同名舰的区别。 */
export function equipLevelRows(stock: EquipStock): EquipLevelRow[] {
  const byLevel = new Map<number, Map<string, EquipHolder>>();
  for (const copy of stock.matches) {
    let holders = byLevel.get(copy.level);
    if (!holders) {
      holders = new Map<string, EquipHolder>();
      byLevel.set(copy.level, holders);
    }
    const key = `${copy.owner?.key ?? 'spare'}-${copy.alv}`;
    const holder = holders.get(key);
    if (holder) {
      holder.count++;
    } else {
      holders.set(key, {
        label: copy.owner?.label ?? '未装备',
        equipped: copy.owner !== undefined,
        alv: copy.alv,
        count: 1,
      });
    }
  }
  const rows: EquipLevelRow[] = [];
  byLevel.forEach((group, level) => {
    const holders = Array.from(group.values());
    holders.sort((a, b) => a.equipped === b.equipped ? b.alv - a.alv : a.equipped ? -1 : 1);
    const count = holders.reduce((sum, holder) => sum + holder.count, 0);
    rows.push({ level, count, holders });
  });
  return rows.sort((a, b) => b.level - a.level);
}
