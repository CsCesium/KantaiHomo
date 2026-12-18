import { getKnownUseItemCount, getUseItemMasterName } from '../state/game_state';

export function battleDropLabel(shipName?: string | null, itemId?: number | null, itemName?: string): string {
  const ship = shipName?.trim() ?? '';
  if (!itemId || itemId <= 0) return ship;
  const item = itemName?.trim() || getUseItemMasterName(itemId) || `道具 #${itemId}`;
  const count = getKnownUseItemCount(itemId);
  const itemLabel = count === undefined ? item : `${item}(${count})`;
  return ship ? `${ship} · ${itemLabel}` : itemLabel;
}
