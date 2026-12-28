import { ImprovementFile, parseRemodel, positive } from '../../domain/models/remodel';
import { decodeBase64, encode, sha256, utf8, verifyP256 } from '../../infra/referenceData';
import { QuestTables, validateQuestTables } from '../quests/tables';
import { EquipmentRules, validateEquipment } from '../panel/equipmentRules';
import { EquipmentDisplayTable, MAX_EQUIPMENT_DISPLAY, validateEquipmentDisplay } from '../panel/equipmentDisplayRules';
import { MAX_OPENING_ASW, OpeningAswTable, validateOpeningAsw } from '../panel/openingAswRules';
import { AaciShipTable, MAX_AACI_SHIPS, validateAaciShips } from '../calc/aaci/shipRules';
import { AaciParameterTable, MAX_AACI_PARAMETERS, validateAaciParameters } from '../calc/aaci/parameterRules';
import { SpecialAttackTable, MAX_SPECIAL_ATTACKS, validateSpecialAttacks } from '../calc/rate/specialAttackRules';
import { LoSBranchTable, MAX_LOS_BRANCHES, validateLoSBranches } from '../calc/los/branchRules';
import { TransportTable, MAX_TRANSPORT_POINTS, validateTransportPoints } from '../calc/transport/transportRules';
import { DamageScenarioTable, MAX_DAMAGE_SCENARIOS, validateDamageScenarios } from '../calc/damage/scenarioRules';
import { RouteConfigTable, MAX_ROUTE_CONFIG, validateRouteConfig } from '../routePrediction/configRules';
import { ExpeditionTable, validateExpeditions } from '../expedition/expeditionRules';
import type { RouteAtlas } from '../routePrediction/model';
import { ROUTE_TOPOLOGY, routeTopologyText, validateRouteData } from '../routePrediction/atlasRules';
import { AvatarImage, AvatarIndex, avatarSize, MAX_AVATAR_INDEX, validateAvatarIndex } from '../game/avatarIndex';

export const DATA_ROOT = 'https://cscesium.github.io/KantaiHomo-Resources-Pages/';
export const MAX_MANIFEST = 32 * 1024;
const MAX_OBJECT = 4 * 1024 * 1024;
const MAX_EQUIPMENT = 128 * 1024;
const MAX_EXPEDITIONS = 512 * 1024;
const LIMITS: Record<string, number> = {
  equipmentDisplay: MAX_EQUIPMENT_DISPLAY, openingAsw: MAX_OPENING_ASW, aaciShips: MAX_AACI_SHIPS,
  aaciParameters: MAX_AACI_PARAMETERS,
  specialAttacks: MAX_SPECIAL_ATTACKS,
  losBranches: MAX_LOS_BRANCHES,
  transportPoints: MAX_TRANSPORT_POINTS,
  damageScenarios: MAX_DAMAGE_SCENARIOS,
  routeConfig: MAX_ROUTE_CONFIG,
  equipment: MAX_EQUIPMENT, expeditions: MAX_EXPEDITIONS, routes: 1024 * 1024, avatars: MAX_AVATAR_INDEX,
};
export type GroupName = 'remodel' | 'quests' | 'equipment' | 'equipmentDisplay' | 'expeditions' | 'routes' |
  'avatars' | 'openingAsw' | 'aaciShips' | 'aaciParameters' | 'specialAttacks' | 'losBranches' | 'transportPoints' |
  'damageScenarios' | 'routeConfig';
const OBJECT_NAMES: Record<string, string> = {
  remodel: 'improvement', quests: 'tables', equipment: 'classification', expeditions: 'requirements', routes: 'atlas',
  avatars: 'index', equipmentDisplay: 'groups', openingAsw: 'rules', aaciShips: 'ships',
  aaciParameters: 'parameters',
  specialAttacks: 'eligibility',
  losBranches: 'branches',
  transportPoints: 'points',
  damageScenarios: 'scenarios',
  routeConfig: 'config',
};
// Pinned SPKI DER keys. Never trust keys supplied by the download site.
const BETA_PUBLIC_KEY = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAERJnnex2J6YYSTij6wRKie3zMrXM0GujOct45dMGMI9PGgDIcKs6iEoNhcPqEE7BSMOX+nfNhRbbV1lT1rGwTQg==';
const STABLE_PUBLIC_KEY = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEJhAuTCRyOBqqZGN23KHGHA9cBH/aUTM643qApcI/85N+aAgVSHQTrxMxcFZyHP5RjFDtA0Q8Jxa8uVXrk6L8Qw==';
interface ReferenceChannel {
  readonly name: string;
  readonly label: string;
  readonly cachePrefix: string;
  readonly manifestUrl: string;
  readonly publicKey: string;
  readonly keyId: string;
}

