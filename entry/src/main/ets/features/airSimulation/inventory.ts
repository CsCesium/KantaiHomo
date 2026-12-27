import { sanitizeUserKey } from '../../infra/storage/userKey';
import type { GameState } from '../state/type';
import type { EquipmentTables, ExtraSlotRule } from '../../domain/models/api/start2';
import { LBAS_EQUIP_TYPES } from '../calc/air/lbas_fighter_power';
import { indexOwners } from '../panel/equipInventory';

export interface Position {
  key: string;
  label: string;
  equipped: number;
  ship: number;
  type: number;
  subclass: number;
  extra: boolean;
  base: boolean;
  capacity?: number;
}
export interface Edit {
  key: string;
  from: number;
  to: number;
  ship: number;
}
export interface Assignment {
  targets: string[];
  active?: boolean;
}
export interface Draft {
  account: number;
  edits: Edit[];
  assignments: Record<string, Assignment>;
}
export interface InventoryItem {
  uid: number;
  name: string;
  owner: string;
  status: string;
  type: number;
}

let activeTables: EquipmentTables = { capacities: {}, classes: {} };
export function setEquipmentTables(tables: EquipmentTables): void {
  activeTables = tables;
}
export function equipmentTables(): EquipmentTables {
  return activeTables;
}
export function draftKey(account: number): string {
  if (!Number.isSafeInteger(account) || account <= 0) throw Error('请先同步母港');
  return 'air_draft_v1_' + sanitizeUserKey(String(account));
}
export function restore(account: number, json = ''): Draft {
  try {
    const d = JSON.parse(json) as Draft;
    if (
      d.account === account &&
      Array.isArray(d.edits) &&
      d.assignments &&
      typeof d.assignments === 'object' &&
      !Array.isArray(d.assignments) &&
      new Set(d.edits.map((e) => e.key)).size === d.edits.length &&
      d.edits.every(
        (e) =>
          typeof e.key === 'string' &&
          Number.isInteger(e.ship) &&
          Number.isInteger(e.to) &&
          e.to >= 0 &&
          Number.isInteger(e.from) &&
          e.from >= 0
      ) &&
      Object.values(d.assignments).every(
        (v) =>
          Array.isArray(v.targets) &&
          v.targets.length === 2 &&
          v.targets.every((t) => typeof t === 'string') &&
          (v.active === undefined || typeof v.active === 'boolean')
      )
    )
      return d;
  } catch (_) {
    /* Unknown storage versions never leak into another account. */
  }
  return { account, edits: [], assignments: {} };
}

