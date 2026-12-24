import type { GameState, ShipState } from '../../../main/ets/features/state/type';

// Only the fields read by evaluateExpedition. Never touch the game's shared state or account storage.
export function expeditionFleet(): GameState {
  const ships = new Map<number, ShipState>();
  const types = new Map<number, number>();
  for (const uid of [1, 2, 3]) {
    ships.set(uid, { uid, masterId: uid, name: uid === 1 ? '大鷹' : '海防', level: 90, cond: 55,
      needsResupply: false, slots: [], slotCount: 0, exSlot: -1,
      fireCur: 60, aaCur: 60, aswCur: 60, scoutCur: 60 } as ShipState);
    types.set(uid, uid === 1 ? 7 : 1);
  }
  return { decks: [{ deckId: 2, shipUids: [1, 2, 3] }], ships, shipMasterStype: types,
    slotItemIndex: new Map<number, number>(), slotItemAsw: new Map<number, number>(),
    slotItemEquipTypes: new Map<number, number>() } as GameState;
}
