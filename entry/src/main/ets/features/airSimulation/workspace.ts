import type { GameState } from '../state/type';
import { isFullStrikingForce } from '../state/strikingForce';
import type { Prediction, RouteMap, SortiePath } from '../routePrediction/model';
import { predictRoute, stageChoices } from '../routePrediction/predict';
import { stageFor, probabilityText } from '../routePrediction/display';
import { connected, manualChoices, nextStops, selectRoute, highlight } from './routing';
import {
  Draft,
  restore,
  baseKey,
  Position,
  positions,
  inventory,
  effective,
  gearName,
  move,
  reconcile,
  reconcileAssignment,
} from './inventory';
import { Setup, snapshot } from './snapshot';
import type { Catalog, Plan } from './model';
import { prepare, BATTLE_KINDS, defaultFormation } from './catalog';
import { Pair, Runner, Batch } from './runner';
import { Bundle, conditions, packageStage } from './packages';
import type { RouteMapDescriptor } from '../routePrediction/events/model';
import { probability } from './engine';

export interface Lane {
  path: string[];
  plan?: Plan;
  results?: Pair;
  notice: string;
  problem: string;
  prediction: Prediction;
  radii: Record<string, number>;
  info: string;
}
function lane(path: string[] = []): Lane {
  return { path, notice: '', problem: '', radii: {}, info: '', prediction: { nodes: [], edges: [], paths: [] } };
}
export interface BaseView {
  id: number;
  title: string;
  active: boolean;
  targets: string[];
}
export interface RouteChoice {
  title: string;
  path: SortiePath;
}
export interface FleetChoice {
  title: string;
  decks: number[];
}
export interface View {
  map: RouteMap;
  chart: Prediction;
  reference: Lane;
  virtual: Lane;
  selected: Lane;
  bases: BaseView[];
  routes: RouteChoice[];
  fleets: FleetChoice[];
  slots: Position[];
  changes: string[];
  conflicts: string[];
  next: string[];
  battles: string[];
  targets: string[];
  labels: string[];
  formations: number[];
  packageNames: string[];
  stageNames: string[];
}

export function rate(pair: Pair | undefined, at: number, threshold: number, high: boolean): string {
  if (!pair || at < 0) return '—';
  const phase = (high ? pair.maximum : pair.history).nodes[at]?.phases[0];
  if (!phase) return '—';
  const p = probability(phase, threshold);
  return p === undefined ? '无空战' : probabilityText(p);
}

export function summary(lane: Lane, threshold: number): string {
  const plan = lane.plan;
  if (lane.problem) return lane.problem;
  if (!plan) return '请选择航线';
  const boss = plan.battles.findIndex((b) => b.type === 5);
  if (boss < 0) return plan.blocked ? '资料或配置不完整' : '未到达 Boss';
  return (
    plan.battles[boss].id +
    ' · ' +
    rate(lane.results, boss, threshold, false) +
    ' / ' +
    rate(lane.results, boss, threshold, true)
  );
}

export function difference(real: Lane, draft: Lane, threshold: number): string {
  if (!real.results || !draft.results || !real.plan || !draft.plan || real.problem || draft.problem) return '';
  const a = real.plan.battles.findIndex((b) => b.type === 5);
  const b = draft.plan.battles.findIndex((b) => b.type === 5);
  if (a < 0 || b < 0 || real.plan.battles[a].id !== draft.plan.battles[b].id) return '';
  const changes: string[] = [];
  for (const high of [false, true]) {
    const before = high ? real.results.maximum : real.results.history;
    const after = high ? draft.results.maximum : draft.results.history;
    if (before.trials !== after.trials) return '';
    const base = probability(before.nodes[a].phases[0], threshold);
    const value = probability(after.nodes[b].phases[0], threshold);
    if (base === undefined || value === undefined) return '';
    const points = Math.round((value - base) * 10000) / 100;
    changes.push((points > 0 ? '+' : '') + points);
  }
  return '草稿达标率变化（百分点）  ' + changes.join(' / ');
}

