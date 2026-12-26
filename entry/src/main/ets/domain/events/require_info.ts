import type { Admiral } from "../models/struct/admiral"
import type { Kdock } from "../models/struct/k_dock"
import type { PurchasedItem, UseItemStack } from "../models/struct/useitem"
import { PayloadEvent } from "./type"

export interface RequireInfoUpdatePayload {
  admiral: Admiral
  kdocks: Kdock[]
  useItems?: UseItemStack[]
}

export type RequireInfoUpdateEvent = PayloadEvent<'REQUIRE_INFO_UPDATE', RequireInfoUpdatePayload>

export type UseItemsUpdateEvent = PayloadEvent<'USEITEMS_UPDATE', UseItemStack[]>
export type PurchasedItemsUpdateEvent = PayloadEvent<'PURCHASED_ITEMS_UPDATE', PurchasedItem[]>
export type PurchasedItemClaimedEvent = PayloadEvent<'PURCHASED_ITEM_CLAIMED', { packageId: number }>
export type AnyRequireInfoEvt = RequireInfoUpdateEvent | UseItemsUpdateEvent | PurchasedItemsUpdateEvent | PurchasedItemClaimedEvent
