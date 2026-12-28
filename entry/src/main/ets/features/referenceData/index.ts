import { bundleManager } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { ImprovementFile, parseRemodel } from '../../domain/models/remodel';
import { getAppContext } from '../../infra/appContext';
import { utf8 } from '../../infra/referenceData';
import { kvGetBool, kvSet } from '../../infra/storage/kv';
import { QuestTables, validateQuestTables } from '../quests/tables';
import { bundledEquipmentRules, EquipmentRules } from '../panel/equipmentRules';
import { EquipmentDisplayTable, validateEquipmentDisplay } from '../panel/equipmentDisplayRules';
import { EquipmentGroups } from '../panel/equipmentGroups';
import { OpeningAswTable, openingAswShipCount, validateOpeningAsw } from '../panel/openingAswRules';
import { OpeningAswIndex } from '../panel/openingAswIndex';
import { aaciShipCount, AaciShipTable, validateAaciShips } from '../calc/aaci/shipRules';
import { AaciParameterTable, validateAaciParameters } from '../calc/aaci/parameterRules';
import { SpecialAttackTable, validateSpecialAttacks } from '../calc/rate/specialAttackRules';
import { installSpecialAttacks } from '../calc/rate/specialAttackIndex';
import { LoSBranchTable, validateLoSBranches } from '../calc/los/branchRules';
import { installLoSBranches } from '../calc/los/branchIndex';
import { transportPointCount, TransportTable, validateTransportPoints } from '../calc/transport/transportRules';
import { installTransportPoints } from '../calc/transport/transportIndex';
import { damageScenarioCount, DamageScenarioTable, validateDamageScenarios } from '../calc/damage/scenarioRules';
import { installDamageScenarios } from '../calc/damage/scenarioIndex';
import { routeConfigCount, RouteConfigTable, validateRouteConfig } from '../routePrediction/configRules';
import { installRouteConfig } from '../routePrediction/configIndex';
export { specialAttacksReady } from '../calc/rate/specialAttackIndex';
import { aaciParametersReady, installAaciParameters } from '../calc/aaci/aaci_types';
import { aaciShipsReady, installAaciShips } from '../calc/aaci/shipIndex';
import { installEquipmentClassification } from '../panel/equipmentClassification';
import { ExpeditionTable, validateExpeditions } from '../expedition/expeditionRules';
import type { RouteAtlas } from '../routePrediction/model';
import { referenceChannel, GroupName, parseRouteAtlas } from './manifest';
import { AvatarCache, AvatarUsage } from './avatarCache';
import { hasBundledAvatars } from '../game/shipAvatar';
import { AvatarIndexStore, EquipmentDisplayStore, EquipmentStore, ExpeditionStore, QuestStore, refreshAll,
  AaciParameterStore, AaciShipStore, ReferenceStore, OpeningAswStore, RemodelStore, RouteStore,
  LoSBranchStore, Snapshot, SpecialAttackStore, StoreStatus, TransportStore, DamageScenarioStore, RouteConfigStore } from './store';

// A session keeps its first local selection, even if bundle metadata is temporarily unavailable.
// A later manifest may renew the same object. Only a change of content requires a restart.
function sameContent<T>(first: Snapshot<T> | null, second: Snapshot<T> | null): boolean {
  return first?.manifest.object.sha256 === second?.manifest.object.sha256;
}

class SessionPin<T> {
  private pinned: Promise<Snapshot<T> | null> | null = null;

  pin(store: ReferenceStore<T>): void {
    if (!this.pinned) this.pinned = store.snapshot();
  }

  snapshot(): Promise<Snapshot<T> | null> {
    if (!this.pinned) {
      try {
        manager();
      } catch (_) {
        // Keep the bundled selection even if initialization succeeds later.
      }
      if (!this.pinned) this.pinned = Promise.resolve(null);
    }
    return this.pinned;
  }

  async changed(store: ReferenceStore<T>): Promise<boolean> {
    return !sameContent(await this.snapshot(), await store.snapshot());
  }
}

function selectedSource<T>(pinned: Snapshot<T> | null, active: Snapshot<T> | null): string {
  return sessionSource(sameContent(pinned, active) ? active : pinned);
}

function nextSource<T>(pinned: Snapshot<T> | null, active: Snapshot<T> | null): string {
  return sameContent(pinned, active) ? '' : sessionSource(active);
}