export class AirWorkspace {
  private runners: Runner[];
  private choices = new Map<string, string>();
  private regular: RouteMap;
  private regularStage: number;
  private rules?: RouteMapDescriptor;
  private library?: Bundle;
  private original: Catalog;
  private formations: Record<string, number> = {};
  private fleetChoices: FleetChoice[] = [];
  private real = lane();
  private edited = lane();
  private state: Readonly<GameState>;
  private persist: (draft: Draft) => void;
  private emit: () => void;
  private slots: Position[] = [];
  private conflicts: string[] = [];
  private pinned = false;
  private manualPhase = false;
  private followDifficulty = true;
  private closed = false;
  map: RouteMap;
  stage: number;
  phase = '';
  index = 0;
  deckIndex = 0;
  catalog: Catalog;
  draft: Draft;
  manual = false;
  virtual = false;
  upper = false;
  full = true;
  names: Record<string, string>;

  constructor(
    state: Readonly<GameState>,
    map: RouteMap,
    stage: number,
    names: Record<string, string>,
    catalog: Catalog,
    draft: Draft,
    executor: Batch,
    emit: () => void,
    persist: (draft: Draft) => void,
    library?: Bundle
  ) {
    this.state = state;
    this.regular = this.map = map;
    this.regularStage = this.stage = stage;
    this.names = names;
    this.original = this.catalog = catalog;
    this.library = library;
    this.draft = draft;
    this.runners = [new Runner(executor), new Runner(executor)];
    this.emit = emit;
    this.persist = persist;
  }
  enemyNames(): Record<string, string> {
    return this.rules ? this.library!.names : this.names;
  }
  private get area(): number {
    return this.rules?.area ?? Number(this.map.id.split('-')[0]);
  }
  private get decks(): number[] {
    return this.fleetChoices[this.deckIndex]?.decks ?? [1];
  }
  private get active(): Lane {
    return this.virtual ? this.edited : this.real;
  }
  // The Central Area airfield is shared, but only 6-4 and 6-5 allow sorties.
  private get baseArea(): number {
    return this.rules?.family === 'event' || ['6-4', '6-5'].includes(this.map.id) ? this.area : -1;
  }
  get allowPrediction(): boolean {
    return !this.deckIndex && this.rules?.ruleModule !== 'manual';
  }
  private get bases() {
    return this.state.lbases.filter((b) => b.areaId === this.baseArea);
  }
  private get gauge() {
    const no = this.rules?.no ?? Number(this.map.id.split('-')[1]);
    return this.state.mapGauges.find((g) => g.mapId === this.area * 10 + no);
  }

