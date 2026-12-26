import { AvatarImage, validAvatarId } from './avatarIndex';

// EntryAbility supplies the local build flag before initializing the reference stores or UI.
export let hasBundledAvatars = false;

export function initializeAvatarResources(bundled: boolean): void {
  hasBundledAvatars = bundled;
}

const SHIP_AVATAR_DIR = 'resource://RAWFILE/ship/avatar/';

/** Returns the packaged square avatar image path for a ship master id. */
export function getShipAvatarPath(masterId: number): string {
  return hasBundledAvatars && validAvatarId(masterId) ? `${SHIP_AVATAR_DIR}${masterId}.png` : '';
}

export const AVATAR_CACHE_BYTES = 24 * 1024 * 1024;
export const AVATAR_CONCURRENCY = 3;

// Plan one batch in display order. The caller tracks verified and in-flight objects by content hash.
export function nextAvatarBatch(visible: number[], lookup: Map<number, AvatarImage>,
  verified: Set<string>, inFlight: Set<string>): AvatarImage[] {
  const batch: AvatarImage[] = [];
  for (const id of visible) {
    if (batch.length + inFlight.size >= AVATAR_CONCURRENCY) break;
    const image = lookup.get(id);
    if (!image || verified.has(image.sha256) || inFlight.has(image.sha256) ||
      batch.some(item => item.sha256 === image.sha256)) continue;
    batch.push(image);
  }
  return batch;
}

export interface CachedAvatar {
  sha256: string;
  bytes: number;
  lastUsed: number;
}

// Reserve space for outstanding writes. Protect images being displayed or written. A null result
// means the caller should defer the download instead of exceeding the budget or evicting a live file.
export function avatarEvictions(files: CachedAvatar[], pinned: Set<string>, reserved: number,
  budget: number = AVATAR_CACHE_BYTES): string[] | null {
  let excess = reserved - budget;
  for (const file of files) excess += file.bytes;
  if (excess <= 0) return [];
  const candidates = files.filter(file => !pinned.has(file.sha256)).sort((a, b) => a.lastUsed - b.lastUsed);
  const evict: string[] = [];
  for (const file of candidates) {
    evict.push(file.sha256);
    excess -= file.bytes;
    if (excess <= 0) return evict;
  }
  return null;
}
