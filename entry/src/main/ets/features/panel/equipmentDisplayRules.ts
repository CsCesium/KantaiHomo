export interface EquipmentDisplayGroup {
  icon: number;
  label: string;
}

export interface EquipmentDisplayTable {
  version: number;
  groups: EquipmentDisplayGroup[];
}

export const MAX_EQUIPMENT_DISPLAY = 32 * 1024;

// Order comes from the array. Neither paths nor executable classification rules belong here.
export function validateEquipmentDisplay(data: EquipmentDisplayTable): EquipmentDisplayTable {
  if (!data || Object.keys(data).length !== 2 || !Number.isSafeInteger(data.version) || data.version < 1 ||
    !Array.isArray(data.groups) || data.groups.length < 1 || data.groups.length > 256) {
    throw new Error('Invalid equipment display table');
  }
  const seen = new Set<number>();
  for (const row of data.groups) {
    if (!row || Object.keys(row).length !== 2 || !Number.isSafeInteger(row.icon) || row.icon < 1 ||
      row.icon > 9999 || seen.has(row.icon) || typeof row.label !== 'string' || !row.label.length ||
      row.label.length > 24 || row.label.trim() !== row.label ||
      /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/.test(row.label)) {
      throw new Error('Invalid equipment display group');
    }
    seen.add(row.icon);
  }
  return data;
}
