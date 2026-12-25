import { AaciShipTable, validateAaciShips } from './shipRules';

// Synchronous detection and restriction checks must see exactly the same validated snapshot.
let current: Map<string, Set<number>> | null = null;

export function aaciShipsReady(): boolean {
  return current !== null;
}

export function installAaciShips(table: AaciShipTable): void {
  const groups = validateAaciShips(table).groups;
  const index = new Map<string, Set<number>>();
  for (const key of Object.keys(groups)) index.set(key, new Set(groups[key]));
  current = index;
}

export function inAaciGroup(group: string, id: number): boolean {
  return current?.get(group)?.has(id) ?? false;
}
