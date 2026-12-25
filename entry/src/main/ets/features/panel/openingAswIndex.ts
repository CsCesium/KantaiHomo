import { OpeningAswTable, validateOpeningAsw } from './openingAswRules';

// Copy the lists once. Both panels share this validated session snapshot.
export class OpeningAswIndex {
  readonly unconditional: ReadonlySet<number>;
  readonly standardExtra: ReadonlySet<number>;
  readonly requireEmbarkedAttackAsw: ReadonlySet<number>;
  readonly escortExcluded: ReadonlySet<number>;
  readonly specialCarrier: ReadonlySet<number>;
  readonly lightCarrierExcluded: ReadonlySet<number>;
  readonly seaplaneOrDepthCharge: ReadonlySet<number>;
  readonly diveOrPatrol: ReadonlySet<number>;
  readonly seaplaneOrRotor: ReadonlySet<number>;
  readonly rotorCount: ReadonlySet<number>;
  readonly ka: ReadonlySet<number>;
  readonly s51: ReadonlySet<number>;

  constructor(table: OpeningAswTable) {
    const ships = validateOpeningAsw(table).ships;
    this.unconditional = new Set(ships.unconditional);
    this.standardExtra = new Set(ships.standardExtra);
    this.requireEmbarkedAttackAsw = new Set(ships.requireEmbarkedAttackAsw);
    this.escortExcluded = new Set(ships.escortExcluded);
    this.specialCarrier = new Set(ships.specialCarrier);
    this.lightCarrierExcluded = new Set(ships.lightCarrierExcluded);
    this.seaplaneOrDepthCharge = new Set(ships.seaplaneOrDepthCharge);
    this.diveOrPatrol = new Set(ships.diveOrPatrol);
    this.seaplaneOrRotor = new Set(ships.seaplaneOrRotor);
    this.rotorCount = new Set(ships.rotorCount);
    this.ka = new Set(table.equipment.ka);
    this.s51 = new Set(table.equipment.s51);
  }
}
