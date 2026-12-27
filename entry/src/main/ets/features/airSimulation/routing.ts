import { type Prediction, type RouteMap, type SortiePath, stageEdges } from '../routePrediction/model';
import { probabilityText } from '../routePrediction/display';

export interface Selection {
  path: string[];
  notice: string;
  pending: boolean;
}
export function nextStops(map: RouteMap, stage: number, path: string[]): string[] {
  const end = path[path.length - 1] ?? '';
  return stageEdges(map, stage)
    .filter((e) => e.from === end && !path.includes(e.to))
    .map((e) => e.to);
}
// Use only choices present on this manual path. Undo or replacing a branch
// must not leak a previous decision into the next prediction.
export function manualChoices(map: RouteMap, path: string[]): Map<string, string> {
  const turns = new Map<string, string>();
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1];
    if (map.nodes.some((node) => node.id === from && node.type === 91)) turns.set(from, path[i]);
  }
  return turns;
}
export function commonPrefix(a: string[], b: string[]): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}
export function connected(map: RouteMap, stage: number, path: string[]): boolean {
  return path.every((id, i) => nextStops(map, stage, path.slice(0, i)).includes(id));
}
/** Keep a possible path even if its odds have decreased. Never assign equal odds to unknown forks. */
export function selectRoute(
  map: RouteMap,
  stage: number,
  previous: string[],
  prediction: Prediction,
  manual: boolean
): Selection {
  if (!previous.length) return { path: [], pending: false, notice: '' };
  const valid = connected(map, stage, previous);
  if (manual && !valid) return { path: [], pending: false, notice: '地图或阶段已变更，请重选航线' };
  const candidates = prediction.paths.filter((p) => p.probability !== 0);
  // An unresolved fork beyond the chosen endpoint cannot affect this sortie.
  const possible = candidates.some(
    (p) => (!p.pending || previous.length < p.nodes.length) && commonPrefix(previous, p.nodes) === previous.length
  );
  const waiting = candidates.some(
    (p) => p.pending && commonPrefix(previous, p.nodes) === Math.min(previous.length, p.nodes.length)
  );
  if (!manual && !possible && waiting) {
    return { path: [], pending: true, notice: '请先选择能动分歧，再选择航线' };
  }
  const reasonAt = (length: number): string => {
    const split = previous[length - 1];
    const reasons = prediction.nodes.find((node) => node.id === split)?.reasons;
    return reasons?.length ? split + ' 点 ' + reasons.join('，') + ' · ' : '';
  };
  if (manual || possible) {
    const incompatible = !possible && !waiting && candidates.length > 0;
    const reason = incompatible
      ? reasonAt(Math.max(...candidates.map((p) => commonPrefix(previous, p.nodes))))
      : '';
    return {
      path: previous,
      pending: false,
      notice: incompatible ? reason + '手动路线不满足预测条件，仅作假想推演' : '',
    };
  }
  if (!candidates.length) return { path: [], pending: false, notice: '暂无带路规则，请手动选路' };
  const target = previous[previous.length - 1];
  const same = candidates.filter((c) => c.nodes[c.nodes.length - 1] === target);
  const pool = same.length ? same : candidates;
  const comparable = pool.every((p) => p.probability !== null);
  pool.sort(
    (a: SortiePath, b: SortiePath) =>
      (comparable ? (b.probability ?? 0) - (a.probability ?? 0) : 0) ||
      commonPrefix(previous, b.nodes) - commonPrefix(previous, a.nodes)
  );
  const chosen = pool[0];
  const reason = reasonAt(commonPrefix(previous, chosen.nodes));
  const change =
    (valid ? '带路条件变化 · ' : '阶段已变更 · ') +
    reason +
    previous.join('→') +
    ' 已切换至 ' +
    chosen.nodes.join('→');
  return {
    path: chosen.pending ? [] : chosen.nodes,
    pending: chosen.pending,
    notice: change + (chosen.pending ? '，请先选择能动分歧' : '（' + probabilityText(chosen.probability) + '）'),
  };
}

export function highlight(prediction: Prediction, path: string[]): Prediction {
  if (!path.length) return prediction;
  return {
    paths: prediction.paths,
    nodes: prediction.nodes.map((n) => ({ ...n, probability: path.includes(n.id) ? 1 : 0 })),
    edges: prediction.edges.map((e) => {
      const i = path.indexOf(e.to);
      return { ...e, probability: i >= 0 && (path[i - 1] ?? '') === e.from ? 1 : 0 };
    }),
  };
}
