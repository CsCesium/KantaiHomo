import { HQLevelCoefficient, LoSBranch } from '../calc/los/branchRules';
import { getLoSBranch } from '../calc/los/branchIndex';
import type { RouteFleet } from './fleet';

export interface Option {
  to: string;
  probability: number | null;
}

export interface Decision {
  options: Option[];
  reason: string;
}

export function go(to: string, reason: string): Decision {
  return { options: [{ to, probability: 1 }], reason };
}

export function split(a: string, percent: number, b: string, reason: string): Decision {
  return { options: [{ to: a, probability: percent / 100 }, { to: b, probability: (100 - percent) / 100 }], reason };
}

export function unknown(reason: string, ...destinations: string[]): Decision {
  return { options: destinations.map(to => ({ to, probability: null })), reason };
}

export function three(a: string, first: number, b: string, second: number, c: string, reason: string): Decision {
  return { options: [
    { to: a, probability: first / 100 },
    { to: b, probability: second / 100 },
    { to: c, probability: (100 - first - second) / 100 },
  ], reason };
}

export interface BranchScore {
  rule: LoSBranch;
  scores: number[];
  score: number;
}

export function branchScore(key: string, fleet: RouteFleet): BranchScore | undefined {
  const rule = getLoSBranch(key);
  if (!rule) return undefined;
  const scores = rule.hqCoefficient === HQLevelCoefficient.Reduced ? fleet.adjusted : fleet.scores;
  return { rule, scores, score: scores[rule.coefficient - 1] };
}

export function scoutBranch(key: string, fleet: RouteFleet, fail: string, pass: string): Decision {
  const result = branchScore(key, fleet);
  if (!result) return unknown('索敌分歧资料不可用', fail, pass);
  const rule = result.rule;
  return scout(result.scores, rule.coefficient, rule.low, rule.high, fail, pass);
}

// Explicitly preserve bands where only the two endpoints, not the distribution,
// have been measured. The score is never rounded before comparing with a gate.
export function scout(scores: number[], coefficient: number, low: number, high: number,
  fail: string, pass: string): Decision {
  const score = scores[coefficient - 1];
  const label = '索敌 ×' + coefficient + ' 为 ' + score.toFixed(2);
  if (score >= high) return go(pass, label + '，达到 ' + high);
  if (score < low) return go(fail, label + '，低于 ' + low);
  return unknown(label + '，处于随机区间 ' + low + '–' + high, fail, pass);
}

// A priority roll consumes a fraction of the probability left at this point.
// Fall-through may lead to the same node, so combine duplicate destinations.
export function first(to: string, percent: number | null, rest: Decision, reason: string): Decision {
  const p = percent === null ? null : percent / 100;
  const options: Option[] = [{ to, probability: p }];
  for (const next of rest.options) {
    const scaled = p === null || next.probability === null ? null : (1 - p) * next.probability;
    if (next.to !== to) {
      options.push({ to: next.to, probability: scaled });
    } else {
      options[0].probability = next.probability === 1 ? 1 : p === null || scaled === null ? null : p + scaled;
    }
  }
  return { options, reason: reason + '，再判定' + rest.reason };
}
