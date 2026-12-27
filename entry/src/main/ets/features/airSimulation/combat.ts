// Independent simulation using the project's fighter-power rules. Formula references:
// https://wikiwiki.jp/kancolle/航空戦 and https://wikiwiki.jp/kancolle/対空砲火
import { SlotItemEquipType } from '../../domain/models/struct/slotitem';
import { ATTACKER_BOMBER_TYPES, determineAirState } from '../calc/air/fighter_power';
import { isLbasReconType } from '../calc/air/lbas_fighter_power';
import type { CutIn, Defense, Plane } from './model';

export type Random = () => number;
export function jet(type: number): boolean {
  return (
    type === SlotItemEquipType.JetFighter ||
    type === SlotItemEquipType.JetFighterBomber ||
    type === SlotItemEquipType.JetAttacker ||
    type === SlotItemEquipType.JetFighterBomberII
  );
}
export function attacker(type: number): boolean {
  return type === SlotItemEquipType.SeaplaneBomber || ATTACKER_BOMBER_TYPES.has(type);
}

export type Participation = 'main' | 'withEscort' | 'land' | 'jets';

export function participates(plane: Plane, group: Participation): boolean {
  if (group === 'land') return true;
  if (group === 'jets') return !plane.escort && jet(plane.type);
  return (group === 'withEscort' || !plane.escort) && !isLbasReconType(plane.type);
}

/** 0..4 from friendly supremacy to loss. 5 is no aerial engagement. */
export function stateOf(own: number, other: number, hasPlanes: boolean): number {
  return !hasPlanes && !own && !other ? 5 : determineAirState(own, other) - 1;
}

const FRIEND = [1, 3, 5, 7, 10];
const HOSTILE = [10, 8, 6, 4, 1];
export function stageOne(n: number, state: number, enemy: boolean, random: Random, scale = 1): number {
  if (!n || state === 5) return 0;
  if (enemy) {
    const sides = HOSTILE[state] + 1;
    return Math.floor((n * (13 * Math.floor(random() * sides) + 7 * Math.floor(random() * sides))) / 200);
  }
  const band = FRIEND[state];
  const roll = Math.floor(random() * (1 + (band * 1000) / 3));
  return Math.floor((n * scale * (250 * band + roll)) / 10000);
}

export interface Battery {
  defenders: Defense[];
  formationBonus: number;
  enemy: boolean;
  combined: boolean;
  raid: boolean;
}
export function battery(
  defenders: Defense[],
  formation: number,
  enemy: boolean,
  combined: boolean,
  raid: boolean
): Battery {
  let coefficient = 1;
  if (formation === 3) coefficient = 1.6;
  if (formation === 2 || formation === 12) coefficient = 1.2;
  if (formation === 11) coefficient = 1.1;
  if (formation === 13) coefficient = 1.5;
  const bonus = Math.floor(defenders.reduce((sum, d) => sum + d.fleet, 0) * coefficient);
  return { defenders, formationBonus: bonus, enemy, combined, raid };
}

export function rollCut(cuts: CutIn[], random: Random): CutIn | undefined {
  for (const c of cuts) if (random() < c.rate) return c;
  return undefined;
}

export function stageTwo(n: number, aa: Battery, random: Random, cut?: CutIn, avoid = 1): number {
  if (!n || !aa.defenders.length) return 0;
  const ship = aa.defenders[Math.floor(random() * aa.defenders.length)];
  const factor = !aa.combined ? 1 : ship.escort ? 0.48 : aa.raid ? 0.72 : 0.8;
  const weight = Math.floor(ship.weight * avoid);
  const fleet = Math.floor(Math.floor(aa.formationBonus * avoid) / (aa.enemy ? 1 : 1.3));
  const prop = random() < 0.5 ? Math.floor((n * weight * factor) / 200) : 0;
  const fixed =
    random() < 0.5
      ? Math.floor(((weight + fleet) * factor * (aa.enemy ? 0.75 : 0.8) * (cut?.multiplier ?? 1)) / 4)
      : 0;
  return Math.min(n, prop + fixed + (cut?.fixed ?? (aa.enemy ? 0 : 1)));
}

/** Only this scratch buffer mutates. Restoring a sortie never touches game state. */
export class Wing {
  counts: number[];
  hasAttackers: boolean;
  constructor(readonly planes: Plane[]) {
    this.counts = planes.map((p) => p.count);
    this.hasAttackers = planes.some((p) => attacker(p.type));
  }
  reset(): void {
    for (let i = 0; i < this.planes.length; i++) this.counts[i] = this.planes[i].count;
  }
  jetCount(): number {
    let count = 0;
    for (let i = 0; i < this.planes.length; i++) {
      const plane = this.planes[i];
      if (participates(plane, 'jets')) count += this.counts[i];
    }
    return count;
  }
  power(group: Participation): number {
    let sum = 0;
    let bonus = 1;
    for (let i = 0; i < this.planes.length; i++) {
      const p = this.planes[i];
      if (!this.counts[i] || !participates(p, group)) continue;
      sum += p.power[this.counts[i]];
      if (group === 'land' && p.recon) bonus = Math.max(bonus, p.recon);
    }
    return Math.floor(sum * bonus);
  }
  attacking(): boolean {
    return this.planes.some((p, i) => this.counts[i] > 0 && attacker(p.type));
  }
  flying(group: Participation): boolean {
    return this.planes.some((p, i) => this.counts[i] > 0 && participates(p, group));
  }
  lose(state: number, enemy: boolean, random: Random, group: Participation, defense?: Battery, cut?: CutIn): void {
    for (let i = 0; i < this.planes.length; i++) {
      const p = this.planes[i];
      let n = this.counts[i];
      if (!n || !participates(p, group)) continue;
      const scale = jet(p.type) ? 0.6 : p.type === 25 || p.type === 26 ? 0.91 : 1;
      n -= stageOne(n, state, enemy, random, scale);
      if (defense && attacker(p.type)) n -= stageTwo(n, defense, random, cut, p.avoidance);
      this.counts[i] = Math.max(0, n);
    }
  }
}
