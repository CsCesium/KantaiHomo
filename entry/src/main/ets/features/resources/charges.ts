import type { SortieCharge } from '../../infra/storage/types';
import type { GameState } from '../state/type';
import type { FormParams } from '../utils/common';

interface SupplyShip {
  api_id: number;
  api_fuel: number;
  api_bull: number;
  api_onslot?: number[];
}

export interface ChargeResponse {
  api_ship?: SupplyShip[];
  api_material?: (number | { api_id: number; api_value: number })[];
  api_after_fuel?: number;
  api_after_bauxite?: number;
  api_plane_info?: { api_state?: number; api_count?: number; api_max_count?: number }[];
}

export interface ChargePlan {
  charges: SortieCharge[];
  stock: { fuel?: number; steel?: number; bauxite?: number; instantRepair?: number };
  healedUid?: number;
}

function charge(target: string, kind: SortieCharge['kind']): SortieCharge {
  return { target, kind, fuel: 0, ammo: 0, steel: 0, bauxite: 0, buckets: 0 };
}

function reported(data: ChargeResponse, id: number): number | undefined {
  const raw = data.api_material;
  if (!Array.isArray(raw)) return undefined;
  const item = raw.find(value => typeof value !== 'number' && value.api_id === id);
  const value = item && typeof item !== 'number' ? item.api_value : raw[id - 1];
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function spent(before?: number, after?: number): number {
  return before !== undefined && after !== undefined && after >= 0 ? Math.max(0, before - after) : 0;
}

// A single charge request can include ships from different sorties. Split the
// actual debit by the replenished units, rounding only cumulative totals.
function fleetCharges(data: ChargeResponse, state: Readonly<GameState>): SortieCharge[] {
  const ships = data.api_ship ?? [];
  if (!Array.isArray(ships) || !ships.length) return [];
  const result: SortieCharge[] = [];
  const stock = state.materials;
  function allocate(key: 'fuel' | 'ammo' | 'bauxite', id: number, weights: number[]): void {
    const sum = weights.reduce((a, b) => a + b, 0);
    const after = reported(data, id);
    const cost = stock && after !== undefined ? spent(stock[key], after) : key === 'bauxite' ? 0 : sum;
    if (!cost) return;
    if (!sum && ships.length === 1) weights[0] = 1;
    const units = sum || weights[0];
    if (!units) return;
    let cumulative = 0;
    let counted = 0;
    weights.forEach((weight, i) => {
      if (!weight) return;
      cumulative += weight;
      const total = Math.round(cost * cumulative / units);
      const prefix = key === 'bauxite' ? 'plane' : key;
      const row = charge(prefix + ':' + ships[i].api_id, 'fleet');
      row[key] = total - counted;
      counted = total;
      result.push(row);
    });
  }
  allocate('fuel', 1, ships.map(s => spent(s.api_fuel, state.ships.get(s.api_id)?.fuel)));
  allocate('ammo', 2, ships.map(s => spent(s.api_bull, state.ships.get(s.api_id)?.ammo)));
  allocate('bauxite', 4, ships.map(s => {
    const current = state.ships.get(s.api_id)?.onslot;
    return (s.api_onslot ?? []).reduce((sum, n, i) => sum + spent(n, current?.[i]), 0);
  }));
  return result;
}

/** Read successful operations before state extraction overwrites ship loads and stock. */
export function planCharges(url: string, params: FormParams, data: ChargeResponse,
  state: Readonly<GameState>): ChargePlan {
  const plan: ChargePlan = { charges: [], stock: {} };
  const stock = state.materials;
  if (url.includes('/api_req_hokyu/charge')) {
    plan.charges = fleetCharges(data, state);
  } else if (url.includes('/api_req_practice/battle') || url.includes('/api_req_mission/start')) {
    // Fuel and ammunition spent after entering practice or an expedition cannot
    // be distinguished from earlier loads on these ships.
    const deckId = params.getInt('api_deck_id', 0);
    const fleet = state.decks.find(deck => deck.deckId === deckId);
    for (const uid of fleet?.shipUids ?? []) {
      if (uid > 0) {
        for (const key of ['fuel:', 'ammo:', 'plane:']) plan.charges.push(charge(key + uid, 'fleet'));
      }
    }
  } else if (url.includes('/api_req_nyukyo/')) {
    const dock = params.getInt('api_ndock_id', 0);
    const speedup = url.includes('/speedchange');
    const uid = speedup ? state.Ndocks.find(d => d.dockId === dock)?.shipUid : params.getInt('api_ship_id', 0);
    const ship = uid ? state.ships.get(uid) : undefined;
    const row = charge(speedup ? 'dock:' + dock : 'repair:' + uid, 'repair');
    if (!speedup) {
      row.dock = dock;
      row.fuel = ship?.ndockFuel ?? 0;
      row.steel = ship?.ndockSteel ?? 0;
      if (stock) {
        const fuel = reported(data, 1);
        const steel = reported(data, 3);
        if (fuel !== undefined) row.fuel = spent(stock.fuel, fuel);
        else if (row.fuel) plan.stock.fuel = Math.max(0, stock.fuel - row.fuel);
        if (steel !== undefined) row.steel = spent(stock.steel, steel);
        else if (row.steel) plan.stock.steel = Math.max(0, stock.steel - row.steel);
      }
    }
    if (speedup || params.getInt('api_highspeed', 0) === 1) {
      row.buckets = 1;
      plan.healedUid = uid;
      if (stock && reported(data, 6) === undefined) plan.stock.instantRepair = Math.max(0, stock.instantRepair - 1);
    }
    plan.charges.push(row);
  } else if (url.includes('/api_req_air_corps/')) {
    const area = params.getInt('api_area_id', 0);
    const baseId = params.getInt('api_base_id', 0);
    const row = charge(`base:${area}:${baseId}`, 'base');
    const fuel = data.api_after_fuel ?? reported(data, 1);
    const bauxite = data.api_after_bauxite ?? reported(data, 4);
    if (fuel !== undefined && fuel >= 0) plan.stock.fuel = fuel;
    if (bauxite !== undefined && bauxite >= 0) plan.stock.bauxite = bauxite;
    if (url.includes('/supply')) {
      row.fuel = spent(stock?.fuel, fuel);
      row.bauxite = spent(stock?.bauxite, bauxite);
      row.keep = data.api_plane_info?.some(s => s.api_state !== 0 &&
        (s.api_count ?? 0) < (s.api_max_count ?? 0));
    }
    // Changing equipment breaks the link to the previous sortie.
    if (area > 0 && baseId > 0) plan.charges.push(row);
  }
  return plan;
}
