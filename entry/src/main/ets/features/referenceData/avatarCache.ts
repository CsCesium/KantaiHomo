import { avatarFileUri, listAvatarFiles, removeAvatar, touchAvatar } from '../../infra/avatarFiles';
import { download, readBytes, replaceBytes } from '../../infra/referenceData';
import { AvatarImage, AvatarIndex, avatarsById, validAvatarId } from '../game/avatarIndex';
import { AVATAR_CACHE_BYTES, avatarEvictions, CachedAvatar, getShipAvatarPath, nextAvatarBatch } from '../game/shipAvatar';
import { DATA_ROOT, referenceChannel, verifyAvatarImage } from './manifest';

type Listener = (url: string) => void;
type FetchImage = (url: string, limit: number) => Promise<Uint8Array>;

export interface AvatarUsage {
  files: number;
  bytes: number;
}

const RETRY_DELAY = 60 * 1000;

// Visible badges register interest. Disk work is serialized independently of the three network slots.
// Clearing or replacing the index invalidates every unfinished operation from the old generation.
export class AvatarCache {
  private directory: string;
  private bundled: (id: number) => Promise<Uint8Array>;
  private fetchImage: FetchImage;
  private budget: number;
  private subscribers = new Map<Listener, number>();
  private index: AvatarIndex | null = null;
  private lookup = new Map<number, AvatarImage>();
  private ready = new Map<string, string>();
  private busy = new Set<string>();
  private retryAt = new Map<string, number>();
  private paused = new Set<string>();
  private files: Map<string, CachedAvatar> | null = null;
  private disk: Promise<void> = Promise.resolve();
  private generation = 0;
  private online = false;
  private expiresAt = Number.MAX_SAFE_INTEGER;

  constructor(filesDir: string, bundled: (id: number) => Promise<Uint8Array>, budget: number = AVATAR_CACHE_BYTES,
    fetchImage: FetchImage = download) {
    this.directory = filesDir + referenceChannel().cachePrefix + 'avatars/png';
    this.bundled = bundled;
    this.fetchImage = fetchImage;
    this.budget = budget;
  }

  install(index: AvatarIndex | null): void {
    if (index === this.index) return;
    this.index = index;
    this.lookup = index ? avatarsById(index) : new Map<number, AvatarImage>();
    this.invalidate();
    this.pump();
  }

  allowDownloads(enabled: boolean): void {
    const changed = this.online !== enabled;
    this.online = enabled;
    if (enabled && changed) this.retry();
    else if (enabled) this.pump();
  }

  // An expired snapshot remains readable offline. Fresh downloads require a valid signed index.
  setExpiry(expiresAt: number): void {
    const renewed = this.expiresAt <= Date.now() && expiresAt > Date.now();
    this.expiresAt = expiresAt;
    if (renewed) this.retry();
  }

  retry(): void {
    this.retryAt.clear();
    this.paused.clear();
    this.pump();
  }

  watch(id: number, listener: Listener): () => void {
    if (!validAvatarId(id)) return () => {};
    this.subscribers.set(listener, id);
    const hash = this.lookup.get(id)?.sha256;
    if (hash) {
      const url = this.ready.get(hash);
      if (url) listener(url);
      this.pump();
    }
    return () => {
      this.subscribers.delete(listener);
      const current = this.lookup.get(id)?.sha256;
      if (current && !this.visible(current)) {
        // Revalidate disk contents on next appearance, even after a silent file deletion.
        this.ready.delete(current);
        this.paused.delete(current);
      }
    };
  }

  private invalidate(): void {
    this.generation++;
    this.ready.clear();
    this.retryAt.clear();
    this.paused.clear();
    for (const listener of this.subscribers.keys()) listener('');
  }

  private visible(hash: string): boolean {
    for (const id of this.subscribers.values()) if (this.lookup.get(id)?.sha256 === hash) return true;
    return false;
  }

  private pump(): void {
    if (!this.subscribers.size || !this.index) return;
    const exclude = new Set(this.ready.keys());
    for (const hash of this.paused) exclude.add(hash);
    this.retryAt.forEach((when, hash) => { if (when > Date.now()) exclude.add(hash); });
    const ids = Array.from(this.subscribers.values());
    const batch = nextAvatarBatch(ids, this.lookup, exclude, this.busy);
    for (const image of batch) {
      const id = ids.find(value => this.lookup.get(value) === image);
      if (id === undefined) continue;
      this.busy.add(image.sha256);
      void this.load(image, id, this.generation);
    }
  }

