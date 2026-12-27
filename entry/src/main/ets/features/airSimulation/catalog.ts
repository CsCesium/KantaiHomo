import { isLbasReconType } from '../calc/air/lbas_fighter_power';
import { type Encounter, type EnemyEncounterScope, type RouteNode, stageEdges } from '../routePrediction/model';
import type { Battle, Catalog, Force, Journey, Pattern, Plan, Plane, Squadron } from './model';

export const BATTLE_KINDS = [4, 5, 7, 10, 11, 12, 13, 15];
export const RAID_KINDS = [10, 15];

export function checkCatalog(data: Catalog): void {
  if (
    data.schema !== 1 ||
    typeof data.source !== 'string' ||
    !data.source.trim() ||
    !data.radii ||
    typeof data.radii !== 'object' ||
    Array.isArray(data.radii) ||
    !data.ships ||
    typeof data.ships !== 'object' ||
    Array.isArray(data.ships)
  )
    throw Error('制空数据版本异常');
  const valid = (v: number, max: number) => Number.isInteger(v) && v >= 0 && v <= max;
  for (const key of Object.keys(data.ships)) {
    const s = data.ships[key];
    if (
      !/^[1-9]\d*$/.test(key) ||
      !valid(Number(key), 100000) ||
      !valid(s.weight, 5000) ||
      !valid(s.fleet, 5000) ||
      typeof s.estimated !== 'boolean' ||
      (s.submarine !== undefined && typeof s.submarine !== 'boolean') ||
      !Array.isArray(s.planes) ||
      s.planes.length > 8 ||
      s.planes.some((p) => !valid(p.type, 200) || !valid(p.aa, 200) || !valid(p.count, 999))
    ) {
      throw Error('敌舰参数异常 ' + key);
    }
  }
  for (const id of Object.keys(data.radii)) {
    if (!data.radii[id] || typeof data.radii[id] !== 'object' || Array.isArray(data.radii[id]))
      throw Error('半径表异常');
    for (const d of Object.values(data.radii[id])) {
      if (d !== -1 && (!valid(d, 99) || !d)) throw Error('半径异常 ' + id);
    }
  }
}

export function buildPattern(row: Encounter, catalog: Catalog): Pattern {
  const result: Pattern = { row, submarinesOnly: true, guns: [], planes: [], initial: 0, estimated: false };
  if (!row.main.length || !Number.isSafeInteger(row.count) || row.count < 1 || !(row.formation > 0)) {
    throw Error('编成记录不完整');
  }
  for (const id of row.main.concat(row.escort)) {
    const ship = catalog.ships[String(id)];
    if (!ship) throw Error('缺少敌舰参数 #' + id);
    const escort = result.guns.length >= row.main.length;
    result.guns.push({ weight: ship.weight, fleet: ship.fleet, escort });
    result.estimated ||= ship.estimated;
    if (!ship.submarine) result.submarinesOnly = false;
    for (const slot of ship.planes) {
      const power = Array.from({ length: slot.count + 1 }, (_, n) => Math.floor(slot.aa * Math.sqrt(n)));
      const plane: Plane = {
        label: '#' + id,
        owner: String(id),
        type: slot.type,
        count: slot.count,
        power,
        escort,
      };
      if (!isLbasReconType(slot.type)) result.initial += power[slot.count];
      result.planes.push(plane);
    }
  }
  return result;
}

export const SCOPE_FIELDS: readonly (keyof EnemyEncounterScope)[] = [
  'difficulties',
  'phases',
  'incomingEdges',
  'stages',
  'hqBands',
];

// Unspecified dimensions are unrestricted. Value sets (including different
// orders of the same values) determine specificity, not the number of keys.
function covers(outer?: EnemyEncounterScope, inner?: EnemyEncounterScope): boolean {
  return SCOPE_FIELDS.every((key) => {
    const allowed: readonly (string | number)[] | undefined = outer?.[key];
    const values: readonly (string | number)[] | undefined = inner?.[key];
    return !allowed || !!values?.every((value) => allowed.includes(value));
  });
}

function overlaps(a: EnemyEncounterScope, b: EnemyEncounterScope): boolean {
  return SCOPE_FIELDS.every((key) => {
    const values: readonly (string | number)[] | undefined = a[key];
    return !values || !b[key] || b[key].some((value) => values.includes(value));
  });
}

// Published cohorts may be equal, nested, or disjoint. Crossing cohorts
// cannot be de-duplicated without the original observations.
export function checkEncounterScopes(rows: Encounter[]): void {
  const groups: EnemyEncounterScope[] = [];
  for (const { scope } of rows) {
    if (!scope) continue;
    if (groups.some((g) => covers(scope, g) && covers(g, scope))) continue;
    for (const g of groups) {
      if (overlaps(scope, g) && !covers(scope, g) && !covers(g, scope)) throw Error('敌方编成分组交叉重叠');
    }
    groups.push(scope);
  }
}

