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
  if (!main.length || !escort || (ctx.combinedType > 0 && !escort.length)) return result;

  const returned = new Map(port.ships.map(ship => [ship.uid, ship]));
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
  delta: number | null;
}

export interface ResourceEntry {
  sortie: SortieResourceRow;
  changes: InventoryChange[];
  summary: string;
}

export function resourceEntry(row: SortieResourceRow): ResourceEntry {
  const before = readInventory(row.stockBeforeJson);
  const after = readInventory(row.stockAfterJson);
  const changes = RESOURCE_NAMES.map((name, i): InventoryChange => ({
    name, before: String(before[i] ?? '—'), after: String(after[i] ?? '—'),
    delta: before.length && after.length ? after[i] - before[i] : null,
  }));
  const summary = changes.filter(item => item.delta !== null && item.delta !== 0)
    .map(item => item.name + ' ' + signed(item.delta)).join('   ');
  return { sortie: row, changes, summary: summary || (before.length && after.length ? '无变化' : '快照不完整') };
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
