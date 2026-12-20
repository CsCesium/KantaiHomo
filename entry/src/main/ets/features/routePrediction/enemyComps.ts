import type { Encounter, EnemyEncounterScope, EnemyHqBand, RouteNode } from './model';

export interface EnemyEncounterFilter {
  incomingEdge?: number;
  stage?: number;
  hqBand?: EnemyHqBand;
}

/**
 * An aggregate encounter without a scope cannot prove a dimension-specific
 * result. Keep it visible for an unfiltered node view, but exclude it from a
 * filtered query instead of silently presenting an all-dimensions count.
 */
export function matchesEncounter(encounter: Encounter, filter: EnemyEncounterFilter = {}): boolean {
  if (filter.incomingEdge === undefined && filter.stage === undefined && filter.hqBand === undefined) {
    return true;
  }
  const scope = encounter.scope;
  if (!scope) return false;
  if (filter.incomingEdge !== undefined && !scope.incomingEdges?.includes(filter.incomingEdge)) return false;
  if (filter.stage !== undefined && !scope.stages?.includes(filter.stage)) return false;
  if (filter.hqBand !== undefined && !scope.hqBands?.includes(filter.hqBand)) return false;
  return true;
}

export function filterEncounters(encounters: Encounter[], filter: EnemyEncounterFilter = {}): Encounter[] {
  return encounters.filter(encounter => matchesEncounter(encounter, filter));
}

export function filterNodeEncounters(node: Pick<RouteNode, 'enemies'>, filter: EnemyEncounterFilter = {}): Encounter[] {
  return filterEncounters(node.enemies, filter);
}

export function encounterCount(encounters: Encounter[]): number {
  return encounters.reduce((total, encounter) => total + encounter.count, 0);
}

export function scopedEncounterCount(node: Pick<RouteNode, 'enemies'>, filter: EnemyEncounterFilter = {}): number {
  return encounterCount(filterNodeEncounters(node, filter));
}

export function hasEncounterScope(scope: EnemyEncounterScope | undefined): boolean {
  return !!scope && !!(scope.incomingEdges?.length || scope.stages?.length || scope.hqBands?.length);
}