function applicable(node: RouteNode, trip: Journey, edge: number, warnings: string[]): Encounter[] {
  const band = trip.hq >= 120 ? '120' : trip.hq >= 100 ? '100-119' : '1-99';
  const rows = node.enemies.filter((row) => {
    const s = row.scope;
    return (
      (!s?.difficulties || s.difficulties.includes(trip.difficulty ?? '')) &&
      (!s?.phases || s.phases.includes(trip.phase ?? '')) &&
      (!s?.stages || s.stages.includes(trip.stage)) &&
      (!s?.incomingEdges || s.incomingEdges.includes(edge)) &&
      (!s?.hqBands || s.hqBands.includes(band))
    );
  });
  let finest = rows[0]?.scope;
  for (const row of rows) {
    if (covers(finest, row.scope)) finest = row.scope;
    else if (!covers(row.scope, finest)) throw Error('敌方编成分组交叉重叠');
  }
  const pool = rows.filter((row) => covers(finest, row.scope));
  if (
    pool.some(
      (r) =>
        !r.scope?.incomingEdges ||
        !r.scope?.hqBands ||
        !r.scope?.stages ||
        (trip.event && (!r.scope?.difficulties || !r.scope?.phases))
    )
  )
    warnings.push('样本含未细分条件');
  if (pool.reduce((sum, r) => sum + r.count, 0) < 30) warnings.push('样本少于 30');
  return pool;
}

export function defaultFormation(type: number, combined: boolean): number {
  if (RAID_KINDS.includes(type)) return combined ? 13 : 3;
  return combined ? 14 : 1;
}

export function dispatchIssue(base: Squadron, trip: Journey, catalog: Catalog): string {
  if (!base.planes.some((plane) => plane.count > 0)) return '没有可出击的中队';
  if (base.targets.length !== 2 || base.targets.some((id) => !id)) return '请指定两波目标';
  for (const id of base.targets) {
    const n = trip.map.nodes.find((v) => v.id === id);
    if (!n || !trip.path.includes(id) || !BATTLE_KINDS.includes(n.type)) return id + ' 不在有效战斗路径';
    const distance = catalog.radii[trip.map.id]?.[id];
    if (distance === -1) return id + ' 不允许派遣';
    if (base.radius > 0 && distance > base.radius) return id + ' 半径不足，需 ' + distance;
  }
  const [first, second] = base.targets;
  if (trip.path.indexOf(first) > trip.path.indexOf(second)) {
    return '第一波 ' + first + ' 晚于第二波 ' + second + '，请按航线顺序重选';
  }
  return '';
}

/** Stop at the first unsupported fight. An invalid dispatch invalidates the configuration. */
export function prepare(trip: Journey, force: Force, catalog: Catalog): Plan {
  const plan: Plan = { battles: [], force, blocked: '' };
  if (trip.map.id === '6-4' && force.bases.length > 1) {
    return { ...plan, blocked: '6-4 限一队出击，请在虚拟配装中关闭其他基地' };
  }
  for (const base of force.bases) {
    const reason = dispatchIssue(base, trip, catalog);
    if (reason) return { ...plan, blocked: '基地 ' + base.id + ' · ' + reason };
  }
  const edges = stageEdges(trip.map, trip.stage);
  const warnings = force.warnings.slice();
  for (const [i, id] of trip.path.entries()) {
    const node = trip.map.nodes.find((n) => n.id === id);
    const edge = edges.find((e) => e.from === (trip.path[i - 1] ?? '') && e.to === id);
    if (!node || !edge) {
      plan.blocked = id + ' 路线中断';
      break;
    }
    if (!BATTLE_KINDS.includes(node.type)) {
      if (![0, 1, 2, 3, 6, 8, 9, 14, 90, 91].includes(node.type)) {
        plan.blocked = id + ' 未支持的节点';
        break;
      }
      continue;
    }
    if (node.type === 12 || node.type === 13) warnings.push(id + ' 特殊战斗按日战航空阶段估算');
    try {
      const rows = applicable(node, trip, edge.id, warnings);
      if (!rows.length) {
        plan.blocked = id + ' 缺少匹配的敌方编成';
        break;
      }
      const patterns = rows.map((row) => buildPattern(row, catalog));
      if (patterns.some((p) => p.estimated)) warnings.push(id + ' 敌方搭载估算');
      if (force.bases.some((b) => b.targets.includes(id) && (!b.radius || !catalog.radii[trip.map.id]?.[id]))) {
        warnings.push(id + ' 航程未确认');
      }
      const formation = trip.formations[id] ?? defaultFormation(node.type, force.combined);
      const battle: Battle = { id, type: node.type, formation, patterns, warnings: Array.from(new Set(warnings)) };
      plan.battles.push(battle);
    } catch (err) {
      plan.blocked = id + ' · ' + (err as Error).message;
      break;
    }
  }
  if (!plan.blocked && !plan.battles.length) plan.blocked = '请选到战斗节点';
  return plan;
}
