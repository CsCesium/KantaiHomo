/**
 * Versioned descriptors for future permanent and event route maps.
 *
 * The current route atlas remains the runtime graph. These descriptors keep
 * campaign, difficulty, stage, topology and rule ownership explicit so a new
 * map can be added without changing the route engine's core types.
 */
export type RouteMapFamily = 'regular' | 'event';

export interface RouteStageDescriptor {
  /** Stable stage key, for example `transport` or `p2`. */
  id: string;
  /** User-facing label. */
  label: string;
  /** Display and unlock order, starting at one. */
  order: number;
  /** Optional map gauge number represented by this stage. */
  gauge?: number;
  /** Optional route-edge cutoff in the topology graph. */
  breakpoint?: number;
  /** Optional external unlock identifier or note. */
  unlockedBy?: string;
}

export interface RouteMapDescriptor {
  /** Stable map key. It may be a regular `1-1` key or an event key. */
  mapId: string;
  family: RouteMapFamily;
  area?: number;
  no?: number;
  /** Event campaign key. Omit for permanent maps. */
  campaignId?: string;
  /** Difficulty key when the campaign has multiple route sets. */
  difficulty?: string;
  /** Version of the topology and rule data used for this descriptor. */
  dataVersion: string;
  /** Human-readable source or source bundle identifier. */
  source: string;
  /** Rawfile path relative to the app data directory. */
  topologyFile: string;
  /** Logical rule module key. Dynamic code execution is not implied. */
  ruleModule: string;
  origins: string[];
  stages: RouteStageDescriptor[];
}

export interface RouteManifest {
  schemaVersion: 1;
  generatedAt: string;
  maps: RouteMapDescriptor[];
}

export interface RouteStageState {
  difficulty?: string;
  stageId?: string;
  gaugeNum?: number;
  cleared?: boolean;
}
