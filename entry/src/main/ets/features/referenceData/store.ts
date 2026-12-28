import { ImprovementFile, natural } from '../../domain/models/remodel';
import { download, encode, pruneObjects, readBytes, replaceBytes, sha256, utf8 } from '../../infra/referenceData';
import type { Catalog } from '../airSimulation/model';
import { checkRouteFactors } from '../airSimulation/catalogRules';
import type { QuestTables } from '../quests/tables';
import type { EquipmentRules } from '../panel/equipmentRules';
import type { EquipmentDisplayTable } from '../panel/equipmentDisplayRules';
import type { OpeningAswTable } from '../panel/openingAswRules';
import type { AaciShipTable } from '../calc/aaci/shipRules';
import type { AaciParameterTable } from '../calc/aaci/parameterRules';
import type { SpecialAttackTable } from '../calc/rate/specialAttackRules';
import type { LoSBranchTable } from '../calc/los/branchRules';
import type { TransportTable } from '../calc/transport/transportRules';
import type { DamageScenarioTable } from '../calc/damage/scenarioRules';
import type { RouteConfigTable } from '../routePrediction/configRules';
import type { ExpeditionTable } from '../expedition/expeditionRules';
import type { RouteAtlas } from '../routePrediction/model';
import type { AvatarIndex } from '../game/avatarIndex';
import { authenticate, DATA_ROOT, referenceChannel, Channel, checkCandidate, Manifest, MAX_MANIFEST,
  GroupName, readChannel, selectGroup, verifyAvatarIndex, verifyEquipment, verifyExpeditions, verifyQuests,
  verifyAaciParameters, verifyAaciShips, verifyEquipmentDisplay, verifyOpeningAsw, verifyLoSBranches, verifyRoutes,
  verifySpecialAttacks, verifyTransportPoints, verifyDamageScenarios, verifyRouteConfig, verifyTable } from './manifest';

const CHECK_INTERVAL = 6 * 60 * 60 * 1000;
const RETRY_DELAY = 5 * 60 * 1000;

interface Index {
  envelope: string;
  checkedAt: number;
  // Keep the skipped signed revision in place. Zero selects the bundled table.
  rollbackTo?: number;
}

export interface Snapshot<T> {
  data: T;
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

async function fetchChannel(): Promise<Channel> {
  return readChannel(utf8(await download(referenceChannel().manifestUrl, MAX_MANIFEST)));
}

function sameObjects(a: Manifest, b: Manifest): boolean {
  return a.object.sha256 === b.object.sha256 && a.airFactors?.sha256 === b.airFactors?.sha256;
}

export class ReferenceStore<T> {
  readonly name: GroupName;
  private verify: (manifest: Manifest, bytes: Uint8Array) => Promise<T>;
  protected dir: string;
  private version: number;
  private local: Promise<void>;
  private pending: Promise<void> | null = null;
  private floor: Manifest | null = null;
  private current: Snapshot<T> | null = null;
  private nextCheck: number = 0;
  private checkedAt: number = 0;
  private skipped: Manifest | null = null;
  private switching: boolean = false;
  private forceCheck: boolean = false;

  constructor(filesDir: string, versionCode: number, name: GroupName,
    verify: (manifest: Manifest, bytes: Uint8Array) => Promise<T>) {
    this.dir = filesDir + referenceChannel().cachePrefix + (name === 'remodel' ? '' : name + '/');
    this.name = name;
    this.verify = verify;
    this.version = versionCode;
    this.local = this.restore();
  }

