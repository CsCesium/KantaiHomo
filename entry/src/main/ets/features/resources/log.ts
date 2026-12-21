import type { Materials } from '../../domain/models/struct/material';
import type { PortSnapshot } from '../../domain/models/struct/port';
import type { SortieContext } from '../../domain/models/struct/sortie';
import type { MaterialsRow, SortieReturn, SortieResourceRow } from '../../infra/storage/types';

// API material IDs 1–8, also the storage order for sortie snapshots.
export const RESOURCE_NAMES = ['燃料', '弹药', '钢材', '铝土', '高速建造材', '高速修复材', '开发资材', '改修资材'];
type Inventory = Omit<Materials, 'updatedAt'>;

export function inventory(stock: Inventory | null): number[] {
  if (!stock) return [];
  const values = [stock.fuel, stock.ammo, stock.steel, stock.bauxite, stock.instantBuild,
    stock.instantRepair, stock.devMaterial, stock.screw];
  return values.every(n => Number.isInteger(n) && n >= 0) ? values : [];
}

export function readInventory(json: string): number[] {
  try {
    const values = JSON.parse(json) as number[];
    if (Array.isArray(values) && values.length === RESOURCE_NAMES.length &&
      values.every(n => Number.isInteger(n) && n >= 0)) return values;
  } catch (_) {
    // Missing or unreadable samples must not be displayed as a zero balance.
  }
  return [];
}

export function sortieReturn(ctx: SortieContext, port: PortSnapshot): SortieReturn | null {
  if (!ctx.resourceMemberId || ctx.resourceMemberId !== port.admiral.memberId ||
      port.updatedAt < ctx.startTime) return null;
  const result: SortieReturn = {
    id: ctx.sortieId, endedAt: port.updatedAt, stockAfterJson: JSON.stringify(inventory(port.materials)),
    fuelUsed: null, ammoUsed: null,
  };
  const main = ctx.fleetSnapshot.ships;
  const escort = ctx.combinedType > 0 ? ctx.fleetSnapshotEscort?.ships : [];
  const returned = new Map(port.ships.map(ship => [ship.uid, ship]));
  const targets = (ctx.resourceBaseIds ?? []).map(id => `base:${ctx.mapAreaId}:${id}`);
  const retire: string[] = [];
  for (const ship of main.concat(escort ?? [])) {
    const after = returned.get(ship.uid);
    if (!after || ship.uid <= 0) continue;
    if (after.fuel < ship.fuel) targets.push('fuel:' + ship.uid);
    else if (after.fuel >= ship.fuelMax && ship.fuelMax > 0) retire.push('fuel:' + ship.uid);
    if (after.ammo < ship.ammo) targets.push('ammo:' + ship.uid);
    else if (after.ammo >= ship.ammoMax && ship.ammoMax > 0) retire.push('ammo:' + ship.uid);
    if (ship.onslot?.some((count, i) => count > after.onslot?.[i])) targets.push('plane:' + ship.uid);
    if (after.hpNow < after.hpMax && (after.hpNow < ship.hpNow || !ship.hpNow)) targets.push('repair:' + ship.uid);
    else if (after.hpNow === after.hpMax) retire.push('repair:' + ship.uid);
  }
  result.targets = targets;
  result.retire = retire;
  if (!main.length || !escort || (ctx.combinedType > 0 && !escort.length)) return result;

  const seen = new Set<number>();
  let fuel = 0;
  let ammo = 0;
  for (const ship of main.concat(escort)) {
    const after = returned.get(ship.uid);
    if (!after || ship.uid <= 0 || seen.has(ship.uid) ||
        ![ship.fuel, ship.ammo, after.fuel, after.ammo].every(n => Number.isInteger(n) && n >= 0)) return result;
    seen.add(ship.uid);
    fuel += ship.fuel - after.fuel;
    ammo += ship.ammo - after.ammo;
  }
  result.fuelUsed = fuel;
  result.ammoUsed = ammo;
  return result;
}

export interface ResourcePoint {
  time: number;
  balance: number;
  change: number | null;
}

export function resourceSeries(rows: MaterialsRow[], resource: number): ResourcePoint[] {
  const points: ResourcePoint[] = [];
  for (const row of rows) {
    const balance = inventory(row)[resource];
    if (balance === undefined) continue;
    const last = points[points.length - 1];
    points.push({ time: row.updatedAt, balance, change: last ? balance - last.balance : null });
  }
  return points;
}

export function signed(value: number | null): string {
  return value === null ? '—' : value > 0 ? '+' + value : String(value);
}

export interface InventoryChange {
  name: string;
  before: string;
  after: string;
  cost: number;
  delta: number | null;
}

export interface ResourceEntry {
  sortie: SortieResourceRow;
  changes: InventoryChange[];
  summary: string;
  charges: string[];
}

export function resourceEntry(row: SortieResourceRow): ResourceEntry {
  const before = readInventory(row.stockBeforeJson);
  const after = readInventory(row.stockAfterJson);
  const costs = RESOURCE_NAMES.map(() => 0);
  const charges: string[] = [];
  for (const expense of row.expenses ?? []) {
    const amounts = [expense.fuel, expense.ammo, expense.steel, expense.bauxite, 0, expense.buckets, 0, 0];
    const label = expense.kind === 'repair' ? '入渠修理' : expense.kind === 'base' ? '陆航补给' : '舰队补给';
    const parts: string[] = [];
    amounts.forEach((value, i) => {
      costs[i] += value;
      if (value) parts.push(RESOURCE_NAMES[i] + ' ' + value);
    });
    if (parts.length) charges.push(label + '　' + parts.join('   '));
  }
  // The ship load difference is informational. Only the actual bill reduces stock.
  const changes = RESOURCE_NAMES.map((name, i): InventoryChange => ({
    name, before: String(before[i] ?? '—'), after: String(after[i] ?? '—'),
    cost: costs[i],
    delta: before.length && after.length ? after[i] - before[i] - costs[i] : null,
  }));
  const summary = changes.filter(item => item.delta !== null && item.delta !== 0)
    .map(item => item.name + ' ' + signed(item.delta)).join('   ');
  return { sortie: row, changes, charges, summary: summary || (before.length && after.length ? '无变化' : '快照不完整') };
}

export interface ResourceTrend {
  name: string;
  points: ResourcePoint[];
  latest: number;
  change: number | null;
}

export function resourceTrends(rows: MaterialsRow[]): ResourceTrend[] {
  if (!rows.length) return [];
  return RESOURCE_NAMES.map((name, i): ResourceTrend => {
    const points = resourceSeries(rows, i);
    const latest = points[points.length - 1]?.balance ?? 0;
    return { name, points, latest, change: points.length > 1 ? latest - points[0].balance : null };
  });
}

export function changeColor(value: number | null): string {
  if (!value) return '#A0B1C4';
  return value > 0 ? '#59D9A6' : '#FF907E';
}
