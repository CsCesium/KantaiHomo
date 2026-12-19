import type relationalStore from '@ohos.data.relationalStore';
import type { Migration } from '.';

const m015: Migration = {
  version: 15,
  name: 'sortie_resources',
  async up(db: relationalStore.RdbStore): Promise<void> {
    // Null on legacy sorties. Never infer inventory from the nearest unrelated supply.
    await db.executeSql('ALTER TABLE sortie_records ADD COLUMN stockBeforeJson TEXT');
    await db.executeSql('ALTER TABLE sortie_records ADD COLUMN stockAfterJson TEXT');
    await db.executeSql('ALTER TABLE sortie_records ADD COLUMN fleetMeasured INTEGER NOT NULL DEFAULT 0');
  },
};

export default m015;
