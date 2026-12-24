import { bundleManager } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { ImprovementFile, parseRemodel } from '../../domain/models/remodel';
import { getAppContext } from '../../infra/appContext';
import { utf8 } from '../../infra/referenceData';
import { kvGetBool, kvSet } from '../../infra/storage/kv';
import { QuestTables, validateQuestTables } from '../quests/tables';
import { bundledEquipmentRules, EquipmentRules } from '../panel/equipmentRules';
import { installEquipmentClassification } from '../panel/equipmentClassification';
import { ExpeditionTable, validateExpeditions } from '../expedition/expeditionRules';
import type { RouteAtlas } from '../routePrediction/model';
import { GroupName, parseRouteAtlas } from './manifest';
import { AvatarCache, AvatarUsage } from './avatarCache';
import { hasBundledAvatars } from '../game/shipAvatar';
import { AvatarIndexStore, EquipmentStore, ExpeditionStore, QuestStore, refreshAll, RemodelStore, RouteStore,
  Snapshot, StoreStatus } from './store';

let store: RemodelStore | null = null;
let questStore: QuestStore;
let equipmentStore: EquipmentStore;
let expeditionStore: ExpeditionStore;
let routeStore: RouteStore;
let avatarStore: AvatarIndexStore;
let avatarCache: AvatarCache;
let avatarDigest = '';
let routeFallback: Promise<RouteAtlas> | null = null;
let expeditionSession: Promise<Snapshot<ExpeditionTable> | null>;
let expeditionFallback: Promise<ExpeditionTable> | null = null;
let equipmentSession: Promise<Snapshot<EquipmentRules> | null>;
let equipmentFallback: Promise<EquipmentRules> | null = null;
let session: Promise<Snapshot<QuestTables> | null>;
let bundled: Promise<QuestTables> | null = null;
const AUTO_UPDATE = 'referenceData.beta.autoUpdate';
const listeners = new Set<() => void>();
let activity = '';
let failed = false;
let feedback = '';

