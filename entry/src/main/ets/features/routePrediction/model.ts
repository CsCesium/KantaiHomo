import type { Catalog } from '../airSimulation/model';

export interface Encounter {
  formation: number;
  main: number[];
  escort: number[];
  count: number;
  /** Optional dimensions. Missing scope means the group is an unfiltered aggregate. */
  scope?: EnemyEncounterScope;
}

export type EnemyHqBand = '1-99' | '100-119' | '120';

export interface EnemyEncounterScope {
  difficulties?: string[];
  phases?: string[];
  incomingEdges?: number[];
  stages?: number[];
  hqBands?: EnemyHqBand[];
}

export interface RouteNode {
  id: string;
  x: number;
  y: number;
  type: number;
  enemies: Encounter[];
  range?: string;
}

export interface RouteEdge {
  id: number;
  from: string;
  to: string;
}

export interface RouteMap {
  id: string;
  x: number;
  y: number;
  breakpoints: number[];
  nodes: RouteNode[];
  edges: RouteEdge[];
}

/** A stage breakpoint is the first edge that is still locked. */
export function stageEdges(map: RouteMap, stage: number): RouteEdge[] {
  const limit = map.breakpoints[stage - 1] ?? Infinity;
  return map.edges.filter(edge => edge.id < limit);
}

export interface RouteAtlas {
  // Attached only after authenticating both objects from the same signed route revision.
  airFactors?: Catalog;
  source: string;
  start: string;
  end: string;
  names: Record<string, string>;
  maps: RouteMap[];
}

// A null probability means the route is possible but its probability is
// unknown. In particular, neither a manual choice nor missing data is a coin flip.
export interface PredictedNode extends RouteNode {
  probability: number | null;
  reasons: string[];
}

export interface PredictedEdge extends RouteEdge {
  probability: number | null;
}

export interface SortiePath {
  nodes: string[];
  probability: number | null;
  pending: boolean;
}

export interface Prediction {
  nodes: PredictedNode[];
  edges: PredictedEdge[];
  paths: SortiePath[];
}
