import cryptoFramework from '@ohos.security.cryptoFramework';
import fs from '@ohos.file.fs';
import http from '@ohos.net.http';
import util from '@ohos.util';

export function utf8(bytes: Uint8Array): string {
  return util.TextDecoder.create('utf-8', { fatal: true }).decodeToString(bytes);
}

export function encode(text: string): Uint8Array {
  return util.TextEncoder.create('utf-8').encodeInto(text);
}

export function decodeBase64(text: string): Uint8Array {
  if (typeof text !== 'string' || !text.length) throw new Error('Missing Base64');
  const helper = new util.Base64Helper();
  const bytes = helper.decodeSync(text);
  if (helper.encodeToStringSync(bytes) !== text) throw new Error('Invalid Base64');
  return bytes;
}

export async function verifyP256(spki: Uint8Array, payload: Uint8Array, signature: Uint8Array): Promise<boolean> {
  const generator = cryptoFramework.createAsyKeyGenerator('ECC256');
  const pair = await generator.convertKey({ data: spki }, null);
  const verifier = cryptoFramework.createVerify('ECC256|SHA256');
  await verifier.init(pair.pubKey);
  return verifier.verify({ data: payload }, { data: signature });
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = cryptoFramework.createMd('SHA256');
  await digest.update({ data: bytes });
  const hash = await digest.digest();
  let text = '';
  for (const byte of hash.data) text += byte.toString(16).padStart(2, '0');
  return text;
}

// Independent of the WebView, game session and optional asset cache.
export async function download(url: string, limit: number): Promise<Uint8Array> {
  const request = http.createHttp();
  try {
    const response = await request.request(url, {
      method: http.RequestMethod.GET,
      expectDataType: http.HttpDataType.ARRAY_BUFFER,
      usingCache: false,
      maxRedirects: 0,
      maxLimit: limit,
      connectTimeout: 5000,
      readTimeout: 10000,
    });
    if (response.responseCode !== 200 || !(response.result instanceof ArrayBuffer) ||
      !response.result.byteLength || response.result.byteLength > limit) {
      throw new Error('Invalid resource response');
    }
    return new Uint8Array(response.result);
  } finally {
    request.destroy();
  }
}

export async function readBytes(path: string, limit: number): Promise<Uint8Array | null> {
  if (!await fs.access(path)) return null;
  const file = await fs.open(path, fs.OpenMode.READ_ONLY);
  try {
    const stat = await fs.stat(file.fd);
    if (!stat.isFile() || stat.size <= 0 || stat.size > limit) throw new Error('Invalid file size');
    const bytes = new ArrayBuffer(stat.size);
    if (await fs.read(file.fd, bytes) !== stat.size) throw new Error('Short read');
    return new Uint8Array(bytes);
  } finally {
    await fs.close(file.fd);
  }
}

// A single updater owns these paths. A crash before rename leaves the active file untouched.
export async function replaceBytes(path: string, bytes: Uint8Array): Promise<void> {
  const dir = path.substring(0, path.lastIndexOf('/'));
  if (!await fs.access(dir)) await fs.mkdir(dir, true);
  const temp = path + '.tmp';
  const file = await fs.open(temp, fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY | fs.OpenMode.TRUNC);
  try {
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    if (await fs.write(file.fd, data) !== bytes.byteLength) throw new Error('Short write');
    await fs.fsync(file.fd);
  } finally {
    await fs.close(file.fd);
  }
  await fs.rename(temp, path);
}

export async function pruneObjects(dir: string, active: string, previous: string): Promise<void> {
  for (const name of await fs.listFile(dir)) {
    if (/^[0-9a-f]{64}(\.tmp)?$/.test(name) && name !== active && name !== previous) {
      await fs.unlink(dir + '/' + name);
    }
  }
}
