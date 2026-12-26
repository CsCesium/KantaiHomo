import { RouteConfigTable, RouteNodeStyle, validateRouteConfig } from './configRules';

class RouteConfigIndex {
  readonly landingCraftIds: ReadonlySet<number>;
  readonly drumIds: ReadonlySet<number>;
  readonly radarTypes: ReadonlySet<number>;
  readonly nodeTypes: ReadonlyMap<number, RouteNodeStyle>;
  readonly secondStartIcon: string;

  constructor(table: RouteConfigTable) {
    this.landingCraftIds = new Set(table.landingCraftIds);
    this.drumIds = new Set(table.drumIds);
    this.radarTypes = new Set(table.radarTypes);
    const nodes = new Map<number, RouteNodeStyle>();
    for (const row of table.nodeTypes) {
      nodes.set(row.type, { type: row.type, name: row.name, icon: row.icon });
    }
    this.nodeTypes = nodes;
    this.secondStartIcon = table.secondStartIcon;
  }
}

export let routeConfigIndex: RouteConfigIndex | null = null;

export function installRouteConfig(table: RouteConfigTable): void {
  routeConfigIndex = new RouteConfigIndex(validateRouteConfig(table));
}
