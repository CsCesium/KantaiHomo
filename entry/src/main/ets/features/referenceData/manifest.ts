import { ImprovementFile, parseRemodel, positive } from '../../domain/models/remodel';
import { decodeBase64, sha256, utf8, verifyP256 } from '../../infra/referenceData';

export const BETA_ROOT = 'https://cscesium.github.io/KantaiHomo-Resources-Pages/';
export const MANIFEST_URL = BETA_ROOT + 'channels/beta/v1/manifest.json';
export const MAX_MANIFEST = 32 * 1024;
const MAX_OBJECT = 4 * 1024 * 1024;
// SPKI DER from the private resource project's keys/beta.spki.base64, never from the download site.
const PUBLIC_KEY = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAERJnnex2J6YYSTij6wRKie3zMrXM0GujOct45dMGMI9PGgDIcKs6iEoNhcPqEE7BSMOX+nfNhRbbV1lT1rGwTQg==';
const KEY_ID = 'beta-bd64ce495cc35418';

interface SignedEnvelope {
  keyId: string;
  payloadBase64: string;
  signatureBase64: string;
}

interface ObjectInfo {
  bytes: number;
  sha256: string;
}

interface RemodelObjects {
  improvement: ObjectInfo;
}

interface RemodelGroup {
  schema: number;
  minVersionCode: number;
  requires: string[];
  sourceDate: string;
  objects: RemodelObjects;
}

interface Groups {
  remodel: RemodelGroup;
}

interface Payload {
  schema: number;
  channel: string;
  revision: number;
  expiresAt: string;
  groups: Groups;
}

export interface Manifest {
  envelope: string;
  revision: number;
  digest: string;
  expiresAt: number;
  sourceDate: string;
  object: ObjectInfo;
}

// Only archived snapshots may outlive their expiry. An expired signature still protects the revision floor.
export async function authenticate(envelope: string, versionCode: number): Promise<Manifest> {
  if (envelope.length > MAX_MANIFEST) throw new Error('Oversize manifest');
  const signed = JSON.parse(envelope) as SignedEnvelope;
  if (signed.keyId !== KEY_ID) throw new Error('Unexpected signing key');
  const bytes = decodeBase64(signed.payloadBase64);
  if (!await verifyP256(decodeBase64(PUBLIC_KEY), bytes, decodeBase64(signed.signatureBase64))) {
    throw new Error('Invalid signature');
  }
  const payload = JSON.parse(utf8(bytes)) as Payload;
  if (payload.schema !== 1 || payload.channel !== 'beta' || !positive(payload.revision) ||
    typeof payload.expiresAt !== 'string' || !Number.isFinite(Date.parse(payload.expiresAt))) {
    throw new Error('Invalid beta manifest');
  }
  const group = payload.groups.remodel;
  if (group.schema !== 1 || !positive(group.minVersionCode) || group.minVersionCode > versionCode ||
    !Array.isArray(group.requires) || group.requires.length !== 1 || group.requires[0] !== 'remodel.v1' ||
    Object.keys(group.objects).length !== 1) throw new Error('Incompatible remodel group');
  const object = group.objects.improvement;
  if (!positive(object.bytes) || object.bytes > MAX_OBJECT || typeof object.sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(object.sha256)) throw new Error('Invalid object descriptor');
  return {
    envelope, revision: payload.revision, digest: await sha256(bytes),
    expiresAt: Date.parse(payload.expiresAt), sourceDate: group.sourceDate, object,
  };
}

export function checkCandidate(record: Manifest, floor: Manifest | null, now: number): void {
  if (record.expiresAt <= now) throw new Error('Expired manifest');
  if (floor && (record.revision < floor.revision ||
    (record.revision === floor.revision && record.digest !== floor.digest))) {
    throw new Error('Replayed or conflicting revision');
  }
}

export async function verifyTable(record: Manifest, bytes: Uint8Array): Promise<ImprovementFile> {
  if (bytes.byteLength !== record.object.bytes || await sha256(bytes) !== record.object.sha256) {
    throw new Error('Invalid remodel object');
  }
  const data = parseRemodel(utf8(bytes));
  if (data.fetchedAt !== record.sourceDate) throw new Error('Unexpected source date');
  return data;
}
