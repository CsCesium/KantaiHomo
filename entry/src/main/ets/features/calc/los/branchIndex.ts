import { HQLevelCoefficient, LoSBranch, LoSBranchTable, validateLoSBranches } from './branchRules';

// Route thresholds use the standard HQ120 scale. At HQ120, 0.35 deducts six points less than 0.4.
export const REDUCED_HQ_OFFSET = Math.ceil(120 * HQLevelCoefficient.Standard) - Math.ceil(120 * HQLevelCoefficient.Reduced);

export interface BranchPointInfo {
  mapId: string;
  node: string;
  coefficient: number;
  requiredLoS?: number;
  hqCoefficient: HQLevelCoefficient;
  description?: string;
}

let branches = new Map<string, LoSBranch>();
export let BRANCH_POINT_COEFFICIENTS: ReadonlyArray<BranchPointInfo> = [];
export let REDUCED_HQ_COEFFICIENT_NODES: ReadonlySet<string> = new Set<string>();

export function installLoSBranches(data: LoSBranchTable): void {
  const next = new Map<string, LoSBranch>();
  const points: BranchPointInfo[] = [];
  const reduced = new Set<string>();
  for (const row of validateLoSBranches(data).branches) {
    const key = row.mapId + '/' + row.node;
    const adjusted = row.hqCoefficient === HQLevelCoefficient.Reduced;
    if (adjusted) reduced.add(row.mapId + '-' + row.node);
    next.set(key, { ...row });
    const info: BranchPointInfo = {
      mapId: row.mapId, node: row.node, coefficient: row.coefficient, hqCoefficient: row.hqCoefficient,
    };
    // Keep the calculator's original three unconditional reference scores. 6-1/H depends on fleet composition.
    if (key === '2-5/I' || key === '6-1/G' || key === '6-5/G') {
      info.requiredLoS = row.high + (adjusted ? REDUCED_HQ_OFFSET : 0);
    }
    points.push(info);
  }
  branches = next;
  BRANCH_POINT_COEFFICIENTS = points;
  REDUCED_HQ_COEFFICIENT_NODES = reduced;
}

export function getLoSBranch(key: string): LoSBranch | undefined {
  return branches.get(key);
}

export function usesReducedHQCoefficient(mapId: string, node: string): boolean {
  return branches.get(mapId + '/' + node)?.hqCoefficient === HQLevelCoefficient.Reduced;
}

export function getBranchPointInfo(mapId: string, node: string): BranchPointInfo | undefined {
  return BRANCH_POINT_COEFFICIENTS.find(bp => bp.mapId === mapId && bp.node === node);
}

export function getBranchCoefficient(mapId: string, node: string): number {
  return getBranchPointInfo(mapId, node)?.coefficient ?? 1;
}