let selected: ReferenceChannel | null = null;

// Entry supplies the installed build mode before any cache access. A downloaded
// manifest cannot change the trust root or fall back to another channel.
export function initializeReferenceChannel(debug: boolean): void {
  const name = debug ? 'beta' : 'stable';
  if (selected) {
    if (selected.name !== name) throw new Error('Reference channel already initialized');
    return;
  }
  selected = {
    name,
    label: debug ? 'Beta' : 'Stable',
    cachePrefix: '/reference-data/' + name + '/v1/',
    manifestUrl: DATA_ROOT + 'channels/' + name + '/v1/manifest.json',
    publicKey: debug ? BETA_PUBLIC_KEY : STABLE_PUBLIC_KEY,
    keyId: debug ? 'beta-bd64ce495cc35418' : 'stable-b8c7d8a0774847a3',
  };
}

export function referenceChannel(): ReferenceChannel {
  if (!selected) throw new Error('Reference channel not initialized');
  return selected;
}

interface SignedEnvelope {
  keyId: string;
  payloadBase64: string;
  signatureBase64: string;
}

export interface ObjectInfo {
  bytes: number;
  sha256: string;
}

interface Group {
  schema: number;
  minVersionCode: number;
  requires: string[];
  sourceDate?: string;
  sourceVersion?: string;
  topology?: string;
  airFactors?: ObjectInfo;
  objects: Record<string, ObjectInfo>;
}

interface Groups {
  remodel: Group;
  quests?: Group;
  equipment?: Group;
  equipmentDisplay?: Group;
  openingAsw?: Group;
  aaciShips?: Group;
  aaciParameters?: Group;
  specialAttacks?: Group;
  losBranches?: Group;
  transportPoints?: Group;
  damageScenarios?: Group;
  routeConfig?: Group;
  expeditions?: Group;
  routes?: Group;
  avatars?: Group;
}

interface Payload {
  schema: number;
  channel: string;
  revision: number;
  expiresAt: string;
  groups: Groups;
  avatarIndex?: Group;
}

export interface Channel {
  envelope: string;
  revision: number;
  digest: string;
  expiresAt: number;
  groups: Groups;
}

export interface Manifest extends Channel {
  sourceDate: string;
  object: ObjectInfo;
  airFactors?: ObjectInfo;
}

// Only archived snapshots may outlive their expiry. An expired signature still protects the revision floor.
export async function readChannel(envelope: string): Promise<Channel> {
  if (envelope.length > MAX_MANIFEST) throw new Error('Oversize manifest');
  const signed = JSON.parse(envelope) as SignedEnvelope;
  const selectedChannel = referenceChannel();
  if (signed.keyId !== selectedChannel.keyId) throw new Error('Unexpected signing key');
  const bytes = decodeBase64(signed.payloadBase64);
  if (!await verifyP256(decodeBase64(selectedChannel.publicKey), bytes, decodeBase64(signed.signatureBase64))) {
    throw new Error('Invalid signature');
  }
  const payload = JSON.parse(utf8(bytes)) as Payload;
  if (payload.schema !== 1 || payload.channel !== selectedChannel.name || !positive(payload.revision) ||
    typeof payload.expiresAt !== 'string' || !Number.isFinite(Date.parse(payload.expiresAt))) {
    throw new Error('Invalid ' + selectedChannel.name + ' manifest');
  }
  if (selectedChannel.name === 'stable' && payload.groups.avatars !== undefined) {
    throw new Error('Unexpected Stable avatar index');
  }
  // The optional signed descriptor lives outside groups so older v1 clients
  // keep accepting the same fourteen tables. Only the index is fetched at startup.
  if (payload.avatarIndex !== undefined) {
    if (payload.groups.avatars !== undefined) throw new Error('Duplicate avatar index');
    payload.groups.avatars = payload.avatarIndex;
  }
  return {
    envelope, revision: payload.revision, digest: await sha256(bytes),
    expiresAt: Date.parse(payload.expiresAt), groups: payload.groups,
  };
}

