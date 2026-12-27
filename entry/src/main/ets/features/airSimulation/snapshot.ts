import type { GameState, ShipState } from '../state/type';
import type { SlotItemMaster } from '../../domain/models/struct/slotitem';
import {
  calcFleetLoS,
  calcShipLoS,
  calcEquipLoSInfo,
  calcLoSScore,
  calcHQLevelPenalty,
} from '../calc/los/los_calculator';
import { HQLevelCoefficient } from '../calc/los/los_types';
import { REDUCED_HQ_OFFSET } from '../calc/los/branchIndex';
import { calcSlotFighterPower, isAirCombatEquip } from '../calc/air/fighter_power';
import {
  calcLbasDistance,
  getLbasSlotSize,
  isLbasReconType,
  getLbasSortieReconBonus,
  calcLbasSortieFighterPowerRange,
} from '../calc/air/lbas_fighter_power';
import { detectAacis, calcSingleAaciRate, isAirRadar } from '../calc/aaci';
import { aaciShipsReady } from '../calc/aaci/shipIndex';
import { aaciParametersReady } from '../calc/aaci/aaci_types';
import { RouteFleet, RouteShip } from '../routePrediction/fleet';
import { baseKey, Draft, effective, Position } from './inventory';
import type { Force, Plane } from './model';

export interface Snapshot {
  fleet: RouteFleet;
  force: Force;
  radii: Record<string, number>;
}
export interface Setup {
  decks: number[];
  area: number;
  full: boolean;
  upper: boolean;
  virtual: boolean;
}
interface Mount {
  item: SlotItemMaster;
  level: number;
  skill: number;
  uid: number;
}
function mount(state: Readonly<GameState>, uid: number): Mount {
  const id = state.slotItemIndex.get(uid);
  if (!id || !state.slotItemEquipTypes.get(id) || !state.slotItemAa.has(id)) throw Error('装备数据未同步 #' + uid);
  const item: SlotItemMaster = {
    id,
    name: state.slotItemNames.get(id) ?? '#' + id,
    sortNo: 0,
    rarity: 0,
    range: 0,
    updatedAt: 0,
    broken: [],
    type: {
      major: 0,
      book: 0,
      equipType: state.slotItemEquipTypes.get(id)!,
      iconId: state.slotItemIconTypes.get(id) ?? 0,
      aircraft: 0,
    },
    stats: {
      hp: 0,
      armor: 0,
      firepower: 0,
      torpedo: 0,
      speed: 0,
      bomb: 0,
      asw: 0,
      luck: 0,
      aa: state.slotItemAa.get(id)!,
      hit: state.slotItemHit.get(id) ?? 0,
      evasion: state.slotItemEvasion.get(id) ?? 0,
      los: state.slotItemLos.get(id) ?? 0,
    },
    distance: state.slotItemDistance.get(id) ?? 0,
  };
  return { uid, item, level: state.slotItemLevels.get(uid) ?? 0, skill: state.slotItemAlvs.get(uid) ?? 0 };
}

export function virtualSpeed(
  base: number,
  master: number,
  type: number,
  family: number,
  items: { id: number; level: number }[]
): number {
  const turbine = items.some((i) => i.id === 33);
  const high = items.filter((i) => i.id === 87);
  const improved = high.filter((i) => i.level >= 7).length;
  const boilers = high.length + items.filter((i) => i.id === 34).length;
  const boost = turbine && boilers > 0;
  const plus = turbine && (high.length >= 2 || boilers >= 3);
  if (base === 10) {
    const fast = [22, 81, 43, 33, 31, 9, 139, 140].includes(family) || [951, 1031, 1040].includes(master);
    const agile = [41, 17, 25, 6, 65, 37].includes(family) || [181, 404, 331, 1035, 1071].includes(master);
    if (fast) return improved >= 2 || (boost && (high.length || boilers >= 2)) ? 20 : improved || boost ? 15 : 10;
    if (!boost) return 10;
    if (agile) return high.length && boilers >= 2 ? 20 : 15;
    return plus && type !== 16 && ![3, 87].includes(family) ? 20 : 15;
  }
  if (base !== 5) return base;
  if (family === 37 || [541, 573].includes(master)) {
    if (boost && (improved >= 2 || (high.length && boilers >= 3))) return 20;
    if (boost && (improved || (high.length && boilers >= 2))) return 15;
    return boost ? 10 : 5;
  }
  if ([894, 899].includes(master) && high.length) return turbine ? (high.length >= 2 ? 20 : 15) : 10;
  if ([561, 681, 623].includes(master)) return plus ? 15 : turbine ? 10 : 5;
  if (family === 109 || master === 979)
    return turbine && (high.length || boilers >= 3) ? 15 : boost || high.length ? 10 : 5;
  if (plus && ![13, 14].includes(type) && ![45, 49, 60, 141].includes(family)) return 15;
  return boost ? 10 : 5;
}