let store: RemodelStore | null = null;
let questStore: QuestStore;
let equipmentStore: EquipmentStore;
let displayStore: EquipmentDisplayStore;
let displayFallback: Promise<EquipmentDisplayTable> | null = null;
let aswStore: OpeningAswStore;
const aswSession = new SessionPin<OpeningAswTable>();
let aswFallback: Promise<OpeningAswTable> | null = null;
let aswIndex: Promise<OpeningAswIndex | null> | null = null;
let aaciStore: AaciShipStore;
let parameterStore: AaciParameterStore;
let specialAttackStore: SpecialAttackStore;
let losBranchStore: LoSBranchStore;
let transportStore: TransportStore;
let damageScenarioStore: DamageScenarioStore;
let routeConfigStore: RouteConfigStore;
let expeditionStore: ExpeditionStore;
let routeStore: RouteStore;
let avatarStore: AvatarIndexStore;
let avatarCache: AvatarCache;
let avatarDigest = '';
let routeFallback: Promise<RouteAtlas> | null = null;
const expeditionSession = new SessionPin<ExpeditionTable>();
let expeditionFallback: Promise<ExpeditionTable> | null = null;
const equipmentSession = new SessionPin<EquipmentRules>();
let equipmentFallback: Promise<EquipmentRules> | null = null;
const questSession = new SessionPin<QuestTables>();
let bundled: Promise<QuestTables> | null = null;
function autoUpdateKey(): string {
  return 'referenceData.' + referenceChannel().name + '.autoUpdate';
}

async function autoUpdateEnabled(): Promise<boolean> {
  // Carry over an existing opt-out on upgrade. All subsequent writes use the current channel.
  const fallback = referenceChannel().name === 'stable' ? await kvGetBool('referenceData.beta.autoUpdate', true) : true;
  return kvGetBool(autoUpdateKey(), fallback);
}
const listeners = new Set<() => void>();
let activity = '';
let failed = false;
let feedback = '';

export interface ReferenceStatus {
  automatic: boolean;
  quests: QuestStatus;
  equipment: SessionStatus;
  equipmentDisplay: SessionStatus;
  openingAsw: SessionStatus;
  aaciShips: SessionStatus;
  aaciParameters: SessionStatus;
  specialAttacks: SessionStatus;
  losBranches: SessionStatus;
  transportPoints: SessionStatus;
  damageScenarios: SessionStatus;
  routeConfig: SessionStatus;
  expeditions: SessionStatus;
  routes: SessionStatus;
  avatars: SessionStatus;
  avatarUsage: AvatarUsage | null;
  revision: number;
  source: string;
  count: number;
  date: string;
  expiresAt: number;
  meta: StoreStatus;
}

export interface SessionStatus {
  source: string;
  count: number;
  version: string;
  revision: number;
  next: string;
  meta: StoreStatus;
}

export interface QuestStatus extends SessionStatus {
  formations: number;
}

function manager(): RemodelStore {
  if (!store) {
    const info = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
    store = new RemodelStore(getAppContext().filesDir, info.versionCode);
    questStore = new QuestStore(getAppContext().filesDir, info.versionCode);
    equipmentStore = new EquipmentStore(getAppContext().filesDir, info.versionCode);
    displayStore = new EquipmentDisplayStore(getAppContext().filesDir, info.versionCode);
    aswStore = new OpeningAswStore(getAppContext().filesDir, info.versionCode);
    aaciStore = new AaciShipStore(getAppContext().filesDir, info.versionCode);
    parameterStore = new AaciParameterStore(getAppContext().filesDir, info.versionCode);
    specialAttackStore = new SpecialAttackStore(getAppContext().filesDir, info.versionCode);
    losBranchStore = new LoSBranchStore(getAppContext().filesDir, info.versionCode);
    transportStore = new TransportStore(getAppContext().filesDir, info.versionCode);
    damageScenarioStore = new DamageScenarioStore(getAppContext().filesDir, info.versionCode);
    routeConfigStore = new RouteConfigStore(getAppContext().filesDir, info.versionCode);
    expeditionStore = new ExpeditionStore(getAppContext().filesDir, info.versionCode);
    routeStore = new RouteStore(getAppContext().filesDir, info.versionCode);
    avatarStore = new AvatarIndexStore(getAppContext().filesDir, info.versionCode);
    avatarCache = new AvatarCache(getAppContext().filesDir, readBundledAvatar);
    void syncAvatars().catch(() => {});
    // Pin the disk snapshot before any download, even if the first quest API arrives much later.
    questSession.pin(questStore);
    equipmentSession.pin(equipmentStore);
    aswSession.pin(aswStore);
    aaciShips.pin(aaciStore);
    aaciParameters.pin(parameterStore);
    specialAttacks.pin(specialAttackStore);
    losBranches.pin(losBranchStore);
    transportPoints.pin(transportStore);
    damageScenarios.pin(damageScenarioStore);
    routeConfig.pin(routeConfigStore);
    expeditionSession.pin(expeditionStore);
  }
  return store;
}

