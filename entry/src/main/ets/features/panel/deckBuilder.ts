import type { GameState, ShipState } from '../state/type';
import { isFullStrikingForce, STRIKING_FORCE_DECK_ID } from '../state/strikingForce';
import { isAircraftEquipType } from './panelConfig';

const NORO6_URL = 'https://noro6.github.io/kc-web/';
const JERVIS_URL = 'https://jervis.vercel.app/';
const JERVIS_FLEET_TYPES = ['Single', 'CarrierTaskForce', 'SurfaceTaskForce', 'TransportEscort'];
// 与 FleetHub 的 DeckBuilder 导入器一致，将熟练度档位换算为内部经验值。
const JERVIS_EXP = [0, 10, 25, 40, 55, 70, 85, 120];
export type DeckExportTarget = 'noro6' | 'Jervis';

// noro6 支持长查询串改用 #import:，Jervis 只读取查询参数。
const NORO6_QUERY_LIMIT = 2000;

export interface DeckChoice {
  id: number;
  name: string;
  ships: string[];
}

export interface DeckExportChoices {
  fleets: DeckChoice[];
  defaults: number[];
  areas: number[];
}

export interface DeckExport {
  json: string;
  url: string;
}

export function deckExportChoices(state: Readonly<GameState>): DeckExportChoices {
  const fleets = state.decks.filter(deck => deck.deckId >= 1 && deck.deckId <= 4)
    .map(deck => ({
      id: deck.deckId,
      name: deck.name || '第 ' + deck.deckId + ' 舰队',
      ships: deck.shipUids.filter(uid => uid > 0).map(uid => state.ships.get(uid)?.name || '待同步'),
    }))
    .filter(fleet => fleet.ships.length > 0)
    .sort((a, b) => a.id - b.id);
  const ids = fleets.map(fleet => fleet.id);
  let defaults = ids.slice(0, 1);
  if (state.combinedFleetType > 0 && ids.includes(1) && ids.includes(2)) {
    defaults = [1, 2];
  } else if (isFullStrikingForce(state.decks) && ids.includes(STRIKING_FORCE_DECK_ID)) {
    defaults = [STRIKING_FORCE_DECK_ID];
  }

  const areas = new Set<number>();
  for (const base of state.lbases) {
    if (base.areaId > 0 && base.baseId >= 1 && base.baseId <= 3 && base.squadrons.some(s => s.slotId > 0)) {
      areas.add(base.areaId);
    }
  }
  return { fleets, defaults, areas: Array.from(areas).sort((a, b) => a - b) };
}

interface DeckItem {
  id: number;
  rf: number;
  mas?: number;
  ac?: number;
}

function itemData(state: Readonly<GameState>, uid: number, count?: number, landBase = false): DeckItem {
  const id = state.slotItemIndex.get(uid);
  if (!id || id <= 0) throw new Error('装备数据未同步，请返回母港后重试。');
  const item: DeckItem = { 'id': id, 'rf': state.slotItemLevels.get(uid) ?? 0 };
  const alv = state.slotItemAlvs.get(uid) ?? 0;
  if (landBase || alv > 0 || isAircraftEquipType(state.slotItemEquipTypes.get(id) ?? 0)) {
    item['mas'] = alv;
    if (count !== undefined && count >= 0) item['ac'] = count;
  }
  return item;
}

function shipData(state: Readonly<GameState>, ship: ShipState, used?: ReadonlySet<number>) {
  const items: Record<string, DeckItem> = {};
  for (let i = 0; i < Math.min(ship.slotCount, ship.slots.length, 5); i++) {
    const uid = ship.slots[i];
    if (uid > 0 && !used?.has(uid)) items['i' + (i + 1)] = itemData(state, uid, ship.onslot[i]);
  }
  if (ship.exSlot > 0 && !used?.has(ship.exSlot)) items['ix'] = itemData(state, ship.exSlot);
  return {
    'id': ship.masterId, 'lv': ship.level, 'luck': ship.luckCur > 0 ? ship.luckCur : -1,
    'hp': ship.hpMax, 'asw': ship.aswCur, 'exa': ship.exSlot !== 0, 'items': items,
  };
}

