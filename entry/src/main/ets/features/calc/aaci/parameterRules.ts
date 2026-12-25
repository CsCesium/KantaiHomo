// v1 may tune existing types. Eligibility and the detector remain application code.
export interface AaciParameter {
  id: number;
  fixedBonus: number;
  variableBonus: number;
  baseRate: number;
  priority: number;
  description: string;
}

export interface AaciParameterTable {
  version: number;
  types: AaciParameter[];
}

export const MAX_AACI_PARAMETERS = 64 * 1024;
const SUPPORTED_IDS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29,
  32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 46, 47, 48, 49, 50, 51, 52, 53,
];

function within(value: number, min: number, max: number): boolean {
  return Number.isFinite(value) && value >= min && value <= max;
}

export function validateAaciParameters(data: AaciParameterTable): AaciParameterTable {
  if (!data || Object.keys(data).length !== 2 || !Number.isSafeInteger(data.version) || data.version < 1 ||
    !Array.isArray(data.types) || data.types.length !== SUPPORTED_IDS.length) {
    throw new Error('Invalid AACI parameter table');
  }
  const remaining = new Set(SUPPORTED_IDS);
  for (const row of data.types) {
    if (!row || Object.keys(row).length !== 6 || !remaining.delete(row.id) ||
      !Number.isSafeInteger(row.fixedBonus) || !within(row.fixedBonus, 0, 100) ||
      !within(row.variableBonus, 1, 10) || !within(row.baseRate, 0, 1) || !within(row.priority, 0, 10000) ||
      typeof row.description !== 'string' || !row.description.length || row.description.length > 160 ||
      row.description.trim() !== row.description || /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(row.description)) {
      throw new Error('Invalid AACI parameter row');
    }
  }
  return data;
}
