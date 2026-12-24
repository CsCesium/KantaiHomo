import fs from '@ohos.file.fs';
import fileUri from '@ohos.file.fileuri';
import type { CachedAvatar } from '../features/game/shipAvatar';

// Only this directory belongs to the avatar cache. The signed index and game assets are siblings.
export function avatarFileUri(path: string): string {
  return fileUri.getUriFromPath(path);
}

export async function listAvatarFiles(dir: string, clear: boolean): Promise<CachedAvatar[]> {
  const files: CachedAvatar[] = [];
  try {
    if (!await fs.access(dir)) return files;
    for (const name of await fs.listFile(dir)) {
      if (!/^[0-9a-f]{64}\.png(\.tmp)?$/.test(name)) continue;
      const path = dir + '/' + name;
      if (clear || name.endsWith('.tmp')) {
        await fs.unlink(path);
      } else {
        const stat = await fs.lstat(path);
        if (stat.isFile()) files.push({ sha256: name.slice(0, 64), bytes: stat.size, lastUsed: stat.mtime * 1000 });
      }
    }
  } catch (_) {
    throw new Error('Avatar cache unavailable');
  }
  return files;
}

export function touchAvatar(path: string, now: number): void {
  try { fs.utimes(path, now); } catch (_) { /* The in-memory order still applies. */ }
}

export async function removeAvatar(path: string): Promise<void> {
  try {
    if (await fs.access(path)) await fs.unlink(path);
  } catch (_) {
    throw new Error('Cannot remove cached avatar');
  }
}
