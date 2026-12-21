import { str, int, withTransaction, query, readOne, readRows } from "../db";
import { SortieCharge, SortieExpense, SortieRecordRow, SortieResourceRow, SortieReturn } from "../types";
import { relationalStore } from "@kit.ArkData";

const mapRow = (rs: relationalStore.ResultSet): SortieRecordRow => ({
  id: str(rs, 'id') ?? '',
  stockBeforeJson: str(rs, 'stockBeforeJson'),

  mapAreaId: int(rs, 'mapAreaId') ?? 0,
  mapInfoNo: int(rs, 'mapInfoNo') ?? 0,
  deckId: int(rs, 'deckId') ?? 0,
  combinedType: int(rs, 'combinedType') ?? 0,

  fleetSnapshotJson: str(rs, 'fleetSnapshotJson') ?? '{}',
  fleetSnapshotEscortJson: str(rs, 'fleetSnapshotEscortJson'),

  routeJson: str(rs, 'routeJson') ?? '[]',

  result: str(rs, 'result') ?? 'ongoing',
  bossReached: int(rs, 'bossReached') ?? 0,
  bossKilled: int(rs, 'bossKilled') ?? 0,

  fuelUsed: int(rs, 'fuelUsed') ?? 0,
  ammoUsed: int(rs, 'ammoUsed') ?? 0,

  startedAt: int(rs, 'startedAt') ?? 0,
  endedAt: int(rs, 'endedAt'),
  createdAt: int(rs, 'createdAt') ?? 0,
});

