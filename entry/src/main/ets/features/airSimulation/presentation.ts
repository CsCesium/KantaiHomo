import { probabilityText } from '../routePrediction/display';
import { Formation, FormationNameJP } from '../../domain/models/enums/battle';
import { rate, Lane } from './workspace';
import { planesInSlotOrder } from './engine';
import type { Battle } from './model';

export function formationName(id: number): string {
  return FormationNameJP[id as Formation] ?? String(id);
}
export interface RowResult {
  id: string;
  ap: string;
  history: string;
  highest: string;
  risk: string;
}
export function rows(l: Lane, threshold: number, high: boolean): RowResult[] {
  const stats = high ? l.results?.maximum : l.results?.history;
  if (!stats) return [];
  return stats.nodes.map((n, i) => {
    const phase = n.phases[0];
    const danger = n.slots.filter((s) => s.before > 0 && s.remaining[0] / stats.trials >= 0.1).length;
    return {
      id: n.id,
      ap: phase.states[5] === stats.trials ? '—' : (phase.own / stats.trials).toFixed(1),
      history: rate(l.results, i, threshold, false),
      highest: rate(l.results, i, threshold, true),
      risk: danger ? String(danger) + ' 槽全灭率 ≥10%' : '',
    };
  });
}
function nodeDetail(l: Lane, id: string, high: boolean) {
  const stats = high ? l.results?.maximum : l.results?.history;
  const node = stats?.nodes.find((n) => n.id === id);
  if (!node || !stats || !l.plan) return undefined;
  return { stats, node, planes: planesInSlotOrder(l.plan.force) };
}

export function breakdown(l: Lane, id: string, high: boolean): string[] {
  const detail = nodeDetail(l, id, high);
  if (!detail) return [];
  const { stats, node, planes } = detail;
  const lines: string[] = [];
  const n = stats.trials;
  const avg = (v: number) => (v / n).toFixed(1);
  const pct = (v: number) => probabilityText(v / n);
  const states = ['确保', '优势', '均势', '劣势', '丧失', '无空战'];
  for (const p of [
    ...node.phases.filter((s) => s.kind !== 'fleet'),
    ...node.phases.filter((s) => s.kind === 'fleet'),
  ]) {
    const opening = p.kind === 'baseJet' || p.kind === 'fleetJet';
    lines.push(
      p.name +
        ' · 制空均值（战前 → 战后）\n我 ' +
        avg(p.own) +
        ' → ' +
        avg(p.ownAfter) +
        '　敌 ' +
        avg(p.enemy) +
        ' → ' +
        avg(p.enemyAfter) +
        (opening ? '\n无敌机拦截，敌常规制空不变 · 喷气机平均损耗 ' + avg(p.jetLoss) : '') +
        (p.cutIns ? '\n我方对空 CI ' + pct(p.cutIns) : '') +
        '\n' +
        p.states
          .map((v, i) => (i === 5 && !v ? '' : states[i] + ' ' + pct(v)))
          .filter(Boolean)
          .join('　')
    );
  }
  for (const key of Object.keys(node.emptyShips)) lines.push(key + ' 攻击机全灭 ' + pct(node.emptyShips[key]));
  lines.push(
    '截至此点预计补机铝耗 ' + avg(node.slots.reduce((v, s, i) => v + 5 * (planes[i].count * n - s.after), 0))
  );
  return lines;
}
export function slotLines(l: Lane, id: string, high: boolean): string[] {
  const detail = nodeDetail(l, id, high);
  if (!detail) return [];
  const { stats, node, planes } = detail;
  return node.slots.map((s, i) => {
    const hist = s.remaining
      .map((v, k) => (v ? k + '机 ' + probabilityText(v / stats.trials) : ''))
      .filter(Boolean);
    return (
      planes[i].label +
      ' · 初始 ' +
      planes[i].count +
      '\n战前 ' +
      (s.before / stats.trials).toFixed(1) +
      ' → 战后 ' +
      (s.after / stats.trials).toFixed(1) +
      ' · 全灭 ' +
      probabilityText(s.remaining[0] / stats.trials) +
      '\n' +
      hist.join('　')
    );
  });
}
export function enemyLines(b: Battle, names: Record<string, string>): string[] {
  const total = b.patterns.reduce((sum, p) => sum + p.row.count, 0);
  const label = (id: number) => names[id] ?? '#' + id;
  return b.patterns.map(
    (p) =>
      formationName(p.row.formation) +
      ' · 初始制空 ' +
      p.initial +
      ' · ' +
      p.row.count +
      ' 次 ' +
      probabilityText(p.row.count / total) +
      '\n' +
      p.row.main.map(label).join(' / ') +
      (p.row.escort.length ? '\n护卫 ' + p.row.escort.map(label).join(' / ') : '')
  );
}