  // Page loads wait for disk only. Already open pages keep their original snapshot.
  async snapshot(): Promise<Snapshot<T> | null> {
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

  async trusted(): Promise<Manifest | null> {
    await this.local;
    return this.floor;
  }

  due(): boolean { return Date.now() >= this.nextCheck; }

  refresh(force: boolean = false, channel?: Promise<Channel>): Promise<void> {
    if (this.switching) return Promise.reject(new Error('Switch in progress'));
    if (force) this.forceCheck = true;
    if (!this.pending) {
      this.pending = this.update(channel).catch((error: Error) => {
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

  private async previous(active: Manifest, restoredRevision?: number): Promise<Snapshot<T> | null> {
    try {
      const bytes = await readBytes(this.dir + 'previous.json', 2 * MAX_MANIFEST);
      if (!bytes) return null;
      const index = JSON.parse(utf8(bytes)) as Index;
      const manifest = await authenticate(index.envelope, this.version, this.name);
      if (manifest.revision >= active.revision || sameObjects(manifest, active)) return null;
      // Expiry blocks a new selection, but not an already selected offline snapshot.
      if (restoredRevision !== undefined ? manifest.revision !== restoredRevision : manifest.expiresAt <= Date.now()) {
        return null;
      }
      const data = await this.cached(manifest);
      if (data) return { manifest, data, previous: true };
    } catch (_) {}
    return null;
  }

  protected async complete(manifest: Manifest, data: T, online: boolean): Promise<T> {
    return data;
  }

  private async cached(manifest: Manifest, primaryOnly: boolean = false): Promise<T | null> {
    try {
      const bytes = await readBytes(this.dir + 'objects/' + manifest.object.sha256, manifest.object.bytes);
      if (bytes) {
        const data = await this.verify(manifest, bytes);
        return primaryOnly ? data : await this.complete(manifest, data, false);
      }
    } catch (_) {
      // Missing, truncated or stale objects can be fetched again at the same revision.
    }
    return null;
  }

  private async restore(): Promise<void> {
    // Keep the highest authenticated revision even if its object cannot be used.
    try {
      const trusted = await readBytes(this.dir + 'trusted.json', MAX_MANIFEST);
      if (trusted) this.floor = await authenticate(utf8(trusted), this.version, this.name);
    } catch (_) {
      // The two activated snapshots are independently signed.
    }
    for (const name of ['active.json', 'previous.json']) {
      try {
        const bytes = await readBytes(this.dir + name, 2 * MAX_MANIFEST);
        if (!bytes) continue;
        const index = JSON.parse(utf8(bytes)) as Index;
        const manifest = await authenticate(index.envelope, this.version, this.name);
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

  private async update(channel?: Promise<Channel>): Promise<void> {
    await this.local;
    if (!this.forceCheck && Date.now() < this.nextCheck) return;
    const signed = await (channel ?? fetchChannel());
    if (this.name !== 'remodel' && signed.groups[this.name] === undefined && !this.floor) return;
    const candidate = selectGroup(signed, this.version, this.name);
    if (this.floor?.airFactors && !candidate.airFactors) throw new Error('Missing route air factors');
    checkCandidate(candidate, this.floor, Date.now());
    if (!this.floor || candidate.revision > this.floor.revision) {
      await replaceBytes(this.dir + 'trusted.json', encode(candidate.envelope));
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
    let data = await this.cached(candidate, true);
    if (!data) {
      const bytes = await download(DATA_ROOT + 'objects/sha256/' + hash, candidate.object.bytes);
      await this.verify(candidate, bytes);
      await replaceBytes(this.dir + 'objects/' + hash, bytes);
      data = await this.cached(candidate, true);
      if (!data) throw new Error('Reference object readback failed');
    }

    data = await this.complete(candidate, data, true);
    const old = this.current;
    const changed = old !== null && !sameObjects(old.manifest, candidate);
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
      try {
        await pruneObjects(this.dir + 'objects', hash, old?.manifest.object.sha256 ?? '');
        if (candidate.airFactors) {
          await pruneObjects(this.dir + 'air', candidate.airFactors.sha256, old?.manifest.airFactors?.sha256 ?? '');
        }
      } catch (_) {}
    }
  }
}

export class RemodelStore extends ReferenceStore<ImprovementFile> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'remodel', verifyTable);
  }
}

export class QuestStore extends ReferenceStore<QuestTables> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'quests', verifyQuests);
  }
}

export class EquipmentStore extends ReferenceStore<EquipmentRules> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'equipment', verifyEquipment);
  }
}

