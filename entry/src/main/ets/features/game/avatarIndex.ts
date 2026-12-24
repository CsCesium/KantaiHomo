// Shared with the standalone publisher via scripts/export-quest-rules.cjs --avatars.
// Each binary has a single descriptor, including ships that share the same portrait.
export interface AvatarImage {
  sha256: string;
  bytes: number;
  size: number;
  ids: number[];
}

export interface AvatarIndex {
  schema: number;
  version: number;
  images: AvatarImage[];
}

export const MAX_AVATAR_INDEX = 512 * 1024;
export const MAX_AVATAR_BYTES = 128 * 1024;
export const MAX_AVATAR_IDS = 4096;

function only(value: object, keys: string[]): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key));
}

function within(n: number, min: number, max: number): boolean {
  return Number.isSafeInteger(n) && n >= min && n <= max;
}

export function validAvatarId(id: number): boolean {
  return within(id, 1, 999999);
}

export function validateAvatarIndex(index: AvatarIndex): AvatarIndex {
  if (!only(index, ['schema', 'version', 'images']) || index.schema !== 1 ||
    !within(index.version, 1, Number.MAX_SAFE_INTEGER) || !Array.isArray(index.images) ||
    !within(index.images.length, 1, MAX_AVATAR_IDS)) throw new Error('Invalid avatar index');
  const ids = new Set<number>();
  const hashes = new Set<string>();
  let total = 0;
  for (const image of index.images) {
    if (!only(image, ['sha256', 'bytes', 'size', 'ids']) || typeof image.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(image.sha256) || hashes.has(image.sha256) ||
      !within(image.bytes, 57, MAX_AVATAR_BYTES) || !within(image.size, 32, 256) ||
      !Array.isArray(image.ids) || !within(image.ids.length, 1, MAX_AVATAR_IDS - ids.size)) {
      throw new Error('Invalid avatar descriptor');
    }
    hashes.add(image.sha256);
    total += image.bytes;
    if (total > 64 * 1024 * 1024) throw new Error('Oversize avatar collection');
    for (const id of image.ids) {
      if (!validAvatarId(id) || ids.has(id)) throw new Error('Invalid or duplicate avatar ID');
      ids.add(id);
    }
  }
  return index;
}

export function avatarsById(index: AvatarIndex): Map<number, AvatarImage> {
  const lookup = new Map<number, AvatarImage>();
  for (const image of index.images) {
    for (const id of image.ids) lookup.set(id, image);
  }
  return lookup;
}

// Restrict the decoder to square, 8-bit RGBA, non-interlaced PNG. The publisher also
// verifies chunk checksums and bounded decompression. Callers must check the signed digest.
export function avatarSize(bytes: Uint8Array): number {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82];
  if (!within(bytes.length, 57, MAX_AVATAR_BYTES) || !signature.every((b, i) => b === bytes[i])) {
    throw new Error('Invalid avatar PNG');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = view.getUint32(16);
  if (!within(size, 32, 256) || view.getUint32(20) !== size || bytes[24] !== 8 || bytes[25] !== 6 ||
    bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] !== 0) throw new Error('Unsupported avatar PNG');
  return size;
}
