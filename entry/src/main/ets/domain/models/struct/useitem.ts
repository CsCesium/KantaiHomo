export interface UseItemStack {
  itemId: number;
  count: number;
  updatedAt: number;
  extras?: Record<string, unknown>;
}

export interface PurchasedItem {
  packageId: number;
  name: string;
  count: number;
}

