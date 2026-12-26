import { DamageScenarioTable, validateDamageScenarios } from './scenarioRules';

class DamageScenarioIndex {
  readonly nightDiveBombers: ReadonlySet<number>;
  readonly reducedNightPlanes: ReadonlySet<number>;
  readonly photoBombers: ReadonlySet<number>;
  readonly nightZuiun: ReadonlySet<number>;
  readonly depthCharges: ReadonlySet<number>;
  readonly projectors: ReadonlySet<number>;
  readonly nightCarriers: ReadonlySet<number>;
  readonly nightCarrierNames: ReadonlySet<string>;
  readonly nightZuiunFragments: ReadonlyArray<string>;
  readonly mortarFragments: ReadonlyArray<string>;
  readonly projectorFragments: ReadonlyArray<string>;
  readonly depthChargeFragments: ReadonlyArray<string>;

  constructor(table: DamageScenarioTable) {
    this.nightDiveBombers = new Set(table.nightDiveBombers);
    // Photoelectric bombers both enable a special cut-in and contribute at the reduced rate.
    this.reducedNightPlanes = new Set(table.otherReducedPlanes.concat(table.photoBombers));
    this.photoBombers = new Set(table.photoBombers);
    this.nightZuiun = new Set(table.nightZuiun);
    this.depthCharges = new Set(table.depthCharges);
    this.projectors = new Set(table.projectors);
    this.nightCarriers = new Set(table.nightCarriers);
    this.nightCarrierNames = new Set(table.nightCarrierNames);
    this.nightZuiunFragments = table.nightZuiunFragments.slice();
    this.mortarFragments = table.mortarFragments.slice();
    this.projectorFragments = table.projectorFragments.slice();
    this.depthChargeFragments = table.depthChargeFragments.slice();
  }
}

export let scenarioIndex: DamageScenarioIndex | null = null;

export function installDamageScenarios(table: DamageScenarioTable): void {
  scenarioIndex = new DamageScenarioIndex(validateDamageScenarios(table));
}
