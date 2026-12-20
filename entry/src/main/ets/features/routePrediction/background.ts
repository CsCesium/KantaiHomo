import fs from '@ohos.file.fs';
import http from '@ohos.net.http';
import image from '@ohos.multimedia.image';
import { latestCachedImage } from '../resourceCache/assetCache';
import type { RouteMap } from './model';

// Only load the selected map from the local game cache or the current game's
// resource server. The graph and encounter list work with no network at all.
export async function mapBackground(map: RouteMap, server: string | null): Promise<image.PixelMap | undefined> {
  const [area, number] = map.id.split('-');
  const path = '/kcs2/resources/map/' + area.padStart(3, '0') + '/' + number.padStart(2, '0') + '_image.png';
  const cached = latestCachedImage(path);
  let file: fs.File | undefined;
  let source: image.ImageSource | undefined;
  try {
    if (cached) {
      file = await fs.open(cached, fs.OpenMode.READ_ONLY);
      source = image.createImageSource(file.fd);
    } else if (server) {
      const request = http.createHttp();
      try {
        const response = await request.request(server + path, {
          method: http.RequestMethod.GET,
          expectDataType: http.HttpDataType.ARRAY_BUFFER,
          connectTimeout: 5000,
          readTimeout: 10000,
        });
        if (response.responseCode !== 200) return undefined;
        source = image.createImageSource(response.result as ArrayBuffer);
      } finally {
        request.destroy();
      }
    }
    if (!source) return undefined;
    return await source.createPixelMap({ desiredRegion: { x: map.x, y: map.y, size: { width: 1200, height: 720 } } });
  } catch (_e) {
    return undefined;
  } finally {
    try { if (source) await source.release(); } catch (_e) {}
    try { if (file) fs.closeSync(file.fd); } catch (_e) {}
  }
}
