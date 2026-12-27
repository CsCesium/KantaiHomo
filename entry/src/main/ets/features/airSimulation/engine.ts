import { attacker, battery, participates, rollCut, stateOf, Wing } from './combat';
import type { Battery, Participation, Random } from './combat';
import { RAID_KINDS } from './catalog';
import type { Battle, Force, Opponent, Pattern, Plan, Plane } from './model';

export type PhaseKind = 'fleet' | 'base' | 'fleetJet' | 'baseJet';
export interface PhaseStats {
  kind: PhaseKind;
  baseIndex?: number;
  jetLoss: number;
  name: string;
  own: number;
  enemy: number;
  ownAfter: number;
  enemyAfter: number;
  cutIns: number;
  states: number[];
}
export interface SlotStats {
  before: number;
  after: number;
  remaining: number[];
}
export interface NodeStats {
  id: string;
  phases: PhaseStats[];
  slots: SlotStats[];
  emptyShips: Record<string, number>;
  picked: number[];
  jetLoss: number;
}
export interface Sample {
  trials: number;
  seed: number;
  mode: Opponent;
  nodes: NodeStats[];
  bauxite: number;
}
// Accumulator slots and result labels follow the same order as the mutable wings.
function airGroups(force: Force): Plane[][] {
  return [force.planes, ...force.bases.map((base) => base.planes)];
}

export function planesInSlotOrder(force: Force): Plane[] {
  return airGroups(force).flat();
}

function phase(kind: PhaseKind, name: string): PhaseStats {
  return {
    kind,
    jetLoss: 0,
    name,
    own: 0,
    enemy: 0,
    ownAfter: 0,
    enemyAfter: 0,
    cutIns: 0,
    states: [0, 0, 0, 0, 0, 0],
  };
}
function startNode(battle: Battle, force: Force): NodeStats {
  const phases = [phase('fleet', '本队')];
  if (battle.type === 7) phases.push(phase('fleet', '本队第二轮'));
  // Phase zero remains the fleet's first regular air battle for the overview.
  force.bases.forEach((base, baseIndex) => {
    if (!base.targets.includes(battle.id)) return;
    const name = '基地 ' + base.id;
    if (!RAID_KINDS.includes(battle.type) && base.planes.some((p) => participates(p, 'jets'))) {
      phases.push({ ...phase('baseJet', name + ' 喷气强袭'), baseIndex });
    }
    base.targets.forEach((target, i) => {
      if (target === battle.id) phases.push({ ...phase('base', name + ' 第 ' + (i + 1) + ' 波'), baseIndex });
    });
  });
  if (
    battle.type !== 11 &&
    !RAID_KINDS.includes(battle.type) &&
    battle.patterns.some((p) => !p.submarinesOnly) &&
    force.planes.some((p) => participates(p, 'jets'))
  ) {
    phases.push(phase('fleetJet', '本队喷气强袭'));
  }
  const slots: SlotStats[] = planesInSlotOrder(force).map((p) => ({
    before: 0,
    after: 0,
    remaining: new Array<number>(p.count + 1).fill(0),
  }));
  return { id: battle.id, phases, slots, emptyShips: {}, picked: battle.patterns.map(() => 0), jetLoss: 0 };
}
export function begin(plan: Plan, mode: Opponent, seed = 17): Sample {
  return {
    trials: 0,
    seed: seed >>> 0 || 1,
    mode,
    nodes: plan.battles.map((b) => startNode(b, plan.force)),
    bauxite: 0,
  };
}
export function distribution(patterns: Pattern[], mode: Opponent): number[] {
  const high = Math.max(...patterns.map((p) => p.initial));
  let total = 0;
  const bounds = patterns.map((p) => {
    if (mode === 'history' || p.initial === high) total += p.row.count;
    return total;
  });
  return bounds.map((n) => n / total);
}
export function draw(bounds: number[], roll: number): number {
  for (let i = 0; i < bounds.length; i++) if (bounds[i] > roll) return i;
  return bounds.length - 1;
}
function engage(stat: PhaseStats, wing: Wing, enemy: Wing, group: Participation): number {
  const opposing = group === 'land' ? 'land' : 'withEscort';
  const a = wing.power(group);
  const b = enemy.power(opposing);
  const state = stateOf(a, b, a + b > 0 || wing.flying(group) || enemy.flying(opposing));
  stat.own += a;
  stat.enemy += b;
  stat.states[state]++;
  return state;
}

// A jet opening has no fighter interception. Only the attacking jets take
// losses. Enemy regular AP is shown for continuity, not used as a jet opponent.
function jetOpening(stat: PhaseStats, wing: Wing, enemy: Wing, guns: Battery, random: Random): number {
  const before = wing.jetCount();
  const power = wing.power('jets');
  const state = stateOf(power, 0, before > 0);
  const enemyPower = enemy.power(stat.kind === 'baseJet' ? 'land' : 'withEscort');
  stat.own += power;
  stat.enemy += enemyPower;
  stat.enemyAfter += enemyPower;
  stat.states[state]++;
  if (!before) return 0;
  wing.lose(state, false, random, 'jets', guns);
  stat.ownAfter += wing.power('jets');
  const lost = before - wing.jetCount();
  stat.jetLoss += lost;
  return lost;
}