  close(): void {
    this.closed = true;
    this.runners.forEach((r) => r.cancel(true));
  }
  init(path: string[], choices: Map<string, string>, pinned = false): void {
    this.pinned = pinned;
    this.choices = new Map(choices);
    if (this.state.combinedFleetType > 0) {
      this.deckIndex = 1;
      this.manual = true;
    }
    this.refresh(this.state, path);
  }
  private reset(path: string[] = []): void {
    this.formations = {};
    this.real = lane(path.slice());
    this.edited = lane(path.slice());
  }
  refresh(state: Readonly<GameState>, initial?: string[]): void {
    this.state = state;
    if (state.admiral?.memberId !== this.draft.account) {
      this.close();
      throw Error('账号变更，请重新载入');
    }
    const old = this.fleetChoices[this.deckIndex]?.title;
    this.fleetChoices = [{ title: '第一舰队', decks: [1] }];
    if (state.combinedFleetType) this.fleetChoices.push({ title: '联合舰队', decks: [1, 2] });
    if (isFullStrikingForce(state.decks)) this.fleetChoices.push({ title: '游击部队', decks: [3] });
    if (old && this.fleetChoices[this.deckIndex]?.title !== old) {
      this.deckIndex = Math.max(
        0,
        this.fleetChoices.findIndex((c) => c.title === old)
      );
      if (!this.deckIndex) this.reset();
    }
    if (initial) this.reset(this.manual ? [] : initial);
    if (!initial && !this.rules && !this.pinned && this.gauge) {
      this.stage = stageFor(this.map, this.gauge);
    }
    if (this.index && this.rules) {
      if (this.followDifficulty && this.gauge?.difficulty && this.gauge.difficulty !== this.rules.difficulty) {
        const matched = this.library?.manifest.maps.findIndex(
          (d) => d.mapId === this.map.id && d.difficulty === this.gauge?.difficulty
        );
        if (matched !== undefined && matched >= 0) {
          this.selectMap(matched + 1, true);
          return;
        }
      }
      if (!this.pinned) this.stage = packageStage(this.rules, this.gauge);
      if (!this.manualPhase) this.phase = this.gauge?.cleared ? '通关后' : '';
    }
    this.rebuild();
  }
  selectMap(index: number, follow = false): void {
    this.index = index;
    this.rules = this.library?.manifest.maps[index - 1];
    this.followDifficulty = follow;
    this.map = this.rules ? this.library!.graphs[this.rules.topologyFile] : this.regular;
    this.catalog = this.rules ? this.library!.catalog : this.original;
    this.manualPhase = false;
    this.phase = this.gauge?.cleared ? '通关后' : '';
    this.pinned = false;
    this.stage = this.rules
      ? packageStage(this.rules, this.gauge)
      : this.gauge
        ? stageFor(this.map, this.gauge)
        : this.regularStage;
    this.manual = this.deckIndex !== 0 || this.rules?.ruleModule === 'manual';
    this.choices.clear();
    this.reset();
    this.rebuild();
  }
  followGame(): void {
    this.pinned = false;
    this.manualPhase = false;
    this.followDifficulty = true;
    if (!this.rules) this.stage = stageFor(this.map, this.gauge);
    this.refresh(this.state);
  }
  setStage(stage: number): void {
    this.pinned = true;
    if (stage === this.stage) return;
    this.stage = stage;
    this.rebuild();
  }
  setPhase(phase: string): void {
    this.manualPhase = true;
    this.phase = phase;
    this.rebuild();
  }
  fleet(i: number): void {
    this.deckIndex = i;
    this.manual = !!i || this.rules?.ruleModule === 'manual';
    this.reset();
    this.rebuild();
  }
  setManual(manual: boolean): void {
    if (manual === this.manual || (!manual && !this.allowPrediction)) return;
    this.manual = manual;
    this.reset();
    this.rebuild();
  }
  get hasChoices(): boolean {
    return this.choices.size > 0;
  }
  clearChoices(): void {
    this.choices.clear();
    this.reset();
    this.rebuild();
  }
  choose(id: string, to: string): void {
    this.choices.set(id, to);
    this.rebuild();
  }
  setPath(path: string[]): void {
    if (!connected(this.map, this.stage, path)) return;
    this.real = lane(path.slice());
    this.edited = lane(path.slice());
    this.rebuild();
  }
  step(id: string): void {
    if (this.manual) this.setPath([...this.active.path, id]);
  }
  setFormation(id: string, formation: number): void {
    for (const target of this.battleIds()) if (!id || target === id) this.formations[target] = formation;
    this.rebuild();
  }
  formation(id: string): number {
    return (
      this.formations[id] ??
      defaultFormation(this.map.nodes.find((n) => n.id === id)?.type ?? 4, this.decks.length === 2)
    );
  }
  assignment(id: number, wave: number, target: string): void {
    const b = this.bases.find((v) => v.baseId === id);
    if (!b) return;
    const key = baseKey(this.area, id);
    const previous = this.draft.assignments[key] ?? { targets: ['', ''] };
    const targets = previous.targets.slice();
    if (wave === 0 || wave === 1) targets[wave] = target;
    if (wave === 2) {
      targets[0] = target;
      targets[1] = target;
    }
    const active = wave === -1 ? !(previous.active ?? b.actionKind === 1) : previous.active;
    this.draft.assignments[key] = reconcileAssignment({ active, targets }, b.actionKind);
    this.persist(this.draft);
    this.rebuild();
  }
  concentrate(): void {
    const boss = this.map.nodes.find((n) => n.type === 5 && this.active.path.includes(n.id));
    if (!boss) throw Error('当前航线无 Boss');
    for (const b of this.bases) {
      const key = baseKey(this.area, b.baseId);
      const active = this.draft.assignments[key]?.active;
      if ((this.virtual ? active : undefined) ?? b.actionKind === 1)
        this.draft.assignments[key] = { active, targets: [boss.id, boss.id] };
    }
    this.persist(this.draft);
    this.rebuild();
  }
  equipment(key: string, needle: string, free: boolean) {
    const slot = this.slots.find((p) => p.key === key);
    return slot ? inventory(this.state, slot, needle, free, undefined, this.draft.edits, this.slots) : [];
  }
  assign(key: string, uid: number): void {
    this.draft = move(this.state, this.slots, this.draft, key, uid);
    this.virtual = true;
    this.persist(this.draft);
    this.rebuild();
  }
  restoreReal(): void {
    const fresh = restore(this.draft.account);
    fresh.assignments = { ...this.draft.assignments };
    for (const b of this.bases) {
      const key = baseKey(this.area, b.baseId);
      const saved = this.draft.assignments[key];
      if (saved) fresh.assignments[key] = { targets: saved.targets };
    }
    this.draft = fresh;
    this.virtual = false;
    this.edited = lane(this.real.path.slice());
    this.persist(this.draft);
    this.rebuild();
  }
  private battleIds(): string[] {
    return this.active.path.filter((id) =>
      this.map.nodes.some((n) => n.id === id && BATTLE_KINDS.includes(n.type))
    );
  }

