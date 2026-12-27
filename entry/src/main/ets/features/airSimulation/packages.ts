import type { RouteMap, EnemyEncounterScope } from '../routePrediction/model';
import type { RouteManifest, RouteMapDescriptor } from '../routePrediction/events/model';
import { parseRouteManifest, resolveRouteStage } from '../routePrediction/events/manifest';
import { go, split } from '../routePrediction/decision';
import type { RouteRule } from '../routePrediction/predict';
import type { MapGaugeSnapshot } from '../state/type';
import type { Catalog } from './model';
import { checkCatalog, checkEncounterScopes, SCOPE_FIELDS } from './catalog';

/** No file names are opened, and no code or module name is evaluated. */
export interface BranchRule {
  at: string;
  stage?: number;
  minSpeed?: number;
  minRadar?: number;
  minLos?: number;
  coefficient?: number;
  via?: string;
  to: string;
  alternate?: string;
  percent?: number;
}
export interface Bundle {
  revision: number;
  minEngine: number;
  manifest: RouteManifest;
  graphs: Record<string, RouteMap>;
  catalog: Catalog;
  rules: Record<string, BranchRule[]>;
  names: Record<string, string>;
}
export interface Envelope {
  payload: string;
  signature: string;
}
export interface UpdatePorts {
  pull: (revision: number) => Promise<Envelope | null>;
  verify: (payload: string, signature: string) => Promise<boolean>;
  read: () => Promise<Envelope[]>;
  /** Persist both versions atomically. The first entry is the newest. */
  commit: (versions: Envelope[]) => Promise<void>;
}

function validateScope(scope: EnemyEncounterScope, map: RouteMap, nodeId: string, stages: number): void {
  const allowed: readonly string[] = SCOPE_FIELDS;
  if (
    !scope ||
    typeof scope !== 'object' ||
    Array.isArray(scope) ||
    Object.keys(scope).some((k) => !allowed.includes(k)) ||
    Object.values(scope).some((a) => !Array.isArray(a) || !a.length) ||
    scope.difficulties?.some((d) => !['甲', '乙', '丙', '丁'].includes(d)) ||
    scope.phases?.some((p) => !['前哨', '斩杀', '通关后'].includes(p)) ||
    scope.hqBands?.some((h) => !['120', '100-119', '1-99'].includes(h)) ||
    scope.stages?.some((v) => !Number.isInteger(v) || v < 1 || v > stages) ||
    scope.incomingEdges?.some((i) => !map.edges.some((e) => e.to === nodeId && e.id === i))
  ) {
    throw Error(nodeId + ' 编成筛选条件无效');
  }
}

// Bound path enumeration before running the prediction engine on a new topology.
function validatePaths(map: RouteMap, ids: Set<string>): void {
  const counts = new Map<string, number>();
  const visiting = new Set<string>();
  function paths(id: string): number {
    if (visiting.has(id)) throw Error('地图存在环路');
    const cached = counts.get(id);
    if (cached !== undefined) return cached;
    visiting.add(id);
    let count = 0;
    for (const edge of map.edges) {
      if (edge.from !== id) continue;
      count += paths(edge.to);
      if (count > 4096) throw Error('地图路径过多');
    }
    visiting.delete(id);
    counts.set(id, count || 1);
    return count || 1;
  }
  paths('');
  for (const id of ids) if (!counts.has(id)) throw Error('不可到达的节点 ' + id);
}

