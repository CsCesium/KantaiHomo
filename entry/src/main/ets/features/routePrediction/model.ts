export interface Encounter {
  formation: number;
  main: number[];
  escort: number[];
  count: number;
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

export interface RouteAtlas {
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
