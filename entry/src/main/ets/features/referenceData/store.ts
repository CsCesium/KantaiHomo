import { ImprovementFile, natural } from '../../domain/models/remodel';
import { download, encode, pruneObjects, readBytes, replaceBytes, utf8 } from '../../infra/referenceData';
import { authenticate, BETA_ROOT, checkCandidate, Manifest, MANIFEST_URL, MAX_MANIFEST, verifyTable } from './manifest';

const CHECK_INTERVAL = 6 * 60 * 60 * 1000;
const RETRY_DELAY = 5 * 60 * 1000;

interface Index {
  envelope: string;
  checkedAt: number;
  // Keep the skipped signed revision in place. Zero selects the bundled table.
  rollbackTo?: number;
}

export interface Snapshot {
  data: ImprovementFile;
  manifest: Manifest;
  previous: boolean;
}

export interface StoreStatus {
  checkedAt: number;
  pendingRevision: number;
  skippedRevision: number;
  canResume: boolean;
  previousRevision: number;
}

function indexBytes(manifest: Manifest, checkedAt: number, rollbackTo?: number): Uint8Array {
  const index: Index = { envelope: manifest.envelope, checkedAt, rollbackTo };
  return encode(JSON.stringify(index));
}

export class RemodelStore {
  private dir: string;
  private version: number;
  private local: Promise<void>;
  private pending: Promise<void> | null = null;
  private floor: Manifest | null = null;
  private current: Snapshot | null = null;
  private nextCheck: number = 0;
  private checkedAt: number = 0;
  private skipped: Manifest | null = null;
  private switching: boolean = false;
  private forceCheck: boolean = false;

  constructor(filesDir: string, versionCode: number) {
    this.dir = filesDir + '/reference-data/beta/v1/';
    this.version = versionCode;
    this.local = this.restore();
  }

  // Page loads wait for disk only. Already open pages keep their original snapshot.
  async snapshot(): Promise<Snapshot | null> {
    await this.local;
    return this.current;
  }

  async status(): Promise<StoreStatus> {
    await this.local;
    const latest = this.floor?.revision ?? 0;
    const skipped = this.skipped?.revision ?? 0;
    const active = this.current?.manifest.revision ?? 0;
    const previous = !this.skipped && this.current ? await this.previous(this.current.manifest) : null;
    return {
      checkedAt: this.checkedAt,
      pendingRevision: latest > Math.max(skipped, active) ? latest : 0,
      skippedRevision: skipped,
      canResume: this.skipped !== null && skipped === latest && this.skipped.expiresAt > Date.now(),
      previousRevision: previous?.manifest.revision ?? 0,
    };
  }

  refresh(force: boolean = false): Promise<void> {
    if (this.switching) return Promise.reject(new Error('Switch in progress'));
    if (force) this.forceCheck = true;
    if (!this.pending) {
      this.pending = this.update().catch((error: Error) => {
        this.nextCheck = Date.now() + RETRY_DELAY;
        throw error;
      }).finally(() => {
        this.pending = null;
        this.forceCheck = false;
      });
    }
    return this.pending;
  }

  // Revalidate the exact choice shown by the confirmation dialog before committing it.
  async rollback(from: number, to: number): Promise<void> {
    if (this.switching || this.pending) throw new Error('Update in progress');
    this.switching = true;
    try {
      await this.local;
      const active = this.current?.manifest;
      if (!active || this.skipped || active.revision !== from) throw new Error('Source changed');
      const next = to === 0 ? null : await this.previous(active);
      if ((next?.manifest.revision ?? 0) !== to) throw new Error('Previous snapshot unavailable');
      await replaceBytes(this.dir + 'active.json', indexBytes(active, this.checkedAt, to));
      this.skipped = active;
      this.current = next;
    } finally {
      this.switching = false;
    }
  }

  async resume(revision: number): Promise<void> {
    if (this.switching || this.pending) throw new Error('Update in progress');
    this.switching = true;
    try {
      await this.local;
      const skipped = this.skipped;
      if (!skipped || skipped.revision !== revision) throw new Error('Source changed');
      checkCandidate(skipped, this.floor, Date.now());
      await this.activate(skipped, false);
    } finally {
      this.switching = false;
    }
  }

  private async previous(active: Manifest, restoredRevision?: number): Promise<Snapshot | null> {
    try {
      const bytes = await readBytes(this.dir + 'previous.json', 2 * MAX_MANIFEST);
      if (!bytes) return null;
      const index = JSON.parse(utf8(bytes)) as Index;
      const manifest = await authenticate(index.envelope, this.version);
      if (manifest.revision >= active.revision || manifest.object.sha256 === active.object.sha256) return null;
      // Expiry blocks a new selection, but not an already selected offline snapshot.
      if (restoredRevision !== undefined ? manifest.revision !== restoredRevision : manifest.expiresAt <= Date.now()) {
        return null;
      }
      const data = await this.cached(manifest);
      if (data) return { manifest, data, previous: true };
    } catch (_) {}
    return null;
  }