function validateGraph(map: RouteMap, desc: RouteMapDescriptor, rules: BranchRule[]): void {
  if (
    map.id !== desc.mapId ||
    !/^\d{1,3}-\d{1,2}$/.test(map.id) ||
    !Array.isArray(map.nodes) ||
    !map.nodes.length ||
    map.nodes.length > 200 ||
    !Array.isArray(map.edges) ||
    map.edges.length > 600 ||
    !Array.isArray(map.breakpoints) ||
    map.breakpoints.some((v, i) => !Number.isInteger(v) || v <= 0 || (i > 0 && v <= map.breakpoints[i - 1]))
  )
    throw Error('地图或阶段无效');
  const [area, no] = map.id.split('-').map(Number);
  if (
    (desc.area !== undefined && area !== desc.area) ||
    (desc.no !== undefined && no !== desc.no) ||
    (desc.difficulty !== undefined && !['甲', '乙', '丙', '丁'].includes(desc.difficulty)) ||
    desc.stages.length !== map.breakpoints.length + 1 ||
    desc.stages.some((stage, i) => stage.breakpoint !== undefined && stage.breakpoint !== map.breakpoints[i])
  )
    throw Error('地图标识或阶段与图结构不符');
  const ids = new Set<string>();
  for (const n of map.nodes) {
    if (
      typeof n.id !== 'string' ||
      !/^[a-zA-Z0-9]{1,8}$/.test(n.id) ||
      ids.has(n.id) ||
      !Number.isFinite(n.x) ||
      !Number.isFinite(n.y) ||
      !Number.isInteger(n.type) ||
      !Array.isArray(n.enemies)
    )
      throw Error('节点无效');
    ids.add(n.id);
    for (const row of n.enemies) {
      if (
        !Number.isSafeInteger(row.count) ||
        row.count <= 0 ||
        !Number.isInteger(row.formation) ||
        row.formation <= 0 ||
        !Array.isArray(row.main) ||
        !Array.isArray(row.escort) ||
        !row.main.length ||
        row.main.length > 7 ||
        row.escort.length > 7 ||
        row.main.concat(row.escort).some((id) => !Number.isInteger(id) || id <= 0)
      )
        throw Error('敌方编成无效');
      if (row.scope !== undefined) validateScope(row.scope, map, n.id, desc.stages.length);
    }
    checkEncounterScopes(n.enemies);
  }
  const edges = new Set<number>();
  for (const edge of map.edges) {
    if (
      (edge.from !== '' && !ids.has(edge.from)) ||
      !ids.has(edge.to) ||
      edges.has(edge.id) ||
      !Number.isInteger(edge.id) ||
      edge.id < 0 ||
      edge.from === edge.to
    )
      throw Error('连接无效');
    edges.add(edge.id);
  }
  validatePaths(map, ids);
  if (!desc.origins.every((id) => map.edges.some((e) => e.from === '' && e.to === id))) throw Error('起点不存在');
  if (
    !['manual', 'conditions', 'regular'].includes(desc.ruleModule) ||
    (desc.ruleModule === 'regular' && desc.family !== 'regular')
  )
    throw Error('未支持的带路机制');
  if (desc.ruleModule === 'conditions' && (!Array.isArray(rules) || !rules.length)) throw Error('带路配置缺失');
  for (const r of rules ?? []) {
    const edge = (to: string) => map.edges.some((e) => e.from === r.at && e.to === to);
    if (
      (r.stage !== undefined && (!Number.isInteger(r.stage) || r.stage < 1 || r.stage > desc.stages.length)) ||
      (r.via !== undefined && !ids.has(r.via)) ||
      (r.minLos !== undefined && !Number.isFinite(r.minLos)) ||
      (r.minRadar !== undefined && (!Number.isInteger(r.minRadar) || r.minRadar < 0)) ||
      (r.minSpeed !== undefined && !Number.isFinite(r.minSpeed)) ||
      Object.keys(r).some(
        (k) =>
          ![
            'at',
            'stage',
            'minSpeed',
            'minRadar',
            'minLos',
            'coefficient',
            'via',
            'to',
            'alternate',
            'percent',
          ].includes(k)
      ) ||
      !edge(r.to) ||
      (r.alternate !== undefined &&
        (!edge(r.alternate) || !Number.isInteger(r.percent) || r.percent! < 0 || r.percent! > 100)) ||
      (r.coefficient !== undefined && ![1, 2, 3, 4].includes(r.coefficient))
    ) {
      throw Error('分歧配置无效');
    }
  }
}
export function decodeBundle(payload: string): Bundle {
  const raw = JSON.parse(payload) as Bundle;
  if (!Number.isSafeInteger(raw.revision) || raw.revision <= 0 || raw.minEngine !== 1) throw Error('引擎不兼容');
  raw.manifest = parseRouteManifest(raw.manifest);
  checkCatalog(raw.catalog);
  if (
    !raw.manifest.maps.length ||
    !raw.graphs ||
    !raw.names ||
    !raw.rules ||
    typeof raw.names !== 'object' ||
    Array.isArray(raw.names) ||
    Object.values(raw.names).some((name) => typeof name !== 'string')
  )
    throw Error('缺少地图数据');
  for (const desc of raw.manifest.maps)
    validateGraph(raw.graphs[desc.topologyFile], desc, raw.rules[desc.topologyFile]);
  return raw;
}