export function positions(
  state: Readonly<GameState>,
  decks: number[],
  area: number,
  tables = activeTables
): Position[] {
  const slots: Position[] = [];
  for (const deckId of decks) {
    const deck = state.decks.find((d) => d.deckId === deckId);
    if (!deck || !deck.shipUids.some((i) => i > 0)) throw Error('舰队尚未同步');
    for (const uid of deck.shipUids) {
      if (uid <= 0) continue;
      const ship = state.ships.get(uid);
      if (!ship) throw Error('舰娘数据待同步');
      const capacity = tables.capacities[ship.masterId];
      for (let i = 0; i < ship.slotCount + (ship.exSlot !== 0 ? 1 : 0); i++) {
        const extra = i === ship.slotCount;
        const slot = extra ? '增设' : String(i + 1);
        slots.push({
          key: 's' + uid + '/' + slot,
          label: ship.name + ' Lv.' + ship.level + ' · ' + slot,
          equipped: Math.max(0, (extra ? ship.exSlot : ship.slots[i]) || 0),
          ship: ship.masterId,
          type: state.shipMasterStype.get(ship.masterId) ?? 0,
          subclass: state.shipMasterCtype.get(ship.masterId) ?? 0,
          base: false,
          extra,
          capacity: extra ? 0 : capacity?.[i],
        });
      }
    }
  }
  for (const b of state.lbases.filter((b) => b.areaId === area)) {
    for (let i = 1; i <= 4; i++) {
      const sq = b.squadrons.find((s) => s.squadronId === i);
      slots.push({
        key: baseKey(area, b.baseId) + '/' + i,
        label: '基地 ' + b.baseId + ' · ' + i,
        base: true,
        extra: false,
        equipped: Math.max(0, sq?.slotId ?? 0),
        ship: 0,
        type: 0,
        subclass: 0,
        capacity: sq?.maxCount,
      });
    }
  }
  return slots;
}
export function baseKey(area: number, id: number): string {
  return 'b' + area + '-' + id;
}
// Supply and equipment responses can omit the real action (-1). Only a
// confirmed order can clear a saved override, even when retargeting a wave.
export function reconcileAssignment(saved: Assignment, actionKind: number): Assignment {
  if (![0, 1, 2, 3, 4].includes(actionKind) || saved.active !== (actionKind === 1)) return saved;
  return { targets: saved.targets };
}
export function gearName(state: Readonly<GameState>, uid: number): string {
  if (!uid) return '空';
  const id = state.slotItemIndex.get(uid);
  if (!id) return '已失效 #' + uid;
  const star = state.slotItemLevels.get(uid) ?? 0;
  const skill = state.slotItemAlvs.get(uid) ?? 0;
  return (state.slotItemNames.get(id) ?? '#' + id) + (star ? ' ★' + star : '') + (skill ? ' 熟' + skill : '');
}
function contains(list: number[] | Record<string, number> | undefined, id: number): boolean {
  return Array.isArray(list)
    ? list.includes(id)
    : !!list && Object.prototype.hasOwnProperty.call(list, String(id));
}
function special(rule: ExtraSlotRule | undefined, p: Position): boolean {
  return (
    !!rule &&
    (contains(rule.api_ship_ids, p.ship) ||
      contains(rule.api_ctypes, p.subclass) ||
      contains(rule.api_stypes, p.type) ||
      contains(rule.api_stypes, 99))
  );
}
export function eligibility(pos: Position, id: number, type: number, rules = activeTables): string {
  if (!type) return '待确认';
  if (pos.base) return LBAS_EQUIP_TYPES.has(type) ? '' : '不适用';
  if (pos.extra) {
    if (rules.excluded?.[pos.ship]?.includes(type)) return '不适用';
    const overrides = rules.extraShips;
    const override = Array.isArray(overrides) ? overrides.find((r) => r.api_slotitem_id === id) : overrides?.[id];
    if (special(override, pos)) return '';
    if (!rules.extra) return '待确认';
    if (!Object.values(rules.extra).includes(type)) return '不适用';
  }
  const rule = rules.ships?.[pos.ship]?.api_equip_type;
  if (rule) {
    const value = rule[type];
    if (Array.isArray(value)) return value.includes(id) ? '' : '不适用';
    if (value === null || value === 0 || value === false) return '';
    return value === undefined ? '不适用' : '待确认';
  }
  const generic = rules.classes[pos.type];
  if (!generic) return '待确认';
  return generic[type] ? '' : '不适用';
}
export function inventory(
  state: Readonly<GameState>,
  pos: Position,
  filter: string,
  onlyFree: boolean,
  rules = activeTables,
  edits: Edit[] = [],
  slots: Position[] = []
): InventoryItem[] {
  const owners = indexOwners(state);
  const result: InventoryItem[] = [];
  const moved = new Map<number, string>();
  for (const e of edits) {
    const slot = slots.find((s) => s.key === e.key);
    if (slot && e.from) owners.delete(e.from);
    if (slot && e.to) moved.set(e.to, slot.label);
  }
  const needle = filter.trim().toLowerCase();
  state.slotItemIndex.forEach((id, uid) => {
    const owner = moved.get(uid) ?? owners.get(uid)?.label ?? '';
    if (owner && onlyFree) return;
    const type = state.slotItemEquipTypes.get(id) ?? 0;
    const status = eligibility(pos, id, type, rules);
    if (status === '不适用') return;
    const name = gearName(state, uid);
    if (!(name + ' ' + owner).toLowerCase().includes(needle)) return;
    result.push({ uid, name, owner, status, type });
  });
  return result.sort(
    (a, b) =>
      a.status.localeCompare(b.status) || Number(!!a.owner) - Number(!!b.owner) || a.type - b.type || a.uid - b.uid
  );
}
export function effective(pos: Position, edits: Edit[]): number {
  return edits.find((e) => e.key === pos.key)?.to ?? pos.equipped;
}
/** Build a fresh diff. All reads from the game are immutable, including the previous owner. */
export function move(
  state: Readonly<GameState>,
  slots: Position[],
  draft: Draft,
  key: string,
  uid: number,
  rules = activeTables
): Draft {
  if (draft.account !== state.admiral?.memberId) throw Error('账号已变更');
  const target = slots.find((s) => s.key === key);
  if (!target) throw Error('槽位不可用');
  if (uid) {
    const id = state.slotItemIndex.get(uid);
    if (!id || eligibility(target, id, state.slotItemEquipTypes.get(id) ?? 0, rules))
      throw Error('该装备适配条件未满足');
  }
  // Only rebase the requested position and the previous owner of this instance.
  // An unrelated edit may still have a live conflict which must remain visible.
  const edits = draft.edits.filter((e) => e.key !== key && (!uid || e.to !== uid));
  for (const slot of slots) {
    if (slot.key !== key && (!uid || effective(slot, draft.edits) !== uid)) continue;
    const to = slot.key === key ? uid : 0;
    if (to !== slot.equipped) edits.push({ key: slot.key, from: slot.equipped, to, ship: slot.ship });
  }
  return { ...draft, edits };
}
export interface Merge {
  draft: Draft;
  conflicts: string[];
}
export function reconcile(
  state: Readonly<GameState>,
  slots: Position[],
  draft: Draft,
  rules = activeTables
): Merge {
  if (state.admiral?.memberId !== draft.account) throw Error('账号已切换');
  const conflicts: string[] = [];
  const edits = draft.edits.filter((e) => {
    const slot = slots.find((s) => s.key === e.key);
    return !slot || slot.equipped !== e.to || slot.ship !== e.ship;
  });
  for (const e of edits) {
    const slot = slots.find((s) => s.key === e.key);
    const id = state.slotItemIndex.get(e.to);
    if (!slot && e.key.startsWith('b') && !slots.some((p) => p.key.startsWith(e.key.split('/')[0] + '/')))
      continue;
    if (!slot || slot.ship !== e.ship) conflicts.push(e.key + ' 编成变更');
    else if (slot.equipped !== e.from && slot.equipped !== 0) conflicts.push(slot.label + ' 原装备已变更');
    else if (e.to && (!id || eligibility(slot, id, state.slotItemEquipTypes.get(id) ?? 0, rules))) {
      conflicts.push(slot.label + ' 装备已失效或待确认');
    }
  }
  const seen = new Set<number>();
  for (const p of slots) {
    const uid = effective(p, edits);
    if (uid && seen.has(uid)) conflicts.push(p.label + ' 重复占用');
    if (uid) seen.add(uid);
  }
  // A completed action is no longer an override. Wave targets are independent
  // of the game's current sortie/standby order and remain in the draft.
  let assignments = draft.assignments;
  for (const base of state.lbases) {
    const key = baseKey(base.areaId, base.baseId);
    const saved = assignments[key];
    if (!saved) continue;
    const synced = reconcileAssignment(saved, base.actionKind);
    if (synced === saved) continue;
    if (assignments === draft.assignments) assignments = { ...assignments };
    assignments[key] = synced;
  }
  const changed = assignments !== draft.assignments || edits.length !== draft.edits.length;
  return { draft: changed ? { ...draft, edits, assignments } : draft, conflicts };
}
