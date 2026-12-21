import type relationalStore from '@ohos.data.relationalStore';
import type { Migration } from '.';

const m016: Migration = {
  version: 16,
  name: 'sortie_expenses',
  async up(db: relationalStore.RdbStore): Promise<void> {
    // One outstanding link per ship/resource, repair dock or air base. A newer sortie
    // can replace its own links without discarding other fleets' pending expenses.
    await db.executeSql(`CREATE TABLE sortie_targets (
      target TEXT PRIMARY KEY, sortieId TEXT NOT NULL REFERENCES sortie_records(id) ON DELETE CASCADE
    )`);
    await db.executeSql(`CREATE TABLE sortie_expenses (
      sortieId TEXT NOT NULL REFERENCES sortie_records(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, fuel INTEGER NOT NULL, ammo INTEGER NOT NULL,
      steel INTEGER NOT NULL, bauxite INTEGER NOT NULL, buckets INTEGER NOT NULL
    )`);
    await db.executeSql('CREATE INDEX idx_sortie_expenses ON sortie_expenses(sortieId)');
  },
};

export default m016;