function compile(
  b: Battle,
  force: Force,
  stats: NodeStats,
  wings: Wing[],
  random: Random,
  mode: Opponent
): () => void {
  const raid = RAID_KINDS.includes(b.type);
  const own = wings[0];
  const fleetJet = stats.phases.find((ph) => ph.kind === 'fleetJet');
  const bounds = distribution(b.patterns, mode);
  const friends = battery(force.guns, b.formation, false, force.combined, raid);
  // Against an enemy combined fleet, even a single friendly fleet uses
  // combined main-fleet AA. Pick the correction per sampled formation.
  const againstCombined = force.combined ? friends : battery(force.guns, b.formation, false, true, raid);
  const opponents = b.patterns.map((p) => ({
    wing: new Wing(p.planes),
    guns: battery(p.guns, p.row.formation, true, p.row.escort.length > 0, raid),
  }));
  const basePhases = stats.phases.filter((ph) => ph.baseIndex !== undefined);
  const groups = new Map<string, number[]>();
  own.planes.forEach((p, i) => {
    if (attacker(p.type) && p.count > 0) groups.set(p.owner, (groups.get(p.owner) ?? []).concat(i));
  });
  for (const key of groups.keys()) stats.emptyShips[key] ??= 0;

  return () => {
    const index = draw(bounds, random());
    stats.picked[index]++;
    const opponent = opponents[index];
    const enemy = opponent.wing;
    enemy.reset();
    const escort = opponent.guns.combined;
    const participants = escort ? 'withEscort' : 'main';
    let cursor = 0;
    for (const wing of wings) for (const n of wing.counts) stats.slots[cursor++].before += n;
    for (const stat of basePhases) {
      const base = wings[stat.baseIndex! + 1];
      if (stat.kind === 'baseJet') {
        stats.jetLoss += jetOpening(stat, base, enemy, opponent.guns, random);
        continue;
      }
      if (!base.flying('land')) {
        // A wiped base has no engagement. Keep the enemy totals comparable across waves.
        const unchanged = enemy.power('land');
        stat.enemy += unchanged;
        stat.enemyAfter += unchanged;
        stat.states[5]++;
        continue;
      }
      const state = engage(stat, base, enemy, 'land');
      enemy.lose(state, true, random, 'land');
      base.lose(state, false, random, 'land', opponent.guns);
      stat.ownAfter += base.power('land');
      stat.enemyAfter += enemy.power('land');
    }
    if (b.type !== 11) {
      if (fleetJet) {
        if (b.patterns[index].submarinesOnly) fleetJet.states[5]++;
        else stats.jetLoss += jetOpening(fleetJet, own, enemy, opponent.guns, random);
      }
      for (let turn = 0; turn < (b.type === 7 ? 2 : 1); turn++) {
        const stat = stats.phases[turn];
        const state = engage(stat, own, enemy, participants);
        const cut = enemy.hasAttackers && enemy.attacking() ? rollCut(force.cuts, random) : undefined;
        if (cut) stat.cutIns++;
        enemy.lose(state, true, random, 'withEscort', escort ? againstCombined : friends, cut);
        own.lose(state, false, random, participants, raid ? undefined : opponent.guns);
        stat.ownAfter += own.power(participants);
        stat.enemyAfter += enemy.power('withEscort');
      }
    } else {
      stats.phases[0].states[5]++;
    }
    cursor = 0;
    for (const wing of wings)
      for (const n of wing.counts) {
        const slot = stats.slots[cursor++];
        slot.after += n;
        slot.remaining[n]++;
      }
    for (const [key, indices] of groups) {
      if (indices.every((i) => !own.counts[i])) stats.emptyShips[key]++;
    }
  };
}

/** Continue an accumulator, including its PRNG position. Chunk boundaries do not alter results. */
export function simulate(plan: Plan, sample: Sample, count: number): Sample {
  if (!Number.isInteger(count) || count <= 0 || sample.trials + count > 100000 || !plan.battles.length) {
    throw Error('无有效战斗或样本数越界');
  }
  let seed = sample.seed;
  const random = (): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  const wings = airGroups(plan.force).map((planes) => new Wing(planes));
  const run = plan.battles.map((b, i) => compile(b, plan.force, sample.nodes[i], wings, random, sample.mode));
  for (let round = 0; round < count; round++) {
    for (const wing of wings) wing.reset();
    for (const fight of run) fight();
    for (const wing of wings) {
      for (let k = 0; k < wing.planes.length; k++) sample.bauxite += (wing.planes[k].count - wing.counts[k]) * 5;
    }
  }
  sample.trials += count;
  sample.seed = seed >>> 0;
  return sample;
}

export function probability(stat: PhaseStats, threshold: number): number | undefined {
  const total = stat.states.reduce((s, n) => s + n, 0);
  if (total === 0 || total === stat.states[5]) return undefined;
  return stat.states.slice(0, threshold + 1).reduce((s, n) => s + n, 0) / total;
}