export class EquipmentDisplayStore extends ReferenceStore<EquipmentDisplayTable> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'equipmentDisplay', verifyEquipmentDisplay);
  }
}

export class OpeningAswStore extends ReferenceStore<OpeningAswTable> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'openingAsw', verifyOpeningAsw);
  }
}

export class AaciShipStore extends ReferenceStore<AaciShipTable> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'aaciShips', verifyAaciShips);
  }
}

export class AaciParameterStore extends ReferenceStore<AaciParameterTable> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'aaciParameters', verifyAaciParameters);
  }
}

export class SpecialAttackStore extends ReferenceStore<SpecialAttackTable> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'specialAttacks', verifySpecialAttacks);
  }
}

export class LoSBranchStore extends ReferenceStore<LoSBranchTable> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'losBranches', verifyLoSBranches);
  }
}

export class TransportStore extends ReferenceStore<TransportTable> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'transportPoints', verifyTransportPoints);
  }
}

export class DamageScenarioStore extends ReferenceStore<DamageScenarioTable> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'damageScenarios', verifyDamageScenarios);
  }
}

export class RouteConfigStore extends ReferenceStore<RouteConfigTable> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'routeConfig', verifyRouteConfig);
  }
}

export class ExpeditionStore extends ReferenceStore<ExpeditionTable> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'expeditions', verifyExpeditions);
  }
}

export class RouteStore extends ReferenceStore<RouteAtlas> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'routes', verifyRoutes);
  }

  // The atlas and its companion share one active.json switch, including offline rollback.
  protected async complete(manifest: Manifest, atlas: RouteAtlas, online: boolean): Promise<RouteAtlas> {
    const info = manifest.airFactors;
    if (!info) return atlas;
    const path = this.dir + 'air/' + info.sha256;
    const verify = async (bytes: Uint8Array | null): Promise<Catalog> => {
      if (!bytes || bytes.byteLength !== info.bytes || await sha256(bytes) !== info.sha256) {
        throw new Error('Invalid route air factors');
      }
      const factors = JSON.parse(utf8(bytes)) as Catalog;
      checkRouteFactors(factors, atlas);
      return factors;
    };
    try {
      atlas.airFactors = await verify(await readBytes(path, info.bytes));
    } catch (error) {
      if (!online) throw error;
      const bytes = await download(DATA_ROOT + 'objects/sha256/' + info.sha256, info.bytes);
      await verify(bytes);
      await replaceBytes(path, bytes);
      atlas.airFactors = await verify(await readBytes(path, info.bytes));
    }
    return atlas;
  }
}

// Store the signed index independently. PNGs are demand-loaded and must never be pruned as index versions.
export class AvatarIndexStore extends ReferenceStore<AvatarIndex> {
  constructor(filesDir: string, versionCode: number) {
    super(filesDir, versionCode, 'avatars', verifyAvatarIndex);
  }
}

interface Updatable {
  trusted(): Promise<Manifest | null>;
  due(): boolean;
  refresh(force: boolean, channel: Promise<Channel>): Promise<void>;
  readonly name: GroupName;
}

// Share one verified response. Missing optional groups on older channels must not trigger polling.
export async function refreshAll(stores: Updatable[], force: boolean = false): Promise<void> {
  const floors = await Promise.all(stores.map(store => store.trusted()));
  if (!force && !stores.some(store => store.due() &&
    (store.name === 'remodel' || floors.some(floor => !!floor?.groups[store.name])))) return;
  const channel = fetchChannel().then(signed => {
    for (const floor of floors) checkCandidate(signed, floor, Date.now());
    return signed;
  });
  const results = await Promise.all(stores.map(store =>
    store.refresh(true, channel).then(() => true).catch(() => false)));
  if (!results.every(ok => ok)) throw new Error('Reference update incomplete');
}