export interface ReferenceStatus {
  automatic: boolean;
  quests: QuestStatus;
  equipment: SessionStatus;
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
    expeditionStore = new ExpeditionStore(getAppContext().filesDir, info.versionCode);
    routeStore = new RouteStore(getAppContext().filesDir, info.versionCode);
    avatarStore = new AvatarIndexStore(getAppContext().filesDir, info.versionCode);
    avatarCache = new AvatarCache(getAppContext().filesDir, readBundledAvatar);
    void syncAvatars().catch(() => {});
    // Pin the disk snapshot before any download, even if the first quest API arrives much later.
    session = questStore.snapshot();
    equipmentSession = equipmentStore.snapshot();
    expeditionSession = expeditionStore.snapshot();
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
  const automatic = await kvGetBool(AUTO_UPDATE, true);
  avatarCache.allowDownloads(automatic);
  if (!automatic && !force) return;
  try {
    await refreshAll([data, questStore, equipmentStore, expeditionStore, routeStore, avatarStore], force);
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
  manager();
  const pinned = await session;
  return pinned?.data ?? await bundledQuests();
}

function sessionSource<T>(snapshot: Snapshot<T> | null): string {
  if (!snapshot) return '随包';
  return 'Beta r' + snapshot.manifest.revision + (snapshot.previous ? ' · 回退' : '') +
    (snapshot.manifest.expiresAt <= Date.now() ? ' · 已过期' : '');
}

async function questStatus(): Promise<QuestStatus> {
  const tables = await loadQuestTables();
  const pinned = await session;
  const active = await questStore.snapshot();
  return {
    source: sessionSource(pinned), count: tables.goals.quests.length, version: tables.goals.version,
    formations: tables.formations.length, revision: active?.manifest.revision ?? 0,
    next: active?.manifest.revision === pinned?.manifest.revision ? '' : sessionSource(active),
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
  const pinned = await equipmentSession;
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
  const rules = await equipmentRules();
  const pinned = await equipmentSession;
  const active = await equipmentStore.snapshot();
  return {
    source: sessionSource(pinned), count: Object.keys(rules.equipmentGroups).length, version: String(rules.version),
    revision: active?.manifest.revision ?? 0,
    next: active?.manifest.revision === pinned?.manifest.revision ? '' : sessionSource(active),
    meta: await equipmentStore.status(),
  };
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
  manager();
  const pinned = await expeditionSession;
  return pinned?.data ?? await bundledExpeditions();
}

async function expeditionStatus(): Promise<SessionStatus> {
  const table = await loadExpeditions();
  const pinned = await expeditionSession;
  const active = await expeditionStore.snapshot();
  return {
    source: sessionSource(pinned), count: table.missions.length, version: String(table.version),
    revision: active?.manifest.revision ?? 0,
    next: active?.manifest.revision === pinned?.manifest.revision ? '' : sessionSource(active),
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
  const atlas = active?.data ?? await bundledRoutes();
  return {
    source: sessionSource(active), count: atlas.maps.length, version: atlas.end, next: '',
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
  const automatic = await kvGetBool(AUTO_UPDATE, true);
  const local = await data.snapshot();
  const view = await loadRemodel();
  return {
    automatic, revision: local?.manifest.revision ?? 0, source: view.source,
    count: view.data.count, date: view.data.fetchedAt, expiresAt: local?.manifest.expiresAt ?? 0,
    meta: await data.status(), quests: await questStatus(), equipment: await equipmentStatus(),
    expeditions: await expeditionStatus(), routes: await routeStatus(),
    avatars: await avatarStatus(), avatarUsage: await avatarCache.usage().catch(() => null),
  };
}

export function setReferenceAutoUpdate(enabled: boolean): Promise<void> {
  return perform('正在保存…', '未能保存自动更新设置，请重试。', async () => {
    await kvSet(AUTO_UPDATE, enabled);
    if (store) avatarCache.allowDownloads(enabled);
    return enabled ? '已开启自动更新。' : '自动更新已关闭，仍可手动检查。';
  });
}

export function checkReferenceNow(): Promise<void> {
  return perform('正在检查更新…', '部分资料检查或验证失败，已保留对应的本地版本。请稍后重试。', async () => {
    const data = manager();
    const before = await data.snapshot();
    const oldRoutes = await routeStore.snapshot();
    const oldAvatarDigest = avatarDigest;
    await refreshSources(data, true);
    const after = await data.snapshot();
    const skipped = (await data.status()).skippedRevision;
    const pending: string[] = [];
    if ((await questStatus()).next) pending.push('任务资料');
    if ((await equipmentStatus()).next) pending.push('装备分类');
    if ((await expeditionStatus()).next) pending.push('远征条件');
    const newRoutes = await routeStore.snapshot();
    const routeMessage = newRoutes?.manifest.object.sha256 !== oldRoutes?.manifest.object.sha256 ?
      '航线资料已更新，重新打开航线页生效。' : '';
    const updated = routeMessage + (avatarDigest !== oldAvatarDigest ? '头像索引已更新。' : '');
    if (pending.length) return updated + pending.join('、') + '将在完全退出应用后重新启动时切换。';
    if (updated) return updated;
    if (skipped) return '已跳过 r' + skipped + '，没有更新的版本。';
    if (before?.manifest.revision === after?.manifest.revision) return '已是最新版本。';
    return '已更新至 Beta r' + after?.manifest.revision + '，重新打开改修页生效。';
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
    if (group === 'equipment') {
      await equipmentStore.resume(revision);
      return '已恢复装备分类，重新启动应用后生效。';
    }
    if (group === 'quests') {
      await questStore.resume(revision);
      return '已恢复任务资料，重新启动应用后生效。';
    }
    await manager().resume(revision);
    return '已恢复 Beta r' + revision + '，重新打开改修页生效。';
  });
}

export async function loadRemodel(): Promise<RemodelView> {
  const local = await store?.snapshot();
  if (local) {
    let source = 'Beta r' + local.manifest.revision;
    if (local.previous) source += ' · 回退';
    if (local.manifest.expiresAt <= Date.now()) source += ' · 已过期';
    return { data: local.data, source };
  }
  return { data: await bundledTable(), source: '随包' };
}
