import { routeConfigIndex } from './configIndex';
import { ShipType } from '../../domain/models/enums/ship_type';

export interface RouteEquipment {
  id: number;
  type: number;
}

export interface RouteShip {
  name: string;
  type: number;
  speed: number;
  equipment: RouteEquipment[];
}

// Routing counts distinct carriers of each item, including the expansion slot.
// Some maps count a ship carrying BOTH a drum and a landing craft twice.
export class RouteFleet {
  readonly ships: RouteShip[];
  readonly size: number;
  readonly speed: number;
  readonly equipmentReady: boolean;
  readonly radar: number;
  readonly drums: number;
  readonly landing: number;
  readonly scores: number[];
  readonly adjusted: number[];
  private readonly counts: number[] = new Array<number>(24).fill(0);

  constructor(ships: RouteShip[], scores: number[], correction: number = 0) {
    this.ships = ships;
    this.scores = scores;
    this.adjusted = scores.map(s => s + correction);
    this.size = ships.length;
    this.speed = ships.length ? Math.min(...ships.map(s => s.speed)) : 0;
    const rules = routeConfigIndex;
    this.equipmentReady = rules !== null;
    this.radar = rules ? ships.filter(s => s.equipment.some(e => rules.radarTypes.has(e.type))).length : 0;
    this.drums = rules ? ships.filter(s => s.equipment.some(e => rules.drumIds.has(e.id))).length : 0;
    this.landing = rules ? ships.filter(s => s.equipment.some(e => rules.landingCraftIds.has(e.id))).length : 0;
    for (const ship of ships) this.counts[ship.type]++;
  }

  has(name: string): boolean { return this.ships.some(s => s.name.startsWith(name)); }
  get fast(): boolean { return this.speed >= 10; }
  get plus(): boolean { return this.speed >= 15; }
  get fastest(): boolean { return this.speed >= 20; }
  get flagshipCL(): boolean { return this.ships[0]?.type === ShipType.CL; }

  // Use the same naval abbreviations as the routing tables. CV includes CVB.
  get DE(): number { return this.counts[ShipType.DE]; }
  get DD(): number { return this.counts[ShipType.DD]; }
  get CL(): number { return this.counts[ShipType.CL]; }
  get CT(): number { return this.counts[ShipType.CT]; }
  get CLT(): number { return this.counts[ShipType.CLT]; }
  get CA(): number { return this.counts[ShipType.CA]; }
  get CAV(): number { return this.counts[ShipType.CAV]; }
  get BB(): number { return this.counts[ShipType.BB] + this.counts[ShipType.XBB]; }
  get FBB(): number { return this.counts[ShipType.FBB]; }
  get BBV(): number { return this.counts[ShipType.BBV]; }
  get CV(): number { return this.counts[ShipType.CV] + this.counts[ShipType.CVB]; }
  get CVL(): number { return this.counts[ShipType.CVL]; }
  get SS(): number { return this.counts[ShipType.SS] + this.counts[ShipType.SSV]; }
  get AV(): number { return this.counts[ShipType.AV]; }
  get AO(): number { return this.counts[ShipType.AO]; }
  get AS(): number { return this.counts[ShipType.AS]; }
  get LHA(): number { return this.counts[ShipType.LHA]; }
  get AR(): number { return this.counts[ShipType.AR]; }
  get escorts(): number { return this.DD + this.DE; }
  get light(): number { return this.CL + this.CLT + this.CT; }
  get heavy(): number { return this.CA + this.CAV; }
  get battleships(): number { return this.BB + this.FBB + this.BBV; }
  get carriers(): number { return this.CV + this.CVL; }
  get capital(): number { return this.battleships + this.carriers; }
}