  rebuild(): void {
    if (this.closed) return;
    this.runners.forEach((r) => r.cancel());
    this.choices = stageChoices(this.map, this.stage, this.choices);
    const previousReal = this.real;
    const previousEdited = this.edited;
    this.real = lane(previousReal.path);
    this.edited = lane(previousEdited.path);
    this.slots = [];
    this.conflicts = [];
    try {
      if (
        this.rules &&
        this.followDifficulty &&
        this.gauge?.difficulty &&
        this.gauge.difficulty !== this.rules.difficulty
      ) {
        throw Error('缺少当前难度 ' + this.gauge.difficulty + ' 的数据，请手动指定地图与难度');
      }
      this.slots = positions(this.state, this.decks, this.baseArea);
      const synced = reconcile(this.state, this.slots, this.draft);
      this.conflicts = synced.conflicts;
      if (this.draft !== synced.draft) {
        this.draft = synced.draft;
        this.persist(this.draft);
      }
    } catch (err) {
      this.real.problem = this.edited.problem = (err as Error).message;
      this.emit();
      return;
    }
    this.plan(false);
    if (this.conflicts.length) this.edited.problem = '草稿冲突，请调整或恢复实际配装';
    else this.plan(true);
    if (!this.manual) {
      if (this.real.path.length && !this.real.notice) this.real.notice = previousReal.notice;
      if (this.edited.path.length && !this.edited.notice) this.edited.notice = previousEdited.notice;
    }
    this.emit();
    this.compute(false);
  }
  private plan(virtual: boolean): void {
    const l = virtual ? this.edited : this.real;
    try {
      const opts: Setup = { decks: this.decks, area: this.baseArea, full: this.full, upper: this.upper, virtual };
      const snap = snapshot(this.state, this.slots, this.draft, opts);
      l.radii = snap.radii;
      const rule =
        this.rules?.ruleModule === 'conditions'
          ? conditions(this.library!.rules[this.rules.topologyFile])
          : undefined;
      l.prediction = predictRoute(
        this.map,
        this.allowPrediction ? snap.fleet : null,
        this.manual ? manualChoices(this.map, l.path) : this.choices,
        this.stage,
        rule
      );
      const selected = selectRoute(this.map, this.stage, l.path, l.prediction, this.manual);
      l.notice = selected.notice;
      l.path = selected.path;
      const ap = snap.force.planes.reduce((s, p) => s + (p.escort ? 0 : p.power[p.count]), 0);
      l.info = '主队制空 ' + ap + ' · 速力 ' + snap.fleet.speed + ' · 索敌 ×3 ' + snap.fleet.scores[2].toFixed(2);
      if (!l.path.length) return;
      l.plan = prepare(
        {
          map: this.map,
          path: l.path,
          formations: this.formations,
          stage: this.stage,
          hq: this.state.admiral!.level,
          difficulty: this.rules?.difficulty,
          phase: this.phase,
          event: this.rules?.family === 'event',
        },
        snap.force,
        this.catalog
      );
    } catch (err) {
      l.problem = (err as Error).message;
    }
  }
  compute(exact: boolean): void {
    if (this.closed) return;
    const identical =
      this.edited.plan && this.real.plan && JSON.stringify(this.real.plan) === JSON.stringify(this.edited.plan);
    const lanes = [this.real, this.edited];
    lanes.forEach((l, i) => {
      if (!l.plan?.battles.length || (identical && i === 1)) return;
      this.runners[i]
        .run(
          l.plan,
          (pair) => {
            l.results = pair;
            if (identical) lanes[1].results = pair;
            this.emit();
          },
          exact
        )
        .catch((e: Error) => {
          l.problem = '模拟中断 · ' + e.message;
          this.emit();
        });
    });
  }

