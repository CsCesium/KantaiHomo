import type { Encounter, RouteMap } from '../routePrediction/model';

export interface EnemyPlane {
  type: number;
  count: number;
  aa: number;
}
export interface Defense {
  weight: number;
  fleet: number;
  escort?: boolean;
}
export interface EnemySpec extends Defense {
  submarine?: boolean;
  planes: EnemyPlane[];
  estimated: boolean;
}
export interface Catalog {
  schema: number;
  source: string;
  ships: Record<string, EnemySpec>;
  /** -1 explicitly forbids dispatch. Absence means unknown. */
  radii: Record<string, Record<string, number>>;
}

export interface Plane {
  label: string;
  owner: string;
  type: number;
  count: number;
  power: number[]; // indexed by remaining planes
  recon?: number;
  escort?: boolean;
  avoidance?: number;
}
export interface CutIn {
  rate: number;
  fixed: number;
  multiplier: number;
  priority: number;
}
export interface Squadron {
  id: number;
  radius: number;
  targets: string[];
  planes: Plane[];
}
export interface Force {
  planes: Plane[];
  guns: Defense[];
  cuts: CutIn[];
  bases: Squadron[];
  combined: boolean;
  warnings: string[];
}
export interface Pattern {
  submarinesOnly: boolean;
  row: Encounter;
  guns: Defense[];
  planes: Plane[];
  initial: number;
  estimated: boolean;
}
export interface Battle {
  id: string;
  type: number;
  formation: number;
  patterns: Pattern[];
  warnings: string[];
}
export interface Plan {
  force: Force;
  battles: Battle[];
  blocked: string;
}
export interface Journey {
  map: RouteMap;
  path: string[];
  formations: Record<string, number>;
  stage: number;
  hq: number;
  difficulty?: string;
  phase?: string;
  event?: boolean;
}
export type Opponent = 'history' | 'maximum';
