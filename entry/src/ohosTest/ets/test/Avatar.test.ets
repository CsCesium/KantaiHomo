import { describe, expect, it } from '@ohos/hypium';
import { abilityDelegatorRegistry } from '@kit.TestKit';
import fs from '@ohos.file.fs';
import image from '@ohos.multimedia.image';
import BuildProfile from 'BuildProfile';
import { decodeBase64, encode, replaceBytes, sha256 } from '../../../main/ets/infra/referenceData';
import { AvatarCache } from '../../../main/ets/features/referenceData/avatarCache';
import { AvatarIndex, avatarSize, validateAvatarIndex } from '../../../main/ets/features/game/avatarIndex';
import { AVATAR_CACHE_BYTES, getShipAvatarPath, initializeAvatarResources } from '../../../main/ets/features/game/shipAvatar';
import { referenceChannel, DATA_ROOT } from '../../../main/ets/features/referenceData/manifest';

async function appPortrait(): Promise<Uint8Array> {
  const ctx = abilityDelegatorRegistry.getAbilityDelegator().getAppContext();
  return ctx.resourceManager.getRawFileContent('ship/avatar/1.png');
}

async function samplePortrait(): Promise<Uint8Array> {
  if (BuildProfile.BUNDLED_AVATARS) return appPortrait();
  // A transparent 100x100 RGBA PNG. No game artwork is needed to exercise the platform decoder.
  return decodeBase64('iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAYAAABw4pVUAAAAPklEQVR4nO3BMQEAAADCoPVPbQsvo' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgKcBnKQAAaZ1lY4AAAAASUVORK5CYII=');
}

async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 160; i++) {
    if (ready()) return;
    await new Promise<void>(resolve => { setTimeout(resolve, 25); });
  }
  throw new Error('Avatar operation timed out');
}

async function checkImage(url: string, size: number): Promise<void> {
  expect(url.startsWith('file://')).assertTrue();
  const file = await fs.open(url, fs.OpenMode.READ_ONLY);
  try {
    const source = image.createImageSource(file.fd);
    try {
      const bitmap = await source.createPixelMap();
      try {
        const info = await bitmap.getImageInfo();
        expect(info.size.width).assertEqual(size);
        expect(info.size.height).assertEqual(size);
      } finally { await bitmap.release(); }
    } finally { await source.release(); }
  } finally { await fs.close(file.fd); }
}

export default function avatarTest() {
  describe('AvatarCache', () => {
    const bundled = BuildProfile.BUNDLED_AVATARS;
    const variant = bundled ? 'full' : 'lite';

    it(variant + ' cold start matches installed resources and supports offline fallback', 0, async () => {
      initializeAvatarResources(bundled);
      let present = false;
      try { present = (await appPortrait()).byteLength > 0; } catch (_) { present = false; }
      expect(present).assertEqual(bundled);
      expect(getShipAvatarPath(1)).assertEqual(bundled ? 'resource://RAWFILE/ship/avatar/1.png' : '');
      expect(getShipAvatarPath(0)).assertEqual('');
      expect(avatarSize(await samplePortrait())).assertEqual(100);
    });

    it(variant + ' shares one portrait, decodes the file URI, restores offline and clears only its PNGs', 0, async () => {
      initializeAvatarResources(bundled);
      const ctx = abilityDelegatorRegistry.getAbilityDelegator().getAppContext();
      const response = await samplePortrait();
      const hash = await sha256(response);
      const size = avatarSize(response);
      const index: AvatarIndex = validateAvatarIndex({
        schema: 1, version: 1, images: [{ ids: [1, 254], sha256: hash, bytes: response.byteLength, size }],
      });
      const root = await fs.mkdtemp(ctx.cacheDir + '/avatar-test-XXXXXX');
      try {
        let reads = 0;
        let requests = 0;
        let requested = '';
        let limit = 0;
        const local = async (id: number): Promise<Uint8Array> => {
          reads++;
          return ctx.resourceManager.getRawFileContent('ship/avatar/' + id + '.png');
        };
        const fetch = async (url: string, max: number): Promise<Uint8Array> => {
          requests++;
          requested = url;
          limit = max;
          return response;
        };
        const cache = new AvatarCache(root, local, AVATAR_CACHE_BYTES, fetch);
        let first = '';
        let second = '';
        const stop = cache.watch(1, (url: string) => { first = url; });
        const stopOther = cache.watch(254, (url: string) => { second = url; });
        expect(requests).assertEqual(0);
        cache.allowDownloads(true);
        cache.install(index);
        await until(() => first.length > 0 && second.length > 0);
        expect(first).assertEqual(second);
        expect(reads).assertEqual(bundled ? 1 : 0);
        expect(requests).assertEqual(bundled ? 0 : 1);
        if (bundled) {
          expect(first).assertEqual(getShipAvatarPath(1));
          expect((await cache.usage()).files).assertEqual(0);
        } else {
          expect(requested).assertEqual(DATA_ROOT + 'objects/sha256/' + hash);
          expect(limit).assertEqual(response.byteLength);
          await checkImage(first, size);
        }
        stop();
        stopOther();

        // Exercise a changed image for both variants, including the restored full build.
        const updated: AvatarIndex = validateAvatarIndex({
          schema: 1, version: 2, images: [{ ids: [999998], sha256: hash, bytes: response.byteLength, size }],
        });
        cache.install(updated);
        let downloaded = '';
        const finish = cache.watch(999998, (url: string) => { downloaded = url; });
        await until(() => downloaded.length > 0);
        expect(requests).assertEqual(1);
        expect((await cache.usage()).bytes).assertEqual(response.byteLength);
        await checkImage(downloaded, size);
        finish();

        const reloaded = new AvatarCache(root, local, AVATAR_CACHE_BYTES, fetch);
        reloaded.setExpiry(Date.now() - 1);
        reloaded.install(updated);
        let offline = '';
        const detach = reloaded.watch(999998, (url: string) => { offline = url; });
        await until(() => offline.length > 0);
        expect(offline).assertEqual(downloaded);
        expect(requests).assertEqual(1);
        const marker = root + referenceChannel().cachePrefix + 'avatars/keep.json';
        await replaceBytes(marker, encode('{}'));
        await reloaded.clear();
        expect(offline).assertEqual('');
        expect((await reloaded.usage()).files).assertEqual(0);
        expect(await fs.access(marker)).assertTrue();
        detach();
      } finally { await fs.rmdir(root); }
    });
  });
}
