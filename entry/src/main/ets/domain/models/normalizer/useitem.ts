import type { ApiPurchasedItemRaw, ApiUseItemRaw } from "../api/useitem";
import type { PurchasedItem, UseItemStack } from "../struct/useitem";

export function normalizeUseItem(raw: ApiUseItemRaw, now: number = Date.now()): UseItemStack {
  return {
    itemId: raw.api_id,
    count: raw.api_count ?? 0,
    updatedAt: now,
    extras: raw,
  };
}

export function normalizeUseItems(raw: ApiUseItemRaw[] | undefined, now: number = Date.now()): UseItemStack[] {
  return (raw ?? []).map((x) => normalizeUseItem(x, now));
}

export function normalizePurchasedItems(raw: ApiPurchasedItemRaw[]): PurchasedItem[] {
  const items: PurchasedItem[] = [];
  for (const row of raw) {
    const packageId = Number(row?.api_payitem_id);
    const count = Number(row?.api_count);
    if (!Number.isInteger(packageId) || packageId <= 0 || !Number.isInteger(count) || count <= 0) continue;
    items.push({ packageId, name: row.api_name?.trim() || '已购道具 #' + packageId, count });
  }
  return items;
}