  private serial(action: () => Promise<void>): Promise<void> {
    const result = this.disk.then(action);
    this.disk = result.catch(() => {});
    return result;
  }

  private async inventory(): Promise<Map<string, CachedAvatar>> {
    if (!this.files) {
      const files = new Map<string, CachedAvatar>();
      for (const item of await listAvatarFiles(this.directory, false)) files.set(item.sha256, item);
      this.files = files;
    }
    return this.files;
  }

  async usage(): Promise<AvatarUsage> {
    const usage: AvatarUsage = { files: 0, bytes: 0 };
    await this.serial(async () => {
      const files = await this.inventory();
      usage.files = files.size;
      files.forEach(item => { usage.bytes += item.bytes; });
    });
    return usage;
  }

  async clear(): Promise<void> {
    this.invalidate();
    for (const id of this.subscribers.values()) {
      const image = this.lookup.get(id);
      if (image) this.paused.add(image.sha256);
    }
    await this.serial(async () => {
      this.files = null;
      await listAvatarFiles(this.directory, true);
    });
  }

  private async read(image: AvatarImage, path: string): Promise<boolean> {
    const files = await this.inventory();
    const file = files.get(image.sha256);
    if (!file) return false;
    try {
      const bytes = await readBytes(path, image.bytes);
      if (!bytes) throw new Error('Missing cached avatar');
      await verifyAvatarImage(image, bytes);
      file.lastUsed = Date.now();
      touchAvatar(path, file.lastUsed);
      return true;
    } catch (_) {
      await removeAvatar(path);
      files.delete(image.sha256);
      return false;
    }
  }

  private async save(image: AvatarImage, path: string, bytes: Uint8Array): Promise<void> {
    const files = await this.inventory();
    const pinned = new Set(this.busy);
    for (const id of this.subscribers.values()) {
      const active = this.lookup.get(id);
      if (active) pinned.add(active.sha256);
    }
    const remove = avatarEvictions(Array.from(files.values()), pinned, image.bytes, this.budget);
    if (!remove) throw new Error('Avatar cache busy');
    for (const hash of remove) {
      await removeAvatar(this.directory + '/' + hash + '.png');
      files.delete(hash);
    }
    try {
      await replaceBytes(path, bytes);
      files.set(image.sha256, { sha256: image.sha256, bytes: image.bytes, lastUsed: Date.now() });
      if (!await this.read(image, path)) throw new Error('Avatar readback failed');
    } catch (error) {
      this.files = null;
      await removeAvatar(path + '.tmp');
      throw error;
    }
  }

  private async load(image: AvatarImage, id: number, generation: number): Promise<void> {
    const hash = image.sha256;
    const current = (): boolean => generation === this.generation && this.visible(hash);
    const path = this.directory + '/' + hash + '.png';
    try {
      let url = getShipAvatarPath(id);
      if (url) {
        try {
          await verifyAvatarImage(image, await this.bundled(id));
        } catch (_) {
          // An updated or new ship can lack a matching bundled portrait.
          url = '';
        }
      }
      if (!current()) return;
      if (!url) {
        let cached = false;
        await this.serial(async () => { if (current()) cached = await this.read(image, path); });
        if (!current()) return;
        if (!cached) {
          if (!this.online || Date.now() >= this.expiresAt) {
            this.paused.add(hash);
            return;
          }
          const bytes = await this.fetchImage(DATA_ROOT + 'objects/sha256/' + hash, image.bytes);
          if (!current()) return;
          await verifyAvatarImage(image, bytes);
          await this.serial(async () => { if (current()) await this.save(image, path, bytes); });
        }
        if (!current()) return;
        url = avatarFileUri(path);
      }
      this.retryAt.delete(hash);
      this.ready.set(hash, url);
      this.subscribers.forEach((masterId, listener) => {
        if (this.lookup.get(masterId)?.sha256 === hash) listener(url);
      });
    } catch (_) {
      if (generation === this.generation) this.retryAt.set(hash, Date.now() + RETRY_DELAY);
    } finally {
      this.busy.delete(hash);
      this.pump();
    }
  }
}