/** FleetHub 的 org 格式将装备和搭载数平铺在舰船或基地上。 */
function jervisItems(items: Record<string, DeckItem>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(items)) {
    const slot = key.slice(1);
    const item = items[key];
    result['g' + slot] = {
      'gear_id': item.id, 'stars': item.rf || undefined,
      'exp': item.mas === undefined ? undefined : JERVIS_EXP[item.mas],
    };
    if (item.ac !== undefined && slot !== 'x') result['ss' + slot] = item.ac;
  }
  return result;
}

/** 两种链接共用舰位和装备解析，剪贴板 JSON 始终使用 DeckBuilder v4。 */
export function buildDeckExport(
  state: Readonly<GameState>, deckIds: number[], areaId = 0, used?: ReadonlySet<number>,
  target: DeckExportTarget = 'noro6',
): DeckExport {
  if (!deckIds.length) throw new Error('请至少选择一个舰队。');
  const data: Record<string, unknown> = { 'version': 4 };
  if (state.admiral && state.admiral.level > 0) data['hqlv'] = state.admiral.level;
  const combined = deckIds.includes(1) && deckIds.includes(2) ? state.combinedFleetType : 0;
  // Jervis 的 predeck 会忽略联合舰队类型和实际搭载量。优先通过 org 传递这些字段。
  const org: Record<string, unknown> = {
    'hq_level': data['hqlv'], 'org_type': JERVIS_FLEET_TYPES[combined], 'sortie': 'f' + Math.min(...deckIds),
  };
  let useOrg = target === 'Jervis';
  for (const id of deckIds) {
    const deck = state.decks.find(d => d.deckId === id);
    if (!deck || id < 1 || id > 4 || !deck.shipUids.some(uid => uid > 0)) {
      throw new Error('舰队编成已变化，请重新选择。');
    }
    const fleet: Record<string, unknown> = {};
    const orgFleet: Record<string, unknown> = {};
    if (id === 1 && combined > 0) fleet['t'] = combined;
    deck.shipUids.slice(0, 7).forEach((uid, i) => {
      if (uid <= 0) return;
      const ship = state.ships.get(uid);
      if (!ship || ship.masterId <= 0) throw new Error('舰娘数据未同步，请返回母港后重试。');
      const key = 's' + (i + 1);
      const entry = shipData(state, ship, used);
      fleet[key] = entry;
      // 缺少改修增量的快照改用 predeck，保留当前运、耐久和对潜的绝对值。
      if (!ship.mod) useOrg = false;
      if (useOrg && ship.mod) {
        orgFleet[key] = {
          'ship_id': entry.id, 'level': entry.lv, 'luck_mod': ship.mod.luck || undefined,
          'max_hp_mod': ship.mod.hp || undefined, 'asw_mod': ship.mod.asw || undefined,
          ...jervisItems(entry.items),
        };
        if (i === 6) orgFleet['len'] = 7;
      }
    });
    data['f' + id] = fleet;
    if (useOrg) org['f' + id] = orgFleet;
  }

  if (areaId > 0) {
    let hasBase = false;
    for (const base of state.lbases) {
      if (base.areaId !== areaId || base.baseId < 1 || base.baseId > 3) continue;
      const items: Record<string, DeckItem> = {};
      for (const squad of base.squadrons) {
        if (squad.slotId <= 0 || squad.squadronId < 1 || squad.squadronId > 4) continue;
        items['i' + squad.squadronId] = itemData(state, squad.slotId, squad.count, true);
      }
      if (!Object.keys(items).length) continue;
      const mode = base.actionKind === 1 || base.actionKind === 2 ? base.actionKind : 0;
      data['a' + base.baseId] = { 'mode': mode, 'items': items };
      if (useOrg) {
        org['a' + base.baseId] = {
          'mode': mode === 2 ? 'AirDefense' : mode === 1 ? 'Sortie' : undefined,
          ...jervisItems(items),
        };
      }
      hasBase = true;
    }
    if (!hasBase) throw new Error('该海域暂无陆航配置，请重新选择。');
  }

  const json = JSON.stringify(data);
  if (useOrg) {
    return { json, url: JERVIS_URL + '?org=' + encodeURIComponent(JSON.stringify(org)) };
  }
  const base = target === 'Jervis' ? JERVIS_URL : NORO6_URL;
  const query = base + '?predeck=' + encodeURIComponent(json);
  const url = target === 'noro6' && query.length > NORO6_QUERY_LIMIT
    ? NORO6_URL + '#import:' + encodeURIComponent(JSON.stringify({ 'predeck': data }))
    : query;
  return { json, url };
}