  private async cached(manifest: Manifest): Promise<ImprovementFile | null> {
    try {
      const bytes = await readBytes(this.dir + 'objects/' + manifest.object.sha256, manifest.object.bytes);
      if (bytes) return await verifyTable(manifest, bytes);
    } catch (_) {
      // Missing, truncated or stale objects can be fetched again at the same revision.
    }
    return null;
  }

  private async restore(): Promise<void> {
    // Keep the highest authenticated revision even if its object cannot be used.
    try {
      const trusted = await readBytes(this.dir + 'trusted.json', MAX_MANIFEST);
      if (trusted) this.floor = await authenticate(utf8(trusted), this.version);
    } catch (_) {
      // The two activated snapshots are independently signed.
    }
    for (const name of ['active.json', 'previous.json']) {
      try {
        const bytes = await readBytes(this.dir + name, 2 * MAX_MANIFEST);
        if (!bytes) continue;
        const index = JSON.parse(utf8(bytes)) as Index;
        const manifest = await authenticate(index.envelope, this.version);
        if (this.floor && manifest.revision === this.floor.revision && manifest.digest !== this.floor.digest) continue;
        if (!this.floor || manifest.revision > this.floor.revision) this.floor = manifest;
        if (name === 'active.json') {
          this.checkedAt = natural(index.checkedAt) && index.checkedAt <= Date.now() ? index.checkedAt : 0;
          if (index.rollbackTo !== undefined && natural(index.rollbackTo) && index.rollbackTo < manifest.revision) {
            this.skipped = manifest;
            this.current = index.rollbackTo === 0 ? null : await this.previous(manifest, index.rollbackTo);
            if (manifest.revision === this.floor.revision) {
              this.nextCheck = Math.min(this.checkedAt + CHECK_INTERVAL, manifest.expiresAt);
            }
            return;
          }
        }
        const data = await this.cached(manifest);
        if (!data) continue;
        const previous = name === 'previous.json' || manifest.revision < this.floor.revision;
        this.current = { data, manifest, previous };
        if (!previous) this.nextCheck = Math.min(this.checkedAt + CHECK_INTERVAL, manifest.expiresAt);
        return;
      } catch (_) {
        // Try the previous index, then the bundled table.
      }
    }
  }

  private async update(): Promise<void> {
    await this.local;
    if (!this.forceCheck && Date.now() < this.nextCheck) return;
    const raw = await download(MANIFEST_URL, MAX_MANIFEST);
    const candidate = await authenticate(utf8(raw), this.version);
    checkCandidate(candidate, this.floor, Date.now());
    if (!this.floor || candidate.revision > this.floor.revision) {
      await replaceBytes(this.dir + 'trusted.json', raw);
      this.floor = candidate;
    }
    if (candidate.revision === this.skipped?.revision) {
      const now = Date.now();
      await replaceBytes(this.dir + 'active.json', indexBytes(candidate, now, this.current?.manifest.revision ?? 0));
      this.checkedAt = now;
      this.nextCheck = Math.min(now + CHECK_INTERVAL, candidate.expiresAt);
      return;
    }
    await this.activate(candidate, true);
  }

  private async activate(candidate: Manifest, checked: boolean): Promise<void> {
    const hash = candidate.object.sha256;
    let data = await this.cached(candidate);
    if (!data) {
      const bytes = await download(BETA_ROOT + 'objects/sha256/' + hash, candidate.object.bytes);
      await verifyTable(candidate, bytes);
      await replaceBytes(this.dir + 'objects/' + hash, bytes);
      data = await this.cached(candidate);
      if (!data) throw new Error('Remodel object readback failed');
    }

    const old = this.current;
    const changed = old !== null && old.manifest.object.sha256 !== hash;
    if (old && changed) {
      await replaceBytes(this.dir + 'previous.json', indexBytes(old.manifest, 0));
    }
    const now = Date.now();
    checkCandidate(candidate, this.floor, now);
    const checkedAt = checked ? now : this.checkedAt;
    await replaceBytes(this.dir + 'active.json', indexBytes(candidate, checkedAt));
    const wasSkipped = this.skipped !== null;
    this.skipped = null;
    this.checkedAt = checkedAt;
    this.current = { data, manifest: candidate, previous: false };
    this.nextCheck = Math.min(checkedAt + CHECK_INTERVAL, candidate.expiresAt);
    if (changed || (wasSkipped && !old)) {
      try { await pruneObjects(this.dir + 'objects', hash, old?.manifest.object.sha256 ?? ''); } catch (_) {}
    }
  }
}