  view(): View {
    const selected = this.active;
    const bases = this.bases.map((b) => {
      const key = baseKey(this.area, b.baseId);
      const a = this.draft.assignments[key];
      const active = (this.virtual ? a?.active : undefined) ?? b.actionKind === 1;
      return {
        id: b.baseId,
        title: '基地 ' + b.baseId + ' · 半径 ' + (selected.radii[key] || '?'),
        active,
        targets: a?.targets ?? ['', ''],
      };
    });
    const routes = selected.prediction.paths.map((p) => ({
      title: p.nodes.join(' → ') + '  ' + (p.pending ? '待选' : probabilityText(p.probability)),
      path: p,
    }));
    const changes = this.draft.edits
      .filter((e) => !e.key.startsWith('b') || this.slots.some((s) => s.key === e.key))
      .map((e) => {
        const p = this.slots.find((s) => s.key === e.key);
        return (p?.label ?? e.key) + '  ' + gearName(this.state, e.from) + ' → ' + gearName(this.state, e.to);
      });
    for (const b of this.bases) {
      const a = this.draft.assignments[baseKey(this.area, b.baseId)];
      if (a?.active !== undefined && a.active !== (b.actionKind === 1))
        changes.push('基地 ' + b.baseId + ' → ' + (a.active ? '出击' : '不派遣'));
    }
    const battles = this.battleIds();
    const packageNames = [
      '常规 ' + this.regular.id,
      ...(this.library?.manifest.maps.map(
        (m) => (m.campaignId ?? '') + ' ' + m.mapId + ' ' + (m.difficulty ?? '')
      ) ?? []),
    ];
    const stageNames =
      this.rules?.stages.map((s) => s.label) ??
      Array.from({ length: this.map.breakpoints.length + 1 }, (_, i) =>
        this.map.id === '5-6' ? ['运输', '解谜', 'P2', 'P3'][i] : 'P' + (i + 1)
      );
    return {
      selected,
      chart: highlight(selected.prediction, selected.path),
      map: this.map,
      reference: this.real,
      virtual: this.edited,
      slots: this.slots,
      changes,
      conflicts: this.conflicts,
      bases,
      routes,
      fleets: this.fleetChoices,
      next: nextStops(this.map, this.stage, selected.path),
      battles,
      targets: battles.filter((id) => this.catalog.radii[this.map.id]?.[id] !== -1),
      labels: this.slots.map((p) => p.label + '   ' + gearName(this.state, effective(p, this.draft.edits))),
      formations: this.decks.length === 2 ? [11, 12, 13, 14] : [1, 2, 3, 4, 5, 6],
      packageNames,
      stageNames,
    };
  }
}