export function conditions(rules: BranchRule[]): RouteRule {
  return (id, fleet, path, stage) => {
    const r = rules.find(
      (t) =>
        t.at === id &&
        (!t.stage || t.stage === stage) &&
        (!t.via || path.includes(t.via)) &&
        fleet.speed >= (t.minSpeed ?? 0) &&
        (!fleet.equipmentReady || fleet.radar >= (t.minRadar ?? 0)) &&
        (t.minLos === undefined || fleet.scores[(t.coefficient ?? 1) - 1] >= t.minLos)
    );
    // An unresolved radar check cannot fall through to a later default rule.
    if (!r || (r.minRadar && !fleet.equipmentReady)) return undefined;
    return r.alternate ? split(r.to, r.percent!, r.alternate, '数据包分歧') : go(r.to, '数据包带路条件');
  };
}
export function packageStage(desc: RouteMapDescriptor, gauge?: MapGaugeSnapshot, manual?: string): number {
  return (
    desc.stages.indexOf(
      resolveRouteStage(desc, { stageId: manual, gaugeNum: gauge?.gaugeNum, cleared: gauge?.cleared })
    ) + 1
  );
}

/** Keep last known good bytes. Subscribers take immutable snapshots per simulation. */
export class PackageStore {
  current?: Bundle;
  message = '使用内置数据';
  private retained?: Envelope;
  private lastCheck = 0;
  private busy?: Promise<void>;
  constructor(private ports: UpdatePorts) {}

  private async validate(e: Envelope): Promise<Bundle> {
    if (!e.signature || !e.payload || !(await this.ports.verify(e.payload, e.signature))) throw Error('签名无效');
    return decodeBundle(e.payload);
  }
  async restore(): Promise<void> {
    try {
      for (const e of (await this.ports.read()).slice(0, 2)) {
        try {
          const pack = await this.validate(e);
          if (!this.current || this.current.revision < pack.revision) {
            this.current = pack;
            this.retained = e;
            this.message = '本地包 v' + pack.revision;
          }
          return;
        } catch (_) {
          this.message = '缓存无效，回退内置数据';
        }
      }
    } catch (_) {
      this.message = '读取失败，使用内置数据';
    }
  }
  check(manual = false, now = Date.now()): Promise<void> {
    if (this.busy) return this.busy;
    if (!manual && this.lastCheck && now - this.lastCheck < 6 * 3600000) return Promise.resolve();
    this.lastCheck = now;
    this.busy = this.refresh().finally(() => {
      this.busy = undefined;
    });
    return this.busy;
  }
  private async refresh(): Promise<void> {
    try {
      const e = await this.ports.pull(this.current?.revision ?? 0);
      if (!e) {
        this.message = '已是最新版本';
        return;
      }
      const next = await this.validate(e);
      if (next.revision <= (this.current?.revision ?? 0)) throw Error('数据版本未递增');
      await this.ports.commit(this.retained ? [e, this.retained] : [e]);
      this.retained = e;
      this.current = next;
      this.message = '数据包 v' + next.revision + ' 已就绪';
    } catch (e) {
      this.message = '更新失败，沿用原数据 · ' + (e as Error).message;
    }
  }
}

// Owner integration seam. Until configured there is no network request or trust root.
let installed: PackageStore | undefined;
export function installPackageStore(store: PackageStore): void {
  installed = store;
}
export function airPackages(): PackageStore | undefined {
  return installed;
}