function aircraft(
  m: Mount,
  position: Position,
  owner: string,
  actual: number | undefined,
  options: Setup,
  force: Force,
  escort = false
): Plane {
  const type = m.item.type.equipType;
  const changed = position.equipped !== m.uid;
  const full = options.full || changed;
  const capacity = position.base && (changed || !position.capacity) ? getLbasSlotSize(type) : position.capacity;
  if (changed && capacity !== undefined) force.warnings.push(position.label + ' 换装按满载估算');
  if (full && capacity === undefined) force.warnings.push(position.label + ' 无满载资料，按该槽现存搭载估算');
  // Current aircraft are a known lower bound for the same position. An empty
  // slot without a master capacity gives no estimate for a newly mounted plane.
  const count = full ? (capacity ?? (changed && !actual ? undefined : actual)) : actual;
  if (count === undefined || !Number.isInteger(count) || count < 0 || count > 999)
    throw Error(position.label + ' 搭载数未知');
  const power = Array.from({ length: count + 1 }, (_, n) => {
    if (position.base) {
      const result = calcLbasSortieFighterPowerRange(m.item, n, m.level, m.skill);
      return options.upper ? result.max : result.min;
    }
    const result = calcSlotFighterPower(m.item, n, m.level, m.skill);
    return options.upper ? result.fighterPowerMax : result.fighterPowerMin;
  });
  return {
    type,
    count,
    power,
    owner,
    label: position.label + ' ' + m.item.name,
    escort,
    recon: getLbasSortieReconBonus(type, m.item.stats.los),
  };
}

function defense(
  ship: ShipState,
  originalAA: number,
  items: Mount[],
  force: Force,
  escort: boolean,
  flag: boolean,
  type: number,
  family: number
): void {
  let weight = Math.max(0, ship.aaCur - originalAA) / 2;
  let bonus = 0;
  for (const m of items) {
    const typeId = m.item.type.equipType;
    const aa = m.item.stats.aa;
    const stars = Math.sqrt(m.level);
    const angle = m.item.type.iconId === 16 || typeId === 36;
    const radar = [12, 13, 93].includes(typeId);
    const quality = aa >= 8 ? 1.5 : 1;
    if (angle) weight += aa * 2 + quality * stars;
    if (typeId === 21) weight += aa * 3 + 2 * quality * stars;
    if (radar) weight += aa * (typeId === 12 ? 1.5 : 1.8);
    bonus += aa * (angle ? 35 : typeId === 18 ? 60 : radar ? 40 : m.item.id === 9 ? 25 : 20);
    if (angle) bonus += 200 * quality * stars;
    if (radar && aa >= 2) bonus += 150 * stars;
  }
  force.guns.push({ weight: Math.floor(weight), fleet: Math.floor(bonus / 100), escort });
  const equipped = items.map((m) => m.item);
  for (const ci of detectAacis(ship.masterId, type, family, equipped)) {
    force.cuts.push({
      priority: ci.info.priority,
      fixed: ci.info.fixedBonus,
      multiplier: ci.info.variableBonus,
      rate: calcSingleAaciRate(
        ci,
        equipped.some((e) => isAirRadar(e)),
        ship.luckCur,
        flag
      ),
    });
  }
}

