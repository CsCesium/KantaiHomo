import { bundleManager } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { ImprovementFile, parseRemodel } from '../../domain/models/remodel';
import { getAppContext } from '../../infra/appContext';
import { utf8 } from '../../infra/referenceData';
import { kvGetBool, kvSet } from '../../infra/storage/kv';
import { QuestTables, validateQuestTables } from '../quests/tables';
import { QuestStore, refreshAll, RemodelStore, Snapshot, StoreStatus } from './store';

let store: RemodelStore | null = null;
let questStore: QuestStore;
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
  revision: number;
  source: string;
  count: number;
  date: string;
  expiresAt: number;
  meta: StoreStatus;
}

export interface QuestStatus {
  source: string;
  count: number;
  formations: number;
  version: string;
  revision: number;
  next: string;
  meta: StoreStatus;
}

function manager(): RemodelStore {
  if (!store) {
    const info = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
    store = new RemodelStore(getAppContext().filesDir, info.versionCode);
    questStore = new QuestStore(getAppContext().filesDir, info.versionCode);
    // Pin the disk snapshot before any download, even if the first quest API arrives much later.
    session = questStore.snapshot();
  }
  return store;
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
      if (await kvGetBool(AUTO_UPDATE, true)) await refreshAll(data, questStore);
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

function questSource(snapshot: Snapshot<QuestTables> | null): string {
  if (!snapshot) return '随包';
  return 'Beta r' + snapshot.manifest.revision + (snapshot.previous ? ' · 回退' : '') +
    (snapshot.manifest.expiresAt <= Date.now() ? ' · 已过期' : '');
}

async function questStatus(): Promise<QuestStatus> {
  const tables = await loadQuestTables();
  const pinned = await session;
  const active = await questStore.snapshot();
  return {
    source: questSource(pinned), count: tables.goals.quests.length, version: tables.goals.version,
    formations: tables.formations.length, revision: active?.manifest.revision ?? 0,
    next: active?.manifest.revision === pinned?.manifest.revision ? '' : questSource(active),
    meta: await questStore.status(),
  };
}

export async function referenceStatus(): Promise<ReferenceStatus> {
  const data = manager();
  const automatic = await kvGetBool(AUTO_UPDATE, true);
  const local = await data.snapshot();
  const view = await loadRemodel();
  return {
    automatic, revision: local?.manifest.revision ?? 0, source: view.source,
    count: view.data.count, date: view.data.fetchedAt, expiresAt: local?.manifest.expiresAt ?? 0,
    meta: await data.status(), quests: await questStatus(),
  };
}

export function setReferenceAutoUpdate(enabled: boolean): Promise<void> {
  return perform('正在保存…', '未能保存自动更新设置，请重试。', async () => {
    await kvSet(AUTO_UPDATE, enabled);
    return enabled ? '已开启自动更新。' : '自动更新已关闭，仍可手动检查。';
  });
}

export function checkReferenceNow(): Promise<void> {
  return perform('正在检查更新…', '部分资料检查或验证失败，已保留对应的本地版本。请稍后重试。', async () => {
    const data = manager();
    const before = await data.snapshot();
    await refreshAll(data, questStore, true);
    const after = await data.snapshot();
    const skipped = (await data.status()).skippedRevision;
    const quest = await questStatus();
    if (quest.next) return '任务资料将在完全退出应用后重新启动时切换。';
    if (skipped) return '已跳过 r' + skipped + '，没有更新的版本。';
    if (before?.manifest.revision === after?.manifest.revision) return '已是最新版本。';
    return '已更新至 Beta r' + after?.manifest.revision + '，重新打开改修页生效。';
  });
}

export function rollbackReference(from: number, to: number, quests: boolean = false): Promise<void> {
  return perform('正在切换资料…', '回退失败，已保留当前资料。', async () => {
    if (quests) {
      if (!to) await bundledQuests();
      await questStore.rollback(from, to);
      return '已切换任务资料，重新启动应用后生效。';
    }
    if (!to) await bundledTable();
    await manager().rollback(from, to);
    return '已回退，重新打开改修页生效。';
  });
}

export function resumeReference(revision: number, quests: boolean = false): Promise<void> {
  return perform('正在验证资料…', '无法恢复此版本，请重新检查更新。', async () => {
    if (quests) {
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
