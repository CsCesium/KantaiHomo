import { SlotItemEquipType } from '../../domain/models/struct/slotitem';
import type { GameState } from '../state/type';

// The main shelf and extension determine display order only. New event items
// still appear even if they have not been assigned a position here yet.
const SHELF_ORDER = [
  55, 57, 4, 59, 60, 56, 61, 74,
  10, 11, 12, 54, 58, 52, 63, 64,
  1, 2, 3, 49, 50, 51, 62, 97,
  70, 65, 71, 69, 66, 67, 73, 95,
  96, 89, 78, 101, 75, 77, 92, 100,
  76, 91, 94, 98, 99, 90, 102,
];
const SHELF_IDS = new Set(SHELF_ORDER);

// Equipment master ID -> use-item ID. Their counts represent the same copies.
const EQUIPMENT_ITEMS = new Map<number, number>([
  [42, 50], [43, 51], [145, 66], [146, 67], [150, 69], [241, 76],
]);
const FALLBACK_NAMES = new Map<number, string>([
  [1, '高速修复材'], [2, '高速建造材'], [3, '开发资材'], [4, '改修资材'],
  [50, '応急修理要員'], [51, '応急修理女神'], [55, '書類一式＆指輪'], [57, '勲章'],
  [66, '戦闘糧食'], [67, '洋上補給'], [69, '秋刀魚の缶詰'], [76, '戦闘糧食(特別なおにぎり)'],
]);

export interface ResourceItem {
  key: string;
  name: string;
  count: number | null;
  equipped?: number;
  highlight?: string;
}

export interface ItemInventory {
  team: ResourceItem;
  goddess: ResourceItem;
  ring: ResourceItem;
  medal: ResourceItem;
  owned: ResourceItem[];
  purchased: ResourceItem[] | null;
  synced: boolean;
}

function tallyEquipment(state: Readonly<GameState>, rows: Map<number, ResourceItem>,
  consumed?: ReadonlySet<number>): ResourceItem[] {
  const equipment = new Map<number, ResourceItem>();
  const showEquipped = state.ships.size > 0 && state.slotItemInventoryReady;
  EQUIPMENT_ITEMS.forEach((itemId, masterId) => {
    const row = rows.get(itemId)!;
    row.name = state.useItemMasterNames.get(itemId)?.trim() || state.slotItemNames.get(masterId)?.trim() || row.name;
    // A partial patch cannot establish a total. Keep an explicit use-item
    // count until a full equipment snapshot is available.
    if (state.slotItemInventoryReady) row.count = 0;
    else if (!state.useItemCounts?.has(itemId)) row.count = null;
    if (showEquipped) row.equipped = 0;
    equipment.set(masterId, row);
  });
  if (!state.slotItemInventoryReady) return [];

  const equipped = new Set<number>();
  state.ships.forEach(ship => {
    for (const uid of ship.slots) {
      if (uid > 0) equipped.add(uid);
    }
    if (ship.exSlot > 0) equipped.add(ship.exSlot);
  });

  const extra: ResourceItem[] = [];
  state.slotItemIndex.forEach((masterId, uid) => {
    if (consumed?.has(uid)) return;
    let row = equipment.get(masterId);
    if (!row) {
      const type = state.slotItemEquipTypes.get(masterId);
      if (type !== SlotItemEquipType.Ration && type !== SlotItemEquipType.Supply) return;
      row = {
        key: 'equip-' + masterId, name: state.slotItemNames.get(masterId)?.trim() || '补给道具 #' + masterId,
        count: 0, equipped: showEquipped ? 0 : undefined,
      };
      equipment.set(masterId, row);
      extra.push(row);
    }
    if (row.count !== null) row.count++;
    if (row.equipped !== undefined && equipped.has(uid)) row.equipped++;
  });
  return extra;
}

export function itemInventory(state: Readonly<GameState>, consumed?: ReadonlySet<number>): ItemInventory {
  const counts = state.useItemCounts;
  const rows = new Map<number, ResourceItem>();
  const extraIds = Array.from(counts?.keys() ?? []).filter(id => !SHELF_IDS.has(id)).sort((a, b) => a - b);
  for (const id of SHELF_ORDER.concat(extraIds)) {
    rows.set(id, {
      key: 'item-' + id,
      name: state.useItemMasterNames.get(id)?.trim() || FALLBACK_NAMES.get(id) || '道具 #' + id,
      count: counts ? counts.get(id) ?? 0 : null,
    });
  }

  // Use-item 1 is repair, 2 is build. The material API reports them in reverse order.
  if (state.materials) {
    rows.get(1)!.count = state.materials.instantRepair;
    rows.get(2)!.count = state.materials.instantBuild;
    rows.get(3)!.count = state.materials.devMaterial;
    rows.get(4)!.count = state.materials.screw;
  }
  const extra = tallyEquipment(state, rows, consumed);
  const team = rows.get(50)!;
  const goddess = rows.get(51)!;
  const ring = rows.get(55)!;
  const medal = rows.get(57)!;
  team.highlight = '损管要员';
  goddess.highlight = '损管女神';
  ring.highlight = '戒指';
  medal.highlight = '勋章';
  const owned = Array.from(rows.values()).filter(row => (row.count ?? 0) > 0).concat(extra);
  const purchased = state.purchasedItems ? Array.from(state.purchasedItems.values()).map(item => ({
    key: 'pay-' + item.packageId, name: item.name, count: item.count,
  })) : null;
  return { team, goddess, ring, medal, owned, purchased,
    synced: !!counts && !!state.materials && state.slotItemInventoryReady };
}

export function filterItems(items: ResourceItem[], query: string): ResourceItem[] {
  const key = query.trim().toLowerCase();
  if (!key) return items;
  return items.filter(item => item.name.toLowerCase().includes(key) || item.highlight?.includes(key));
}

export function equippedText(item: ResourceItem): string {
  if (item.count === null || item.equipped === undefined) return '';
  return '已装备 ' + item.equipped + ' · 闲置 ' + (item.count - item.equipped);
}