export function snapshot(state: Readonly<GameState>, slots: Position[], draft: Draft, options: Setup): Snapshot {
  if (!state.admiral || state.admiral.memberId !== draft.account) throw Error('请先同步母港');
  const force: Force = {
    guns: [],
    cuts: [],
    planes: [],
    bases: [],
    combined: options.decks.length > 1,
    warnings: [],
  };
  if (!aaciShipsReady() || !aaciParametersReady()) force.warnings.push('对空 CI 资料不可用，未计入击坠');
  const members: RouteShip[] = [];
  const los = [];
  const slotByKey = new Map<string, Position>();
  for (const s of slots) slotByKey.set(s.key, s);
  const edits = options.virtual ? draft.edits : [];
  for (const deck of options.decks) {
    const escort = force.combined && deck === 2;
    for (const uid of state.decks.find((d) => d.deckId === deck)?.shipUids ?? []) {
      if (uid <= 0) continue;
      const ship = state.ships.get(uid);
      if (!ship) throw Error('舰娘未同步');
      const items: Mount[] = [];
      let originalLoS = 0,
        originalAA = 0,
        changeSpeed = false;
      for (let i = 0; i <= ship.slotCount; i++) {
        const p = slotByKey.get('s' + uid + '/' + (i === ship.slotCount ? '增设' : String(i + 1)));
        if (!p) continue;
        const itemUid = effective(p, edits);
        const original = p.equipped ? mount(state, p.equipped).item : undefined;
        originalLoS += original?.stats.los ?? 0;
        originalAA += original?.stats.aa ?? 0;
        if (itemUid !== p.equipped && original?.type.equipType === 17) changeSpeed = true;
        if (!itemUid) continue;
        const m = mount(state, itemUid);
        items.push(m);
        const type = m.item.type.equipType;
        if (type === 17 && itemUid !== p.equipped) changeSpeed = true;
        if (isAirCombatEquip(type, m.item.stats.aa)) {
          force.planes.push(aircraft(m, p, ship.name + ' #' + uid, ship.onslot[i], options, force, escort));
        }
      }
      const type = state.shipMasterStype.get(ship.masterId) ?? 0;
      const family = state.shipMasterCtype.get(ship.masterId) ?? 0;
      if (!type) throw Error('舰种数据未同步');
      defense(ship, originalAA, items, force, escort, members.length === 0, type, family);
      const equipment = items.map((m) => ({ id: m.item.id, type: m.item.type.equipType, level: m.level }));
      const speed = changeSpeed
        ? virtualSpeed(
            state.shipMasterSoku.get(ship.masterId) ?? ship.speed,
            ship.masterId,
            type,
            family,
            equipment
          )
        : ship.speed;
      if (changeSpeed) force.warnings.push(ship.name + ' 改装航速推算');
      members.push({ name: state.shipMasterNames.get(ship.masterId) ?? ship.name, type, speed, equipment });
      los.push(
        calcShipLoS(
          uid,
          ship.masterId,
          Math.max(0, ship.scoutCur - originalLoS),
          0,
          items.map((m) => calcEquipLoSInfo(m.item.id, m.item.type.equipType, m.item.stats.los, m.level))
        )
      );
    }
  }
  if (!members.length) throw Error('舰队为空');
  force.cuts.sort((a, b) => b.priority - a.priority);
  const level = state.admiral.level;
  const fleet = calcFleetLoS(options.decks[0], los);
  const scores = [1, 2, 3, 4].map((c) => calcLoSScore(fleet, c, level).losScore);
  const correction =
    calcHQLevelPenalty(level) - calcHQLevelPenalty(level, HQLevelCoefficient.Reduced) - REDUCED_HQ_OFFSET;
  const radii: Record<string, number> = {};
  for (const b of state.lbases.filter((v) => v.areaId === options.area)) {
    const key = baseKey(b.areaId, b.baseId);
    const assign = draft.assignments[key];
    const active = (options.virtual ? assign?.active : undefined) ?? b.actionKind === 1;
    const planes: Plane[] = [];
    if (!active) {
      radii[key] = b.distanceBase > 0 ? b.distanceBase + b.distanceBonus : 0;
      continue;
    }
    const distances = [];
    let changed = false;
    for (let i = 1; i <= 4; i++) {
      const p = slotByKey.get(key + '/' + i)!;
      const id = effective(p, edits);
      changed ||= id !== p.equipped;
      if (!id) continue;
      const m = mount(state, id);
      distances.push({ distance: m.item.distance ?? 0, isRecon: isLbasReconType(m.item.type.equipType) });
      planes.push(aircraft(m, p, key, b.squadrons.find((s) => s.squadronId === i)?.count, options, force));
    }
    const radius =
      !changed && b.distanceBase > 0
        ? b.distanceBase + b.distanceBonus
        : distances.some((d) => d.distance <= 0)
          ? 0
          : calcLbasDistance(distances).extendedDistance;
    radii[key] = radius;
    force.bases.push({ id: b.baseId, radius, planes, targets: assign?.targets.slice() ?? ['', ''] });
  }
  return { fleet: new RouteFleet(members, scores, correction), force, radii };
}