export function selectGroup(channel: Channel, versionCode: number, name: GroupName): Manifest {
  const group = channel.groups[name];
  if (!group) throw new Error('Missing ' + name + ' group');
  const sourceDate = name === 'remodel' ? group.sourceDate : group.sourceVersion;
  if (group.schema !== 1 || !positive(group.minVersionCode) || group.minVersionCode > versionCode ||
    !Array.isArray(group.requires) || group.requires.length !== 1 || group.requires[0] !== name + '.v1' ||
    !sourceDate || typeof sourceDate !== 'string' ||
    Object.keys(group.objects).length !== 1) throw new Error('Incompatible ' + name + ' group');
  const object = group.objects[OBJECT_NAMES[name]];
  if (name === 'routes' && group.topology !== ROUTE_TOPOLOGY) throw new Error('Incompatible route topology');
  const airFactors = name === 'routes' ? group.airFactors : undefined;
  if (airFactors !== undefined && (!airFactors || !positive(airFactors.bytes) || airFactors.bytes > 256 * 1024 ||
    typeof airFactors.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(airFactors.sha256))) {
    throw new Error('Invalid route air factors');
  }
  const limit = LIMITS[name] ?? MAX_OBJECT;
  if (!object || !positive(object.bytes) || object.bytes > limit || typeof object.sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(object.sha256)) throw new Error('Invalid object descriptor');
  return {
    envelope: channel.envelope, revision: channel.revision, digest: channel.digest,
    expiresAt: channel.expiresAt, groups: channel.groups, sourceDate, object, airFactors,
  };
}

export async function authenticate(envelope: string, versionCode: number, name: GroupName = 'remodel'): Promise<Manifest> {
  return selectGroup(await readChannel(envelope), versionCode, name);
}

export function checkCandidate(record: Channel, floor: Channel | null, now: number): void {
  if (record.expiresAt <= now) throw new Error('Expired manifest');
  if (floor && (record.revision < floor.revision ||
    (record.revision === floor.revision && record.digest !== floor.digest))) {
    throw new Error('Replayed or conflicting revision');
  }
}

async function verifiedText(record: Manifest, bytes: Uint8Array): Promise<string> {
  if (bytes.byteLength !== record.object.bytes || await sha256(bytes) !== record.object.sha256) {
    throw new Error('Invalid reference object');
  }
  return utf8(bytes);
}

export async function verifyTable(record: Manifest, bytes: Uint8Array): Promise<ImprovementFile> {
  const data = parseRemodel(await verifiedText(record, bytes));
  if (data.fetchedAt !== record.sourceDate) throw new Error('Unexpected source date');
  return data;
}

export async function verifyQuests(record: Manifest, bytes: Uint8Array): Promise<QuestTables> {
  const data = validateQuestTables(JSON.parse(await verifiedText(record, bytes)) as QuestTables);
  if (data.goals.version !== record.sourceDate) throw new Error('Unexpected quest version');
  return data;
}

export async function verifyEquipment(record: Manifest, bytes: Uint8Array): Promise<EquipmentRules> {
  const rules = validateEquipment(JSON.parse(await verifiedText(record, bytes)) as EquipmentRules);
  if (String(rules.version) !== record.sourceDate) throw new Error('Unexpected equipment version');
  return rules;
}

export async function verifyEquipmentDisplay(record: Manifest, bytes: Uint8Array): Promise<EquipmentDisplayTable> {
  const table = validateEquipmentDisplay(JSON.parse(await verifiedText(record, bytes)) as EquipmentDisplayTable);
  if (String(table.version) !== record.sourceDate) throw new Error('Unexpected equipment display version');
  return table;
}

export async function verifyOpeningAsw(record: Manifest, bytes: Uint8Array): Promise<OpeningAswTable> {
  const table = validateOpeningAsw(JSON.parse(await verifiedText(record, bytes)) as OpeningAswTable);
  if (String(table.version) !== record.sourceDate) throw new Error('Unexpected opening ASW version');
  return table;
}

