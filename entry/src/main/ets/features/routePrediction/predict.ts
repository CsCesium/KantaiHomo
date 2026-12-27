import { RouteFleet } from './fleet';
import { Decision, go, unknown } from './decision';
import { Prediction, PredictedEdge, PredictedNode, RouteMap, SortiePath, stageEdges } from './model';
import { home } from './rules/home';
import { islands } from './rules/islands';
import { north } from './rules/north';
import { west } from './rules/west';
import { south } from './rules/south';
import { central } from './rules/central';
import { southwest } from './rules/southwest';

function decide(map: string, id: string, fleet: RouteFleet, path: string[], stage: number): Decision | undefined {
  const key = map + '/' + id;
  switch (map[0]) {
    case '1': return home(key, fleet);
    case '2': return islands(key, fleet);
    case '3': return north(key, fleet);
    case '4': return west(key, fleet, path);
    case '5': return south(key, fleet, path, stage);
    case '6': return central(key, fleet);
    case '7': return southwest(key, fleet, stage);
  }
  return undefined;
}

type Reach = Map<PredictedNode | PredictedEdge, number | null>;

interface Branch {
  chance: number | null;
  reach: Reach;
}

// Combine conditional subtrees, not just terminal path weights. For example,
// 6-2 E can send a fleet to I or J with unknown odds. When both continue to K,
// P(K | E) is exactly one. An unknown roll matters only if the outcomes differ.
function mergeBranches(branches: Branch[]): Reach {
  if (branches.length === 1) return branches[0].reach;
  const merged: Reach = new Map();
  for (const branch of branches) {
    for (const target of branch.reach.keys()) merged.set(target, 0);
  }
  for (const target of merged.keys()) {
    let total = 0;
    let remaining = 1;
    let common: number | undefined;
    let ambiguous = false;
    for (const branch of branches) {
      const value = branch.reach.get(target);
      const reach = value === undefined ? 0 : value;
      if (reach === null) {
        ambiguous = true;
        break;
      }
      if (branch.chance === null) {
        if (common === undefined) common = reach;
        else if (Math.abs(common - reach) > 1e-10) {
          ambiguous = true;
          break;
        }
      } else {
        total += branch.chance * reach;
        remaining -= branch.chance;
      }
    }
    merged.set(target, ambiguous ? null : total + remaining * (common ?? 0));
  }
  return merged;
}

export type RouteRule = (id: string, fleet: RouteFleet, path: string[], stage: number) => Decision | undefined;

/** Keep player choices only for edges that are open in this stage of the same map. */
export function stageChoices(map: RouteMap, stage: number, choices: Map<string, string>): Map<string, string> {
  const kept = new Map<string, string>();
  if (!choices.size) return kept;
  for (const edge of stageEdges(map, stage)) {
    if (choices.get(edge.from) === edge.to) kept.set(edge.from, edge.to);
  }
  return kept;
}

export function predictRoute(map: RouteMap, fleet: RouteFleet | null,
  choices: Map<string, string> = new Map(), stage: number = 1, rule?: RouteRule): Prediction {
  const edges: PredictedEdge[] = stageEdges(map, stage).map(e => ({ ...e, probability: 0 }));
  const visible = new Set(edges.map(e => e.to));
  const nodes: PredictedNode[] = map.nodes.filter(n => visible.has(n.id))
    .map(n => ({ ...n, probability: 0, reasons: [] }));
  const paths: SortiePath[] = [];
  const result: Prediction = { nodes, edges, paths };
  if (!fleet || !fleet.size) return result;
  const active = fleet;
  // The complete v1 graph has at most 285 visits per map before fleet filtering.
  let remainingVisits = 2048;

  // The virtual origin ('') picks a start; node '1' may itself be a fork.
  // Keep paths separate through merges, e.g. 4-5 H tests whether F was visited.
  function visit(path: string[], probability: number | null): Reach {
    if (--remainingVisits < 0 || path.length > 64) throw Error('Route search limit exceeded');
    const id = path[path.length - 1] ?? '';
    const node = nodes.find(n => n.id === id);
    const outgoing = edges.filter(e => e.from === id);
    const manual = node?.type === 91 && outgoing.length > 1;
    const chosen = manual ? outgoing.find(e => e.to === choices.get(id)) : undefined;
    if (!outgoing.length || (manual && !chosen)) {
      paths.push({ nodes: path, probability, pending: manual });
      const end: Reach = new Map();
      if (node) end.set(node, 1);
      return end;
    }

    let decision: Decision;
    if (outgoing.length === 1) {
      decision = go(outgoing[0].to, '');
    } else if (chosen) {
      decision = go(chosen.to, '能动分歧，已选择 ' + chosen.to);
    } else {
      decision = (rule ? rule(id, active, path, stage) : decide(map.id, id, active, path, stage)) ??
        unknown('暂无带路规则', ...outgoing.map(e => e.to));
    }

    if (node && decision.reason && !node.reasons.includes(decision.reason)) {
      node.reasons.push(decision.reason);
    }
    const branches: Branch[] = [];
    for (const option of decision.options) {
      if (option.probability === 0) continue;
      const edge = outgoing.find(e => e.to === option.to);
      if (!edge || path.includes(option.to)) {
        throw Error('Invalid route ' + map.id + '/' + path.join('-') + ' → ' + option.to);
      }
      const p = probability === null || option.probability === null ? null : probability * option.probability;
      const reach = visit([...path, option.to], p);
      reach.set(edge, 1);
      branches.push({ chance: option.probability, reach });
    }
    const reach = mergeBranches(branches);
    if (node) reach.set(node, 1);
    return reach;
  }
  for (const [target, probability] of visit([], 1)) target.probability = probability;
  return result;
}
