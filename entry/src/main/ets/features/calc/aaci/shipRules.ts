// Only ship master IDs. Priority belongs to the separate AACI parameter table.
export interface AaciShipTable {
  version: number;
  groups: Record<string, number[]>;
}

export const MAX_AACI_SHIPS = 64 * 1024;
const GROUPS = [
  'AKIZUKI_CLASS', 'MAYA_K2', 'CHOUKAI_K2', 'ISE_CLASS_K2', 'MUSASHI_K2', 'YAMATO_K2',
  'SATSUKI_K2', 'FUMIZUKI_K2', 'KINU_K2', 'UIT_I504', 'TENRYU_K2', 'TATSUTA_K2', 'ISUZU_K2',
  'KASUMI_K2B', 'YURA_K2', 'FUBUKI_KAI3', 'FUBUKI_KAI3_GO', 'FUBUKI_AACI_GROUP',
  'SHIRATSUYU_C3H_AACI_GROUP', 'ISOKAZE_B', 'HAMAKAZE_B', 'FLETCHER_CLASS', 'ATLANTA', 'HARUNA_K2B',
  'GOTLAND_K', 'AKIZUKI_48', 'HIRYU_K3', 'KITAKAMI_K3', 'OOYODO', 'ISUZU_15_EXTRA',
  'KASUMI_16_EXTRA', 'TENRYU_EXTRA',
];

function subset(ids: number[], parent: number[]): boolean {
  const allowed = new Set(parent);
  return ids.every(id => allowed.has(id));
}

export function validateAaciShips(data: AaciShipTable): AaciShipTable {
  if (!data || Object.keys(data).length !== 2 || !Number.isSafeInteger(data.version) || data.version < 1 ||
    !data.groups || typeof data.groups !== 'object' || Array.isArray(data.groups) ||
    Object.keys(data.groups).length !== GROUPS.length) throw new Error('Invalid AACI ship table');
  const g = data.groups;
  for (const group of GROUPS) {
    const ids = g[group];
    if (!Array.isArray(ids) || !ids.length || ids.length > 4096 || new Set(ids).size !== ids.length ||
      !ids.every(id => Number.isSafeInteger(id) && id > 0 && id <= 1000000)) {
      throw new Error('Invalid AACI ship list ' + group);
    }
  }
  // Shared types deliberately reuse IDs across lists, including Musashi and Fubuki.
  if (!subset(g.AKIZUKI_48, g.AKIZUKI_CLASS) || !subset(g.MUSASHI_K2, g.YAMATO_K2) ||
    !subset(g.FUBUKI_KAI3_GO, g.FUBUKI_KAI3) || !subset(g.FUBUKI_KAI3, g.FUBUKI_AACI_GROUP)) {
    throw new Error('Invalid AACI ship subset');
  }
  const fullMaya = new Set(g.MAYA_K2.concat(g.HIRYU_K3));
  if (g.KITAKAMI_K3.some(id => fullMaya.has(id))) throw new Error('Conflicting AACI types 10 and 11');
  return data;
}

export function aaciShipCount(data: AaciShipTable): number {
  const all = new Set<number>();
  for (const group of GROUPS) {
    for (const id of data.groups[group]) all.add(id);
  }
  return all.size;
}