async function readBundledAvatar(id: number): Promise<Uint8Array> {
  try {
    return await getAppContext().resourceManager.getRawFileContent('ship/avatar/' + id + '.png');
  } catch (_) {
    throw new Error('Bundled avatar unavailable');
  }
}

async function syncAvatars(): Promise<void> {
  const active = await avatarStore.snapshot();
  const next = active?.manifest.object.sha256 ?? '';
  avatarCache.setExpiry(active?.manifest.expiresAt ?? 0);
  if (next !== avatarDigest) {
    avatarDigest = next;
    avatarCache.install(active?.data ?? null);
  }
}

export function watchAvatar(id: number, listener: (url: string) => void): () => void {
  try {
    manager();
    return avatarCache.watch(id, listener);
  } catch (_) {
    return () => {};
  }
}

async function refreshSources(data: RemodelStore, force: boolean): Promise<void> {
  const automatic = await autoUpdateEnabled();
  avatarCache.allowDownloads(automatic);
  if (!automatic && !force) return;
  try {
    await refreshAll([data, questStore, equipmentStore, displayStore, aswStore, aaciStore, parameterStore,
      specialAttackStore, losBranchStore, transportStore, damageScenarioStore, routeConfigStore,
      expeditionStore, routeStore, avatarStore], force);
  } finally {
    // A failure in a different group must not hide a successfully activated index.
    await syncAvatars();
    if (force) avatarCache.retry();
  }
}

