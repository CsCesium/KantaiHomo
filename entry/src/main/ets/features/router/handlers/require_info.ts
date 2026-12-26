import type { RequireInfoUpdateEvent } from '../../../domain/events/require_info';
import { admiralToRow, kdockToRow } from '../../../domain/models';
import { getGameState, updateAdmiral, updateKdocks, updateUseItems } from '../../state';
import { registerHandler } from '../persist/registry';
import type { Handler, HandlerEvent, PersistDeps } from '../persist/type';

class RequireInfoPersistHandler implements Handler {
  async handle(ev: HandlerEvent, deps: PersistDeps): Promise<void> {
    if (ev.type === 'PURCHASED_ITEMS_UPDATE') {
      getGameState().updatePurchasedItems(ev.payload);
      return;
    }
    if (ev.type === 'PURCHASED_ITEM_CLAIMED') {
      getGameState().claimPurchasedItem(ev.payload.packageId);
      return;
    }
    if (ev.type === 'USEITEMS_UPDATE') {
      updateUseItems(ev.payload);
      return;
    }
    if (ev.type !== 'REQUIRE_INFO_UPDATE') return;

    const payload = (ev as RequireInfoUpdateEvent).payload;

    // Login refreshes regular inventory. Packages arrive only after opening the item list.
    getGameState().updatePurchasedItems(null);
    updateAdmiral(payload.admiral);
    updateKdocks(payload.kdocks);
    if (payload.useItems) updateUseItems(payload.useItems);

    if (deps.repos?.admiral) {
      await deps.repos.admiral.upsert(admiralToRow(payload.admiral));
    } else {
      console.warn('[persist][REQUIRE_INFO_UPDATE] admiral repo missing');
    }

    if (deps.repos?.build) {
      const rows = payload.kdocks.map(kdockToRow);
      await deps.repos.build.upsertBatch(rows);
    } else {
      console.warn('[persist][REQUIRE_INFO_UPDATE] build repo missing');
    }

    console.info(`[require_info] admiral + ${payload.kdocks.length} kdock(s); useItems=${payload.useItems?.length ?? 'absent'}`);
  }
}

const handler = new RequireInfoPersistHandler();
registerHandler('REQUIRE_INFO_UPDATE', handler);
registerHandler('USEITEMS_UPDATE', handler);
registerHandler('PURCHASED_ITEMS_UPDATE', handler);
registerHandler('PURCHASED_ITEM_CLAIMED', handler);