export async function verifyAaciShips(record: Manifest, bytes: Uint8Array): Promise<AaciShipTable> {
  const table = validateAaciShips(JSON.parse(await verifiedText(record, bytes)) as AaciShipTable);
  if (String(table.version) !== record.sourceDate) throw new Error('Unexpected AACI ship version');
  return table;
}

export async function verifyAaciParameters(record: Manifest, bytes: Uint8Array): Promise<AaciParameterTable> {
  const table = validateAaciParameters(JSON.parse(await verifiedText(record, bytes)) as AaciParameterTable);
  if (String(table.version) !== record.sourceDate) throw new Error('Unexpected AACI parameter version');
  return table;
}

export async function verifySpecialAttacks(record: Manifest, bytes: Uint8Array): Promise<SpecialAttackTable> {
  const table = validateSpecialAttacks(JSON.parse(await verifiedText(record, bytes)) as SpecialAttackTable);
  if (String(table.version) !== record.sourceDate) throw new Error('Unexpected special attack version');
  return table;
}

export async function verifyLoSBranches(record: Manifest, bytes: Uint8Array): Promise<LoSBranchTable> {
  const table = validateLoSBranches(JSON.parse(await verifiedText(record, bytes)) as LoSBranchTable);
  if (String(table.version) !== record.sourceDate) throw new Error('Unexpected LoS branch version');
  return table;
}

export async function verifyTransportPoints(record: Manifest, bytes: Uint8Array): Promise<TransportTable> {
  const table = validateTransportPoints(JSON.parse(await verifiedText(record, bytes)) as TransportTable);
  if (String(table.version) !== record.sourceDate) throw new Error('Unexpected transport version');
  return table;
}

export async function verifyDamageScenarios(record: Manifest, bytes: Uint8Array): Promise<DamageScenarioTable> {
  const table = validateDamageScenarios(JSON.parse(await verifiedText(record, bytes)) as DamageScenarioTable);
  if (String(table.version) !== record.sourceDate) throw new Error('Unexpected damage scenario version');
  return table;
}

export async function verifyRouteConfig(record: Manifest, bytes: Uint8Array): Promise<RouteConfigTable> {
  const table = validateRouteConfig(JSON.parse(await verifiedText(record, bytes)) as RouteConfigTable);
  if (String(table.version) !== record.sourceDate) throw new Error('Unexpected route config version');
  return table;
}

export async function verifyExpeditions(record: Manifest, bytes: Uint8Array): Promise<ExpeditionTable> {
  const table = validateExpeditions(JSON.parse(await verifiedText(record, bytes)) as ExpeditionTable);
  if (String(table.version) !== record.sourceDate) throw new Error('Unexpected expedition version');
  return table;
}

export async function parseRouteAtlas(text: string): Promise<RouteAtlas> {
  const atlas = validateRouteData(JSON.parse(text) as RouteAtlas);
  // Recompute from the actual graph. A matching declaration alone cannot authorize new routes.
  if (await sha256(encode(routeTopologyText(atlas))) !== ROUTE_TOPOLOGY) throw new Error('Unexpected route topology');
  return atlas;
}

export async function verifyRoutes(record: Manifest, bytes: Uint8Array): Promise<RouteAtlas> {
  const atlas = await parseRouteAtlas(await verifiedText(record, bytes));
  if (atlas.end !== record.sourceDate) throw new Error('Unexpected route end date');
  return atlas;
}

export async function verifyAvatarIndex(record: Manifest, bytes: Uint8Array): Promise<AvatarIndex> {
  const index = validateAvatarIndex(JSON.parse(await verifiedText(record, bytes)) as AvatarIndex);
  if (String(index.version) !== record.sourceDate) throw new Error('Unexpected avatar version');
  return index;
}

export async function verifyAvatarImage(image: AvatarImage, bytes: Uint8Array): Promise<void> {
  if (bytes.byteLength !== image.bytes || avatarSize(bytes) !== image.size || await sha256(bytes) !== image.sha256) {
    throw new Error('Invalid avatar content');
  }
}
