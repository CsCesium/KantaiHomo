import type { ApiDump } from '../../../infra/web/types';
import type { SlotItemsUpdateEvent } from '../../../domain/events/slotitem';
import type { AnyRequireInfoEvt, RequireInfoUpdateEvent } from '../../../domain/events/require_info';
import type { ApiUseItemRaw } from '../../../domain/models/api/useitem';
import { normalizeUseItems } from '../../../domain/models/normalizer/useitem';
import type { ApiRequireInfoRespRaw } from '../../../domain/models/api/require_info';
import { normalizeRequireInfo } from '../../../domain/models/normalizer/require_info';
import { EndpointRule, ParserCtx, mkEvt, detectEndpoint } from './common';
import { parseSvdata } from '../../utils/common';

const RULES: EndpointRule[] = [
  { endpoint: '/api_get_member/require_info', match: (url) => url.includes('/api_get_member/require_info') },
  { endpoint: '/api_get_member/useitem', match: (url) => url.includes('/api_get_member/useitem') },
];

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

  if (endpoint === '/api_get_member/useitem') {
    const response = parseSvdata<{ api_result: number; api_data?: ApiUseItemRaw[] }>(ctx.responseText);
    if (response?.api_result !== 1 || !Array.isArray(response.api_data)) return null;
    return [mkEvt(ctx, 'USEITEMS_UPDATE', ['useitems', ctx.ts], normalizeUseItems(response.api_data, ctx.ts))];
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
