import type { SlotItemsUpdateEvent } from '../../../domain/events/slotitem';
import { SlotItem, slotItemToRow } from '../../../domain/models';
import { getGameState, updateSlotItemIndex } from '../../state';
import type { ApiSlotItemRaw } from '../../../domain/models/api/slotitem';
import { registerHandler } from '../persist/registry';
import type { Handler, HandlerEvent, PersistDeps } from '../persist/type';

class SlotItemPersistHandler implements Handler {
  async handle(ev: HandlerEvent, deps: PersistDeps): Promise<void> {
    if (ev.type !== 'SLOTITEMS_UPDATE') return;

    const payload = (ev as SlotItemsUpdateEvent).payload;
    this.updateState(payload);

    if (!deps.repos?.slotitem) {
      console.warn('[persist][SLOTITEMS_UPDATE] repository not provided');
      return;
    }

    const rows = payload.map(slotItemToRow);
    await deps.repos.slotitem.upsertBatch(rows);
    console.info(`[slotitem] updated ${payload.length} item(s)`);
  }

  private updateState(payload: SlotItem[]): void {
    updateSlotItemIndex(payload.map(item => ({
      uid: item.uid,
      masterId: item.masterId,
      locked: item.extras && item.extras.api_locked === undefined ? undefined : item.locked,
      level: item.level ?? 0,
      alv: item.alv ?? 0,
    })), 'replace');
  }
}

registerHandler('SLOTITEMS_UPDATE', new SlotItemPersistHandler());

export interface EquipmentChange {
  api_locked?: number;
  api_get_items?: ApiSlotItemRaw[];
  api_slot_item?: ApiSlotItemRaw;
  api_use_slot_id?: number[];
  api_after_slot?: ApiSlotItemRaw;
}

/** Apply successful incremental updates after quest counting has read the old inventory. */
export function patchEquipment(url: string, data: EquipmentChange, uid: number, selected: string): void {
  const manager = getGameState();
  if (url.includes('/api_req_kaisou/lock')) {
    const masterId = manager.getState().slotItemIndex.get(uid);
    if (masterId && (data.api_locked === 0 || data.api_locked === 1)) {
      updateSlotItemIndex([{ uid, masterId, locked: data.api_locked === 1 }]);
    }
  } else if (url.includes('/api_req_kousyou/destroyitem2')) {
    manager.removeSlotItems(selected.split(',').map(Number).filter(id => id > 0));
  } else {
    const remodel = url.includes('/api_req_kousyou/remodel_slot');
    if (remodel && Array.isArray(data.api_use_slot_id)) manager.removeSlotItems(data.api_use_slot_id);
    const item = remodel ? data.api_after_slot : data.api_slot_item;
    const items = data.api_get_items ?? (item ? [item] : []);
    updateSlotItemIndex(items.filter(raw => raw.api_id > 0 && raw.api_slotitem_id > 0).map(raw => ({
      uid: raw.api_id, masterId: raw.api_slotitem_id, level: raw.api_level, alv: raw.api_alv,
      locked: remodel && raw.api_locked === undefined ? undefined : raw.api_locked === 1,
    })));
  }
}
