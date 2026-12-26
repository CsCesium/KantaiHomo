import type { ApiDump } from '../../../infra/web/types';
import type { SlotItemsUpdateEvent } from '../../../domain/events/slotitem';
import type { AnyRequireInfoEvt, RequireInfoUpdateEvent } from '../../../domain/events/require_info';
import type { ApiPurchasedItemRaw, ApiUseItemRaw } from '../../../domain/models/api/useitem';
import type { ApiUseitemRespRaw } from '../../../domain/models/api/member';
import { normalizePurchasedItems, normalizeUseItems } from '../../../domain/models/normalizer/useitem';
import type { ApiRequireInfoRespRaw } from '../../../domain/models/api/require_info';
import { normalizeRequireInfo } from '../../../domain/models/normalizer/require_info';
import { EndpointRule, ParserCtx, mkEvt, detectEndpoint } from './common';
import { parseFormBody, parseSvdata } from '../../utils/common';

const RULES: EndpointRule[] = [
  { endpoint: '/api_get_member/require_info', match: (url) => url.includes('/api_get_member/require_info') },
  { endpoint: '/api_get_member/useitem', match: (url) => url.includes('/api_get_member/useitem') },
  { endpoint: '/api_get_member/payitem', match: (url) => url.includes('/api_get_member/payitem') },
  { endpoint: '/api_req_member/payitemuse', match: (url) => url.includes('/api_req_member/payitemuse') },
];

export function matchesRequireInfo(url: string): boolean {
  return detectEndpoint(url, RULES) !== null;
}

type RequireInfoEvt = SlotItemsUpdateEvent | AnyRequireInfoEvt;

export function parseRequireInfo(dump: ApiDump): RequireInfoEvt[] | null {
  const endpoint = detectEndpoint(dump.url, RULES);
  if (!endpoint) return null;

  const ctx: ParserCtx = {
    ts: Date.now(),
    url: dump.url,
    endpoint,
    requestBody: dump.requestBody,
    responseText: dump.responseText,
  };

  if (endpoint === '/api_get_member/payitem') {
    const response = parseSvdata<{ api_result: number; api_data?: ApiPurchasedItemRaw[] | null }>(ctx.responseText);
    if (response?.api_result !== 1 || (response.api_data !== null && !Array.isArray(response.api_data))) return null;
    return [mkEvt(ctx, 'PURCHASED_ITEMS_UPDATE', ['payitems', ctx.ts], normalizePurchasedItems(response.api_data ?? []))];
  }

  if (endpoint === '/api_req_member/payitemuse') {
    const response = parseSvdata<{ api_result: number; api_data?: { api_caution_flag?: number } }>(ctx.responseText);
    if (response?.api_result !== 1) return null;
    const params = parseFormBody(ctx.requestBody);
    const packageId = params.getInt('api_payitem_id');
    // A capacity warning asks for confirmation. Only the confirmed request spends a package.
    const caution = Number(response.api_data?.api_caution_flag) > 0;
    if (packageId <= 0 || (caution && params.getInt('api_force_flag') !== 1)) return null;
    return [mkEvt(ctx, 'PURCHASED_ITEM_CLAIMED', ['payitemuse', packageId, ctx.ts], { packageId })];
  }

  if (endpoint === '/api_get_member/useitem') {
    const response = parseSvdata<{ api_result: number; api_data?: ApiUseItemRaw[] | ApiUseitemRespRaw }>(ctx.responseText);
    if (response?.api_result !== 1) return null;
    const items = Array.isArray(response.api_data) ? response.api_data : response.api_data?.api_useitem;
    if (!Array.isArray(items)) return null;
    return [mkEvt(ctx, 'USEITEMS_UPDATE', ['useitems', ctx.ts], normalizeUseItems(items, ctx.ts))];
  }

  const js = parseSvdata<{ api_data?: ApiRequireInfoRespRaw }>(ctx.responseText);
  const data = js?.api_data;
  if (!data) return null;

  const snapshot = normalizeRequireInfo(data, ctx.ts);
  const out: RequireInfoEvt[] = [];

  if (Array.isArray(data.api_slot_item)) {
    out.push(mkEvt(
      ctx,
      'SLOTITEMS_UPDATE',
      ['require-info-slotitems', snapshot.slotItems.length, ctx.ts],
      snapshot.slotItems
    ) as SlotItemsUpdateEvent);
  }

  out.push(mkEvt(
    ctx,
    'REQUIRE_INFO_UPDATE',
    ['require-info', ctx.ts],
    {
      admiral: snapshot.admiral,
      kdocks: snapshot.kdocks,
      useItems: Array.isArray(data.api_useitem) ? snapshot.useItems : undefined,
    }
  ) as RequireInfoUpdateEvent);

  return out.length > 0 ? out : null;
}
