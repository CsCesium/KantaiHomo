// Only nodes with a corresponding local decision and guide can be updated by v1.
export enum HQLevelCoefficient {
  Standard = 0.4,
  Reduced = 0.35,
}

export interface LoSBranch {
  mapId: string;
  node: string;
  coefficient: number;
  hqCoefficient: HQLevelCoefficient;
  low: number;
  high: number;
  splitAt?: number;
  withoutTenderHigh?: number;
}

export interface LoSBranchTable {
  version: number;
  branches: LoSBranch[];
}

export const MAX_LOS_BRANCHES = 64 * 1024;
const NODES = ['1-6/M', '2-5/I', '3-5/G', '5-2/F', '5-5/O', '5-5/P',
  '6-1/G', '6-1/H', '6-2/I', '6-3/H', '6-5/G', '7-2/I'];

export function isLoSBranch(key: string): boolean {
  return NODES.includes(key);
}

function threshold(n: number | undefined): boolean {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1000;
}

export function validateLoSBranches(data: LoSBranchTable): LoSBranchTable {
  if (!data || Object.keys(data).length !== 2 || !Number.isSafeInteger(data.version) || data.version < 1 ||
    !Array.isArray(data.branches) || data.branches.length !== NODES.length) {
    throw new Error('Invalid LoS branch table');
  }
  const remaining = new Set(NODES);
  for (const row of data.branches) {
    if (!row || typeof row.mapId !== 'string' || typeof row.node !== 'string') {
      throw new Error('Invalid LoS branch identity');
    }
    const key = row.mapId + '/' + row.node;
    const fields = key === '2-5/I' || key === '6-1/H' ? 7 : 6;
    if (!remaining.delete(key) || Object.keys(row).length !== fields ||
      !Number.isInteger(row.coefficient) || row.coefficient < 1 || row.coefficient > 4 ||
      (row.hqCoefficient !== HQLevelCoefficient.Standard && row.hqCoefficient !== HQLevelCoefficient.Reduced) ||
      !threshold(row.low) || !threshold(row.high) ||
      (key === '6-5/G' ? row.low !== row.high : row.low >= row.high)) {
      throw new Error('Invalid LoS branch ' + key);
    }
    if (key === '2-5/I' && (!threshold(row.splitAt) || row.splitAt === undefined ||
      row.splitAt <= row.low || row.splitAt >= row.high)) throw new Error('Invalid LoS branch split');
    if (key === '6-1/H' && (!threshold(row.withoutTenderHigh) || row.withoutTenderHigh === undefined ||
      row.withoutTenderHigh <= row.high)) throw new Error('Invalid LoS branch tender threshold');
  }
  return data;
}
