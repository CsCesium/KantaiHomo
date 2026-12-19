import {
  RouteManifest,
  RouteMapDescriptor,
  RouteStageDescriptor,
  RouteStageState,
} from './model';

export class RouteManifestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RouteManifestError';
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : null;
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RouteManifestError(`${field} must be a non-empty string`);
  }
  return value;
}

function optionalText(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  return text(value, field);
}

function positiveInteger(value: unknown, field: string): number {
  if (!Number.isInteger(value) || (value as number) < 1) {
    throw new RouteManifestError(`${field} must be a positive integer`);
  }
  return value as number;
}

function nonNegativeInteger(value: unknown, field: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || (value as number) < 0) {
    throw new RouteManifestError(`${field} must be a non-negative integer`);
  }
  return value as number;
}

function stage(raw: unknown, mapKey: string): RouteStageDescriptor {
  const value = record(raw);
  if (!value) throw new RouteManifestError(`${mapKey} stage must be an object`);
  return {
    id: text(value.id, `${mapKey} stage.id`),
    label: text(value.label, `${mapKey} stage.label`),
    order: positiveInteger(value.order, `${mapKey} stage.order`),
    gauge: nonNegativeInteger(value.gauge, `${mapKey} stage.gauge`),
    breakpoint: nonNegativeInteger(value.breakpoint, `${mapKey} stage.breakpoint`),
    unlockedBy: optionalText(value.unlockedBy, `${mapKey} stage.unlockedBy`),
  };
}

function mapDescriptor(raw: unknown): RouteMapDescriptor {
  const value = record(raw);
  if (!value) throw new RouteManifestError('map descriptor must be an object');
  const mapId = text(value.mapId, 'map.mapId');
  const family = value.family;
  if (family !== 'regular' && family !== 'event') {
    throw new RouteManifestError(`${mapId} family must be regular or event`);
  }
  const topologyFile = text(value.topologyFile, `${mapId} topologyFile`);
  if (topologyFile.startsWith('/') || topologyFile.includes('..')) {
    throw new RouteManifestError(`${mapId} topologyFile must be relative to the app data directory`);
  }
  const stagesRaw = value.stages;
  if (!Array.isArray(stagesRaw) || stagesRaw.length === 0) {
    throw new RouteManifestError(`${mapId} must declare at least one stage`);
  }
  const stages = stagesRaw.map(item => stage(item, mapId));
  const ids = new Set<string>();
  const orders = new Set<number>();
  for (const item of stages) {
    if (ids.has(item.id)) throw new RouteManifestError(`${mapId} has duplicate stage ${item.id}`);
    if (orders.has(item.order)) throw new RouteManifestError(`${mapId} has duplicate stage order ${item.order}`);
    ids.add(item.id);
    orders.add(item.order);
  }
  stages.sort((a, b) => a.order - b.order);
  return {
    mapId,
    family,
    area: nonNegativeInteger(value.area, `${mapId} area`),
    no: nonNegativeInteger(value.no, `${mapId} no`),
    campaignId: optionalText(value.campaignId, `${mapId} campaignId`),
    difficulty: optionalText(value.difficulty, `${mapId} difficulty`),
    dataVersion: text(value.dataVersion, `${mapId} dataVersion`),
    source: text(value.source, `${mapId} source`),
    topologyFile,
    ruleModule: text(value.ruleModule, `${mapId} ruleModule`),
    origins: (() => {
      if (!Array.isArray(value.origins) || value.origins.length === 0) {
        throw new RouteManifestError(`${mapId} must declare at least one origin`);
      }
      return value.origins.map((origin, index) => text(origin, `${mapId} origins[${index}]`));
    })(),
    stages,
  };
}

export function routeMapKey(mapId: string, difficulty?: string): string {
  return `${mapId}@${difficulty ?? 'default'}`;
}

/** Validate and normalize a versioned manifest without touching the network. */
export function parseRouteManifest(raw: unknown): RouteManifest {
  const value = record(raw);
  if (!value || value.schemaVersion !== 1) {
    throw new RouteManifestError('route manifest schemaVersion must be 1');
  }
  if (!Array.isArray(value.maps)) throw new RouteManifestError('route manifest maps must be an array');
  const maps = value.maps.map(mapDescriptor);
  const keys = new Set<string>();
  for (const item of maps) {
    const key = routeMapKey(item.mapId, item.difficulty);
    if (keys.has(key)) throw new RouteManifestError(`duplicate map descriptor ${key}`);
    keys.add(key);
  }
  return {
    schemaVersion: 1,
    generatedAt: text(value.generatedAt, 'generatedAt'),
    maps,
  };
}

export function indexRouteManifest(manifest: RouteManifest): ReadonlyMap<string, RouteMapDescriptor> {
  const result = new Map<string, RouteMapDescriptor>();
  for (const item of manifest.maps) result.set(routeMapKey(item.mapId, item.difficulty), item);
  return result;
}

export function findRouteMap(
  manifest: RouteManifest,
  mapId: string,
  difficulty?: string,
): RouteMapDescriptor | undefined {
  return manifest.maps.find(item => item.mapId === mapId && item.difficulty === difficulty) ??
    manifest.maps.find(item => item.mapId === mapId && item.difficulty === undefined);
}

/** Resolve an available stage from current gauge or an explicit stage key. */
export function resolveRouteStage(
  descriptor: RouteMapDescriptor,
  state: RouteStageState = {},
): RouteStageDescriptor {
  if (state.stageId) {
    const explicit = descriptor.stages.find(item => item.id === state.stageId);
    if (!explicit) throw new RouteManifestError(`${descriptor.mapId} has no stage ${state.stageId}`);
    return explicit;
  }
  if (state.cleared) return descriptor.stages[descriptor.stages.length - 1];
  if (state.gaugeNum !== undefined) {
    const exact = descriptor.stages.find(item => item.gauge === state.gaugeNum);
    if (exact) return exact;
    const ordered = descriptor.stages[state.gaugeNum - 1];
    if (ordered) return ordered;
  }
  return descriptor.stages[0];
}
