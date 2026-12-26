export interface ApiUseItemRaw {
  api_id: number;
  api_count: number;
  [k: string]: unknown;
}

/** api_get_member/payitem returns packages that have not been claimed yet. */
export interface ApiPurchasedItemRaw {
  api_payitem_id: string | number;
  api_name?: string;
  api_count: number;
}