export async function insert(row: SortieRecordRow): Promise<void> {
  await withTransaction(async (db) => {
    await db.executeSql(
      `INSERT INTO sortie_records (
        id,
        mapAreaId, mapInfoNo, deckId, combinedType,
        fleetSnapshotJson, fleetSnapshotEscortJson,
        routeJson,
        result, bossReached, bossKilled,
        fuelUsed, ammoUsed,
        startedAt, endedAt, createdAt, stockBeforeJson
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.mapAreaId, row.mapInfoNo, row.deckId, row.combinedType,
        row.fleetSnapshotJson, row.fleetSnapshotEscortJson,
        row.routeJson,
        row.result, row.bossReached, row.bossKilled,
        row.fuelUsed, row.ammoUsed,
        row.startedAt, row.endedAt, row.createdAt || Date.now(), row.stockBeforeJson ?? null,
      ]
    );
  });
}

export async function recordReturn(row: SortieReturn): Promise<void> {
  await withTransaction(async (db) => {
    // Replaying the same port packet must never reopen a paid expense.
    const pending = await db.querySql(`SELECT id FROM sortie_records WHERE id = ? AND stockBeforeJson IS NOT NULL
      AND stockAfterJson IS NULL AND startedAt <= ?`, [row.id, row.endedAt]);
    if (!readOne(pending, rs => str(rs, 'id'))) return;
    await db.executeSql(
      `UPDATE sortie_records SET endedAt = ?, stockAfterJson = ?, fuelUsed = ?, ammoUsed = ?, fleetMeasured = ?
       WHERE id = ?`,
      [row.endedAt, row.stockAfterJson, row.fuelUsed ?? 0, row.ammoUsed ?? 0,
        row.fuelUsed !== null && row.ammoUsed !== null ? 1 : 0, row.id]
    );
    if (row.retire?.length) {
      await db.executeSql(`DELETE FROM sortie_targets WHERE target IN (${row.retire.map(() => '?').join(',')})`, row.retire);
    }
    if (row.targets?.length) {
      const args: string[] = [];
      for (const target of row.targets) args.push(target, row.id);
      await db.executeSql(`INSERT OR REPLACE INTO sortie_targets(target, sortieId) VALUES
        ${row.targets.map(() => '(?,?)').join(',')}`, args);
    }
  });
}

export async function recordCharges(charges: SortieCharge[]): Promise<void> {
  if (!charges.length) return;
  await withTransaction(async db => {
    const closed = new Set<string>();
    for (const charge of charges) {
      if (closed.has(charge.target)) continue;
      if (charge.fuel || charge.ammo || charge.steel || charge.bauxite || charge.buckets) {
        await db.executeSql(`INSERT INTO sortie_expenses(sortieId, kind, fuel, ammo, steel, bauxite, buckets)
          SELECT sortieId, ?, ?, ?, ?, ?, ? FROM sortie_targets WHERE target = ?`,
          [charge.kind, charge.fuel, charge.ammo, charge.steel, charge.bauxite, charge.buckets, charge.target]);
      }
      if (charge.dock) {
        const dock = 'dock:' + charge.dock;
        await db.executeSql('DELETE FROM sortie_targets WHERE target = ?', [dock]);
        if (!charge.buckets) {
          await db.executeSql(`INSERT INTO sortie_targets(target, sortieId)
            SELECT ?, sortieId FROM sortie_targets WHERE target = ?`, [dock, charge.target]);
        }
      }
      if (!charge.keep) closed.add(charge.target);
    }
    if (closed.size) {
      const targets = Array.from(closed);
      await db.executeSql(`DELETE FROM sortie_targets WHERE target IN (${targets.map(() => '?').join(',')})`, targets);
    }
  });
}

/** Fetch only the small resource fields, omitting fleet and equipment snapshots. */
export async function listResourceLog(since: number, map: string, limit: number, offset: number): Promise<SortieResourceRow[]> {
  const rs = await query(
    `SELECT id, mapAreaId, mapInfoNo, deckId, combinedType, startedAt, endedAt,
       stockBeforeJson, stockAfterJson, fleetMeasured, fuelUsed, ammoUsed FROM sortie_records
     WHERE startedAt >= ? AND stockAfterJson IS NOT NULL
       AND (? = '' OR mapAreaId || '-' || mapInfoNo = ?)
     ORDER BY startedAt DESC, id DESC LIMIT ? OFFSET ?`, [since, map, map, limit, offset]
  );
  const rows = readRows(rs, (row): SortieResourceRow => ({
    id: str(row, 'id') ?? '',
    mapAreaId: int(row, 'mapAreaId') ?? 0,
    mapInfoNo: int(row, 'mapInfoNo') ?? 0,
    deckId: int(row, 'deckId') ?? 0,
    combinedType: int(row, 'combinedType') ?? 0,
    startedAt: int(row, 'startedAt') ?? 0,
    endedAt: int(row, 'endedAt') ?? 0,
    stockBeforeJson: str(row, 'stockBeforeJson') ?? '',
    stockAfterJson: str(row, 'stockAfterJson') ?? '',
    fuelUsed: int(row, 'fleetMeasured') ? int(row, 'fuelUsed') : null,
    ammoUsed: int(row, 'fleetMeasured') ? int(row, 'ammoUsed') : null,
    expenses: [],
  }));
  if (!rows.length) return rows;
  const ids = rows.map(row => row.id);
  const expenses = await query(`SELECT sortieId, kind, SUM(fuel) fuel, SUM(ammo) ammo, SUM(steel) steel,
    SUM(bauxite) bauxite, SUM(buckets) buckets FROM sortie_expenses
    WHERE sortieId IN (${ids.map(() => '?').join(',')}) GROUP BY sortieId, kind`, ids);
  const byId = new Map(rows.map(row => [row.id, row]));
  for (const expense of readRows(expenses, row => ({
    id: str(row, 'sortieId') ?? '', kind: str(row, 'kind') as SortieExpense['kind'],
    fuel: int(row, 'fuel') ?? 0, ammo: int(row, 'ammo') ?? 0, steel: int(row, 'steel') ?? 0,
    bauxite: int(row, 'bauxite') ?? 0, buckets: int(row, 'buckets') ?? 0,
  }))) byId.get(expense.id)?.expenses?.push(expense);
  return rows;
}

export async function update(row: SortieRecordRow): Promise<void> {
  await withTransaction(async (db) => {
    await db.executeSql(
      `UPDATE sortie_records SET
        routeJson = ?,
        result = ?,
        bossReached = ?,
        bossKilled = ?,
        fuelUsed = ?,
        ammoUsed = ?,
        endedAt = ?
      WHERE id = ?`,
      [
        row.routeJson,
        row.result,
        row.bossReached,
        row.bossKilled,
        row.fuelUsed,
        row.ammoUsed,
        row.endedAt,
        row.id,
      ]
    );
  });
}

export async function get(id: string): Promise<SortieRecordRow | null> {
  const rs = await query(`SELECT * FROM sortie_records WHERE id = ? LIMIT 1`, [id]);
  return readOne(rs, mapRow);
}

export async function listByMap(mapAreaId: number, mapInfoNo: number, limit = 100): Promise<SortieRecordRow[]> {
  const rs = await query(
    `SELECT * FROM sortie_records
     WHERE mapAreaId = ? AND mapInfoNo = ?
     ORDER BY startedAt DESC
     LIMIT ?`,
    [mapAreaId, mapInfoNo, limit]
  );
  return readRows(rs, mapRow);
}

export async function listRecent(limit: number): Promise<SortieRecordRow[]> {
  const rs = await query(
    `SELECT * FROM sortie_records ORDER BY startedAt DESC LIMIT ?`,
    [limit]
  );
  return readRows(rs, mapRow);
}

export async function remove(id: string): Promise<void> {
  await withTransaction(async (db) => {
    await db.executeSql('DELETE FROM sortie_targets WHERE sortieId = ?', [id]);
    await db.executeSql('DELETE FROM sortie_expenses WHERE sortieId = ?', [id]);
    await db.executeSql(`DELETE FROM sortie_records WHERE id = ?`, [id]);
  });
}