export function observeReferenceData(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function referenceActivity(): string { return activity; }
export function referenceFeedback(): string { return feedback; }
export function referenceFailed(): boolean { return failed; }

async function perform(label: string, errorText: string, action: () => Promise<string>): Promise<void> {
  if (activity) return;
  activity = label;
  listeners.forEach(listener => listener());
  try {
    feedback = await action();
    failed = false;
  } catch (_) {
    failed = true;
    feedback = errorText;
    hilog.warn(0x1357, 'ReferenceData', '%{public}s', errorText);
  } finally {
    activity = '';
    listeners.forEach(listener => listener());
  }
}

export interface RemodelView {
  data: ImprovementFile;
  source: string;
}

export function checkReferenceData(): void {
  // Local reads must remain available when the preference is off or unavailable.
  try {
    const data = manager();
    void perform('正在检查更新…', '部分资料检查失败，已保留对应的本地版本。', async () => {
      await refreshSources(data, false);
      return '';
    });
  } catch (_) {
    hilog.warn(0x1357, 'ReferenceData', 'Reference data unavailable, using bundled table');
  }
}

async function bundledTable(): Promise<ImprovementFile> {
  const raw = await getAppContext().resourceManager.getRawFileContent('data/improvement.json');
  return parseRemodel(utf8(raw));
}

async function readBundledQuests(): Promise<QuestTables> {
  const read = async (name: string): Promise<string> =>
    utf8(await getAppContext().resourceManager.getRawFileContent('data/quest_' + name));
  const files = await Promise.all([read('goals.json'), read('req.json'), read('nations.json'), read('goals.LICENSE.txt')]);
  return validateQuestTables({
    goals: JSON.parse(files[0]), formations: JSON.parse(files[1]), nations: JSON.parse(files[2]), license: files[3],
  });
}

export function bundledQuests(): Promise<QuestTables> {
  if (!bundled) bundled = readBundledQuests().catch((error: Error) => {
    bundled = null;
    throw error;
  });
  return bundled;
}

export async function loadQuestTables(): Promise<QuestTables> {
  const pinned = await questSession.snapshot();
  return pinned?.data ?? await bundledQuests();
}

function sessionSource<T>(snapshot: Snapshot<T> | null): string {
  if (!snapshot) return '随包';
  return referenceChannel().label + ' r' + snapshot.manifest.revision + (snapshot.previous ? ' · 回退' : '') +
    (snapshot.manifest.expiresAt <= Date.now() ? ' · 已过期' : '');
}

async function questStatus(): Promise<QuestStatus> {
  const tables = await loadQuestTables().catch(() => null);
  const pinned = await questSession.snapshot();
  const active = await questStore.snapshot();
  return {
    source: tables ? selectedSource(pinned, active) : '不可用', count: tables?.goals.quests.length ?? 0,
    version: tables?.goals.version ?? '',
    formations: tables?.formations.length ?? 0, revision: active?.manifest.revision ?? 0,
    next: nextSource(pinned, active),
    meta: await questStore.status(),
  };
}

async function readBundledEquipment(): Promise<EquipmentRules> {
  const raw = await getAppContext().resourceManager.getRawFileContent('data/equipment_classification.json');
  return bundledEquipmentRules(JSON.parse(utf8(raw)) as EquipmentRules);
}

export function bundledEquipment(): Promise<EquipmentRules> {
  if (!equipmentFallback) equipmentFallback = readBundledEquipment().catch((error: Error) => {
    equipmentFallback = null;
    throw error;
  });
  return equipmentFallback;
}

// Pin before downloading. The panel always sees one complete, validated index for this process.
async function equipmentRules(): Promise<EquipmentRules> {
  const pinned = await equipmentSession.snapshot();
  const rules = pinned?.data ?? await bundledEquipment();
  installEquipmentClassification(pinned?.manifest.object.sha256 ?? 'bundled', rules);
  return rules;
}

export async function loadEquipmentClassification(): Promise<void> {
  try {
    await equipmentRules();
  } catch (_) {
    hilog.warn(0x1357, 'ReferenceData', 'Equipment classification unavailable, keeping existing index');
  }
}

async function equipmentStatus(): Promise<SessionStatus> {
  const rules = await equipmentRules().catch(() => null);
  const pinned = await equipmentSession.snapshot();
  const active = await equipmentStore.snapshot();
  return {
    source: rules ? selectedSource(pinned, active) : '不可用', count: rules ? Object.keys(rules.equipmentGroups).length : 0,
    version: rules ? String(rules.version) : '',
    revision: active?.manifest.revision ?? 0,
    next: nextSource(pinned, active),
    meta: await equipmentStore.status(),
  };
}

async function readBundledDisplay(): Promise<EquipmentDisplayTable> {
  try {
    const raw = await getAppContext().resourceManager.getRawFileContent('data/equipment_groups.json');
    return validateEquipmentDisplay(JSON.parse(utf8(raw)) as EquipmentDisplayTable);
  } catch (_) {
    throw new Error('Bundled equipment display unavailable');
  }
}

function bundledDisplay(): Promise<EquipmentDisplayTable> {
  if (!displayFallback) displayFallback = readBundledDisplay().catch((error: Error) => {
    displayFallback = null;
    throw error;
  });
  return displayFallback;
}

// Use only local data. The display table is independent of the process-wide equipment rules.
export async function loadEquipmentGroups(): Promise<EquipmentGroups> {
  let active: Snapshot<EquipmentDisplayTable> | null = null;
  try {
    manager();
    active = await displayStore.snapshot();
  } catch (_) {
    hilog.warn(0x1357, 'ReferenceData', 'Equipment display cache unavailable');
  }
  try {
    const fallback = await bundledDisplay();
    return new EquipmentGroups(active?.data ?? fallback, fallback);
  } catch (_) {
    hilog.warn(0x1357, 'ReferenceData', 'Bundled equipment display unavailable');
    return new EquipmentGroups(active?.data, null);
  }
}

async function displayStatus(): Promise<SessionStatus> {
  const active = await displayStore.snapshot();
  const table = active?.data ?? await bundledDisplay().catch(() => null);
  return {
    source: table ? sessionSource(active) : '不可用', count: table?.groups.length ?? 0,
    version: table ? String(table.version) : '', next: '',
    revision: active?.manifest.revision ?? 0, meta: await displayStore.status(),
  };
}

async function readBundledAsw(): Promise<OpeningAswTable> {
  try {
    const raw = await getAppContext().resourceManager.getRawFileContent('data/opening_asw.json');
    return validateOpeningAsw(JSON.parse(utf8(raw)) as OpeningAswTable);
  } catch (_) {
    throw new Error('Bundled opening ASW table unavailable');
  }
}

function bundledAsw(): Promise<OpeningAswTable> {
  if (!aswFallback) aswFallback = readBundledAsw().catch((error: Error) => {
    aswFallback = null;
    throw error;
  });
  return aswFallback;
}

async function buildAswIndex(): Promise<OpeningAswIndex> {
  const pinned = await aswSession.snapshot();
  return new OpeningAswIndex(pinned?.data ?? await bundledAsw());
}

export function loadOpeningAsw(): Promise<OpeningAswIndex | null> {
  if (!aswIndex) aswIndex = buildAswIndex().catch(() => {
    aswIndex = null;
    hilog.warn(0x1357, 'ReferenceData', 'Opening ASW tags unavailable');
    return null;
  });
  return aswIndex;
}

async function openingAswStatus(): Promise<SessionStatus> {
  const pinned = await aswSession.snapshot();
  const active = await aswStore.snapshot();
  const table = pinned?.data ?? await bundledAsw().catch(() => null);
  return {
    source: table ? selectedSource(pinned, active) : '不可用', count: table ? openingAswShipCount(table) : 0,
    version: table ? String(table.version) : '', revision: active?.manifest.revision ?? 0,
    next: nextSource(pinned, active),
    meta: await aswStore.status(),
  };
}

// Synchronous detectors pin each source at startup. Reading the bundle and retrying a
// local failure never depends on the network or on another detector.
class StartupTable<T extends { version: number }> extends SessionPin<T> {
  private fallback: Promise<T> | null = null;
  private ready: Promise<boolean> | null = null;

  constructor(private file: string, private validate: (data: T) => T,
    private install: (data: T) => void, private count: (data: T) => number) { super(); }

  private async readBundled(): Promise<T> {
    try {
      const raw = await getAppContext().resourceManager.getRawFileContent('data/' + this.file);
      return this.validate(JSON.parse(utf8(raw)) as T);
    } catch (_) {
      throw new Error('Bundled reference table unavailable: ' + this.file);
    }
  }

  bundled(): Promise<T> {
    if (!this.fallback) this.fallback = this.readBundled().catch((error: Error) => {
      this.fallback = null;
      throw error;
    });
    return this.fallback;
  }

  private async prepare(): Promise<boolean> {
    const local = await this.snapshot();
    this.install(local?.data ?? await this.bundled());
    return true;
  }

  load(): Promise<boolean> {
    if (!this.ready) this.ready = this.prepare().catch(() => {
      this.ready = null;
      hilog.warn(0x1357, 'ReferenceData', 'Unavailable reference table %{public}s', this.file);
      return false;
    });
    return this.ready;
  }

  async status(store: ReferenceStore<T>): Promise<SessionStatus> {
    const pinned = await this.snapshot();
    const active = await store.snapshot();
    const table = pinned?.data ?? await this.bundled().catch(() => null);
    return {
      source: table ? selectedSource(pinned, active) : '不可用', count: table ? this.count(table) : 0,
      version: table ? String(table.version) : '', revision: active?.manifest.revision ?? 0,
      next: nextSource(pinned, active),
      meta: await store.status(),
    };
  }
}

const aaciShips = new StartupTable<AaciShipTable>('aaci_ships.json', validateAaciShips, installAaciShips, aaciShipCount);
const aaciParameters = new StartupTable<AaciParameterTable>('aaci_parameters.json',
  validateAaciParameters, installAaciParameters, table => table.types.length);

const specialAttacks = new StartupTable<SpecialAttackTable>('special_attacks.json',
  validateSpecialAttacks, installSpecialAttacks, table => Object.keys(table.flagships).length);

export function loadSpecialAttacks(): Promise<boolean> {
  return specialAttacks.load();
}

const losBranches = new StartupTable<LoSBranchTable>('los_branches.json',
  validateLoSBranches, installLoSBranches, table => table.branches.length);

export function loadLoSBranches(): Promise<boolean> {
  return losBranches.load();
}

const transportPoints = new StartupTable<TransportTable>('transport_points.json',
  validateTransportPoints, installTransportPoints, transportPointCount);

export function loadTransportPoints(): Promise<boolean> {
  return transportPoints.load();
}

const damageScenarios = new StartupTable<DamageScenarioTable>('damage_scenarios.json',
  validateDamageScenarios, installDamageScenarios, damageScenarioCount);

export function loadDamageScenarios(): Promise<boolean> {
  return damageScenarios.load();
}

const routeConfig = new StartupTable<RouteConfigTable>('route_config.json',
  validateRouteConfig, installRouteConfig, routeConfigCount);

export function loadRouteConfig(): Promise<boolean> {
  return routeConfig.load();
}

export function loadAaciShips(): Promise<boolean> {
  return aaciShips.load();
}

export function aaciDataReady(): boolean {
  return aaciShipsReady() && aaciParametersReady();
}

export async function loadAaciData(): Promise<boolean> {
  const ready = await Promise.all([loadAaciShips(), aaciParameters.load()]);
  return ready.every(ok => ok);
}

async function readBundledExpeditions(): Promise<ExpeditionTable> {
  const raw = await getAppContext().resourceManager.getRawFileContent('data/expedition_req.json');
  return validateExpeditions(JSON.parse(utf8(raw)) as ExpeditionTable);
}

export function bundledExpeditions(): Promise<ExpeditionTable> {
  if (!expeditionFallback) expeditionFallback = readBundledExpeditions().catch((error: Error) => {
    expeditionFallback = null;
    throw error;
  });
  return expeditionFallback;
}

export async function loadExpeditions(): Promise<ExpeditionTable> {
  const pinned = await expeditionSession.snapshot();
  return pinned?.data ?? await bundledExpeditions();
}

async function expeditionStatus(): Promise<SessionStatus> {
  const table = await loadExpeditions().catch(() => null);
  const pinned = await expeditionSession.snapshot();
  const active = await expeditionStore.snapshot();
  return {
    source: table ? selectedSource(pinned, active) : '不可用', count: table?.missions.length ?? 0,
    version: table ? String(table.version) : '',
    revision: active?.manifest.revision ?? 0,
    next: nextSource(pinned, active),
    meta: await expeditionStore.status(),
  };
}

async function readBundledRoutes(): Promise<RouteAtlas> {
  let raw: Uint8Array;
  try {
    raw = await getAppContext().resourceManager.getRawFileContent('data/routes.json');
  } catch (_) {
    throw new Error('Bundled route atlas unavailable');
  }
  return parseRouteAtlas(utf8(raw));
}

function bundledRoutes(): Promise<RouteAtlas> {
  if (!routeFallback) routeFallback = readBundledRoutes().catch((error: Error) => {
    routeFallback = null;
    throw error;
  });
  return routeFallback;
}

// A page keeps its atlas until closed. Subsequent page opens observe the latest verified version.
export async function loadRoutes(): Promise<RouteAtlas> {
  try {
    manager();
    const active = await routeStore.snapshot();
    if (active) return active.data;
  } catch (_) {
    hilog.warn(0x1357, 'ReferenceData', 'Route cache unavailable, using bundled atlas');
  }
  return bundledRoutes();
}

async function routeStatus(): Promise<SessionStatus> {
  const active = await routeStore.snapshot();
  const atlas = active?.data ?? await bundledRoutes().catch(() => null);
  return {
    source: atlas ? sessionSource(active) : '不可用', count: atlas?.maps.length ?? 0, version: atlas?.end ?? '', next: '',
    revision: active?.manifest.revision ?? 0, meta: await routeStore.status(),
  };
}

async function avatarStatus(): Promise<SessionStatus> {
  const active = await avatarStore.snapshot();
  return {
    source: !active && !hasBundledAvatars ? '舰名' : sessionSource(active),
    count: active?.data.images.reduce((sum, img) => sum + img.ids.length, 0) ?? 0,
    version: active ? String(active.data.version) : '', next: '', revision: active?.manifest.revision ?? 0,
    meta: await avatarStore.status(),
  };
}

export function clearAvatarCache(): Promise<void> {
  return perform('正在清理头像…', '清理头像缓存失败，请稍后重试。', async () => {
    manager();
    await avatarCache.clear();
    return hasBundledAvatars ? '已清理下载的头像，保留随包头像和资料索引。' : '已清理下载的头像，保留资料索引。';
  });
}

export async function referenceStatus(): Promise<ReferenceStatus> {
  const data = manager();
  const automatic = await autoUpdateEnabled();
  const local = await data.snapshot();
  const view = await loadRemodel().catch(() => null);
  return {
    automatic, revision: local?.manifest.revision ?? 0, source: view?.source ?? '不可用',
    count: view?.data.count ?? 0, date: view?.data.fetchedAt ?? '', expiresAt: local?.manifest.expiresAt ?? 0,
    meta: await data.status(), quests: await questStatus(), equipment: await equipmentStatus(),
    equipmentDisplay: await displayStatus(), expeditions: await expeditionStatus(), routes: await routeStatus(),
    openingAsw: await openingAswStatus(), aaciShips: await aaciShips.status(aaciStore),
    aaciParameters: await aaciParameters.status(parameterStore),
    specialAttacks: await specialAttacks.status(specialAttackStore),
    losBranches: await losBranches.status(losBranchStore),
    transportPoints: await transportPoints.status(transportStore),
    damageScenarios: await damageScenarios.status(damageScenarioStore),
    routeConfig: await routeConfig.status(routeConfigStore),
    avatars: await avatarStatus(), avatarUsage: await avatarCache.usage().catch(() => null),
  };
}

export function setReferenceAutoUpdate(enabled: boolean): Promise<void> {
  return perform('正在保存…', '未能保存自动更新设置，请重试。', async () => {
    await kvSet(autoUpdateKey(), enabled);
    if (store) avatarCache.allowDownloads(enabled);
    return enabled ? '已开启自动更新。' : '自动更新已关闭，仍可手动检查。';
  });
}

export function checkReferenceNow(): Promise<void> {
  return perform('正在检查更新…', '部分资料检查或验证失败，已保留对应的本地版本。请稍后重试。', async () => {
    const data = manager();
    const before = await data.snapshot();
    const oldRoutes = await routeStore.snapshot();
    const oldDisplay = await displayStore.snapshot();
    const oldAvatarDigest = avatarDigest;
    await refreshSources(data, true);
    const after = await data.snapshot();
    const skipped = (await data.status()).skippedRevision;
    const pending: string[] = [];
    if (await questSession.changed(questStore)) pending.push('任务资料');
    if (await equipmentSession.changed(equipmentStore)) pending.push('装备分类');
    if (await aswSession.changed(aswStore)) pending.push('先制反潜名单');
    if (await aaciShips.changed(aaciStore)) pending.push('对空 CI 名单');
    if (await aaciParameters.changed(parameterStore)) pending.push('对空 CI 参数');
    if (await specialAttacks.changed(specialAttackStore)) pending.push('特殊攻击编成');
    if (await losBranches.changed(losBranchStore)) pending.push('索敌分歧');
    if (await transportPoints.changed(transportStore)) pending.push('运输量 TP');
    if (await damageScenarios.changed(damageScenarioStore)) pending.push('战斗场景');
    if (await routeConfig.changed(routeConfigStore)) pending.push('航线配置');
    if (await expeditionSession.changed(expeditionStore)) pending.push('远征条件');
    const newRoutes = await routeStore.snapshot();
    const routeMessage = newRoutes?.manifest.object.sha256 !== oldRoutes?.manifest.object.sha256 ||
      newRoutes?.manifest.airFactors?.sha256 !== oldRoutes?.manifest.airFactors?.sha256 ?
      '航线资料已更新，重新打开航线页生效。' : '';
    const display = await displayStore.snapshot();
    const displayMessage = display?.manifest.object.sha256 !== oldDisplay?.manifest.object.sha256 ?
      '装备显示分组已更新，重新打开装备或改修页生效。' : '';
    const updated = routeMessage + displayMessage + (avatarDigest !== oldAvatarDigest ? '头像索引已更新。' : '');
    if (pending.length) return updated + pending.join('、') + '将在完全退出应用后重新启动时切换。';
    if (updated) return updated;
    if (skipped) return '已跳过 r' + skipped + '，没有更新的版本。';
    if (sameContent(before, after)) return '已是最新版本。';
    return '已更新至 ' + referenceChannel().label + ' r' + after?.manifest.revision + '，重新打开改修页生效。';
  });
}

export function rollbackReference(from: number, to: number, group: GroupName = 'remodel'): Promise<void> {
  return perform('正在切换资料…', '回退失败，已保留当前资料。', async () => {
    if (group === 'avatars') {
      await avatarStore.rollback(from, to);
      await syncAvatars();
      return '已切换头像来源。';
    }
    if (group === 'routes') {
      if (!to) await bundledRoutes();
      await routeStore.rollback(from, to);
      return '已切换航线资料，重新打开航线页生效。';
    }
    if (group === 'expeditions') {
      if (!to) await bundledExpeditions();
      await expeditionStore.rollback(from, to);
      return '已切换远征条件，重新启动应用后生效。';
    }
    if (group === 'aaciParameters') {
      if (!to) await aaciParameters.bundled();
      await parameterStore.rollback(from, to);
      return '已切换对空 CI 参数，重新启动应用后生效。';
    }
    if (group === 'specialAttacks') {
      if (!to) await specialAttacks.bundled();
      await specialAttackStore.rollback(from, to);
      return '已切换特殊攻击编成，重新启动应用后生效。';
    }
    if (group === 'losBranches') {
      if (!to) await losBranches.bundled();
      await losBranchStore.rollback(from, to);
      return '已切换索敌分歧，重新启动应用后生效。';
    }
    if (group === 'transportPoints') {
      if (!to) await transportPoints.bundled();
      await transportStore.rollback(from, to);
      return '已切换运输量 TP，重新启动应用后生效。';
    }
    if (group === 'damageScenarios') {
      if (!to) await damageScenarios.bundled();
      await damageScenarioStore.rollback(from, to);
      return '已切换战斗场景，重新启动应用后生效。';
    }
    if (group === 'routeConfig') {
      if (!to) await routeConfig.bundled();
      await routeConfigStore.rollback(from, to);
      return '已切换航线配置，重新启动应用后生效。';
    }
    if (group === 'aaciShips') {
      if (!to) await aaciShips.bundled();
      await aaciStore.rollback(from, to);
      return '已切换对空 CI 名单，重新启动应用后生效。';
    }
    if (group === 'openingAsw') {
      if (!to) await bundledAsw();
      await aswStore.rollback(from, to);
      return '已切换先制反潜名单，重新启动应用后生效。';
    }
    if (group === 'equipmentDisplay') {
      if (!to) await bundledDisplay();
      await displayStore.rollback(from, to);
      return '已切换装备显示分组，重新打开装备或改修页生效。';
    }
    if (group === 'equipment') {
      if (!to) await bundledEquipment();
      await equipmentStore.rollback(from, to);
      return '已切换装备分类，重新启动应用后生效。';
    }
    if (group === 'quests') {
      if (!to) await bundledQuests();
      await questStore.rollback(from, to);
      return '已切换任务资料，重新启动应用后生效。';
    }
    if (!to) await bundledTable();
    await manager().rollback(from, to);
    return '已回退，重新打开改修页生效。';
  });
}

export function resumeReference(revision: number, group: GroupName = 'remodel'): Promise<void> {
  return perform('正在验证资料…', '无法恢复此版本，请重新检查更新。', async () => {
    if (group === 'avatars') {
      await avatarStore.resume(revision);
      await syncAvatars();
      return '已恢复头像索引。';
    }
    if (group === 'routes') {
      await routeStore.resume(revision);
      return '已恢复航线资料，重新打开航线页生效。';
    }
    if (group === 'expeditions') {
      await expeditionStore.resume(revision);
      return '已恢复远征条件，重新启动应用后生效。';
    }
    if (group === 'aaciParameters') {
      await parameterStore.resume(revision);
      return '已恢复对空 CI 参数，重新启动应用后生效。';
    }
    if (group === 'specialAttacks') {
      await specialAttackStore.resume(revision);
      return '已恢复特殊攻击编成，重新启动应用后生效。';
    }
    if (group === 'losBranches') {
      await losBranchStore.resume(revision);
      return '已恢复索敌分歧，重新启动应用后生效。';
    }
    if (group === 'transportPoints') {
      await transportStore.resume(revision);
      return '已恢复运输量 TP，重新启动应用后生效。';
    }
    if (group === 'damageScenarios') {
      await damageScenarioStore.resume(revision);
      return '已恢复战斗场景，重新启动应用后生效。';
    }
    if (group === 'routeConfig') {
      await routeConfigStore.resume(revision);
      return '已恢复航线配置，重新启动应用后生效。';
    }
    if (group === 'aaciShips') {
      await aaciStore.resume(revision);
      return '已恢复对空 CI 名单，重新启动应用后生效。';
    }
    if (group === 'openingAsw') {
      await aswStore.resume(revision);
      return '已恢复先制反潜名单，重新启动应用后生效。';
    }
    if (group === 'equipmentDisplay') {
      await displayStore.resume(revision);
      return '已恢复装备显示分组，重新打开装备或改修页生效。';
    }
    if (group === 'equipment') {
      await equipmentStore.resume(revision);
      return '已恢复装备分类，重新启动应用后生效。';
    }
    if (group === 'quests') {
      await questStore.resume(revision);
      return '已恢复任务资料，重新启动应用后生效。';
    }
    await manager().resume(revision);
    return '已恢复 ' + referenceChannel().label + ' r' + revision + '，重新打开改修页生效。';
  });
}

export async function loadRemodel(): Promise<RemodelView> {
  let local: Snapshot<ImprovementFile> | null = null;
  try {
    local = await manager().snapshot();
  } catch (_) {
    // A missing bundle version must not prevent offline use of the packaged data.
  }
  if (local) {
    let source = referenceChannel().label + ' r' + local.manifest.revision;
    if (local.previous) source += ' · 回退';
    if (local.manifest.expiresAt <= Date.now()) source += ' · 已过期';
    return { data: local.data, source };
  }
  return { data: await bundledTable(), source: '随包' };
}
