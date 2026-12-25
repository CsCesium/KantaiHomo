import type { OpeningAswIndex } from './openingAswIndex';
import { detectAacis } from '../calc/aaci';
import type { DetectedAaci } from '../calc/aaci';
import {
  SlotItemAircraftCategory,
  SlotItemBookCategory,
  SlotItemEquipType,
  SlotItemIconId,
  SlotItemMajorType,
  SlotItemMaster,
  SlotItemMasterStats,
  ShipType,
  isCarrierType,
  isSubmarineType,
} from '../../domain/models';

const AACI_TAG = '対空CI';
const NIGHT_CI_TAG = '夜戦CI';
const OPENING_ASW_TAG = '先制対潜';

const EMPTY_STATS: SlotItemMasterStats = {
  hp: 0,
  armor: 0,
  firepower: 0,
  torpedo: 0,
  speed: 0,
  bomb: 0,
  aa: 0,
  asw: 0,
  hit: 0,
  evasion: 0,
  los: 0,
  luck: 0,
};

export interface ShipCapabilityTagContext {
  shipMasterId: number;
  stype: number;
  ctype: number;
  aswCur: number;
  slots: number[];
  onslot: number[];
  exSlot: number;
  slotItemIndex: Map<number, number>;
  slotItemEquipTypes: Map<number, number>;
  slotItemIconTypes: Map<number, number>;
  slotItemLos: Map<number, number>;
  slotItemAa: Map<number, number>;
  slotItemAsw: Map<number, number>;
  slotItemNames: Map<number, string>;
}

interface EquippedMaster {
  master: SlotItemMaster;
  onslot: number;
}

function toSlotItemMaster(uid: number, ctx: ShipCapabilityTagContext): SlotItemMaster | null {
  const masterId = ctx.slotItemIndex.get(uid);
  if (masterId === undefined) {
    return null;
  }

  return {
    id: masterId,
    sortNo: 0,
    name: ctx.slotItemNames.get(masterId) ?? '',
    type: {
      major: SlotItemMajorType.Unknown,
      book: SlotItemBookCategory.Unknown,
      equipType: (ctx.slotItemEquipTypes.get(masterId) ?? SlotItemEquipType.Unknown) as SlotItemEquipType,
      iconId: (ctx.slotItemIconTypes.get(masterId) ?? SlotItemIconId.Unknown) as SlotItemIconId,
      aircraft: SlotItemAircraftCategory.NonAircraft,
    },
    rarity: 0,
    range: 0,
    stats: {
      ...EMPTY_STATS,
      aa: ctx.slotItemAa.get(masterId) ?? 0,
      asw: ctx.slotItemAsw.get(masterId) ?? 0,
      los: ctx.slotItemLos.get(masterId) ?? 0,
    },
    broken: [],
    updatedAt: 0,
  };
}

function collectEquips(ctx: ShipCapabilityTagContext): EquippedMaster[] {
  const equips: EquippedMaster[] = [];
  for (let i = 0; i < ctx.slots.length; i++) {
    const uid = ctx.slots[i];
    if (uid <= 0) {
      continue;
    }
    const master = toSlotItemMaster(uid, ctx);
    if (master !== null) {
      equips.push({ master, onslot: i < ctx.onslot.length ? ctx.onslot[i] : 0 });
    }
  }
  if (ctx.exSlot > 0) {
    const master = toSlotItemMaster(ctx.exSlot, ctx);
    if (master !== null) {
      equips.push({ master, onslot: 0 });
    }
  }
  return equips;
}

function collectMasters(equips: EquippedMaster[]): SlotItemMaster[] {
  return equips.map(equip => equip.master);
}

function countEquipTypes(masters: SlotItemMaster[], types: ReadonlySet<SlotItemEquipType>): number {
  let count = 0;
  for (const master of masters) {
    if (types.has(master.type.equipType)) {
      count++;
    }
  }
  return count;
}

function hasIcon(masters: SlotItemMaster[], iconId: SlotItemIconId): boolean {
  return masters.some(master => master.type.iconId === iconId);
}

function nameContains(name: string, fragments: string[]): boolean {
  return fragments.some(fragment => name.indexOf(fragment) >= 0);
}

function supportsNightCutIn(stype: number, masters: SlotItemMaster[]): boolean {
  const mainGunTypes: ReadonlySet<SlotItemEquipType> = new Set([
    SlotItemEquipType.SmallCaliberMainGun,
    SlotItemEquipType.MediumCaliberMainGun,
    SlotItemEquipType.LargeCaliberMainGun,
    SlotItemEquipType.LargeCaliberMainGunII,
  ]);
  const torpedoTypes: ReadonlySet<SlotItemEquipType> = new Set([
    SlotItemEquipType.Torpedo,
    SlotItemEquipType.SubmarineTorpedo,
  ]);
  const radarTypes: ReadonlySet<SlotItemEquipType> = new Set([
    SlotItemEquipType.SmallRadar,
    SlotItemEquipType.LargeRadar,
    SlotItemEquipType.LargeRadarII,
  ]);

  const shipType = stype as ShipType;
  const mainGunCount = countEquipTypes(masters, mainGunTypes);
  const torpedoCount = countEquipTypes(masters, torpedoTypes);
  const secondaryCount = countEquipTypes(masters, new Set([SlotItemEquipType.SecondaryGun]));
  const radarCount = countEquipTypes(masters, radarTypes);
  const lookoutCount = countEquipTypes(masters, new Set([SlotItemEquipType.SurfaceShipPersonnel]));
  const hasNightAircraft = hasIcon(masters, SlotItemIconId.NightFighter) || hasIcon(masters, SlotItemIconId.NightAttacker);

  if (isCarrierType(shipType)) {
    return hasNightAircraft;
  }
  if (isSubmarineType(shipType)) {
    return torpedoCount >= 2;
  }

  if (torpedoCount >= 2) {
    return true;
  }
  if (mainGunCount >= 3 || (mainGunCount >= 2 && secondaryCount >= 1)) {
    return true;
  }
  if (mainGunCount >= 1 && secondaryCount >= 1) {
    return true;
  }
  if (mainGunCount >= 1 && torpedoCount >= 1) {
    return true;
  }
  if (shipType === ShipType.DD && mainGunCount >= 1 && torpedoCount >= 1 && radarCount >= 1) {
    return true;
  }
  return shipType === ShipType.DD && torpedoCount >= 2 && (mainGunCount >= 1 || lookoutCount >= 1);
}

function hasEquip(equips: EquippedMaster[], predicate: (master: SlotItemMaster) => boolean): boolean {
  return equips.some(equip => predicate(equip.master));
}

function hasEmbarkedEquip(equips: EquippedMaster[], predicate: (master: SlotItemMaster) => boolean): boolean {
  return equips.some(equip => equip.onslot > 0 && predicate(equip.master));
}

function whiteboardAswTotal(equips: EquippedMaster[]): number {
  return equips.reduce((sum, equip) => sum + equip.master.stats.asw, 0);
}

function isSonar(master: SlotItemMaster): boolean {
  return master.type.equipType === SlotItemEquipType.Sonar || master.type.equipType === SlotItemEquipType.LargeSonar;
}

function isZeroSonar(master: SlotItemMaster): boolean {
  return isSonar(master) && nameContains(master.name, ['零式水中', '零式水听', '零式水聴']);
}

function isDepthCharge(master: SlotItemMaster): boolean {
  return master.type.equipType === SlotItemEquipType.DepthCharge;
}

function isAutogyro(master: SlotItemMaster): boolean {
  return master.type.equipType === SlotItemEquipType.Autogyro;
}

function isAswPatrol(master: SlotItemMaster): boolean {
  return master.type.equipType === SlotItemEquipType.AntiSubPatrol;
}

function isCarrierTorpedo(master: SlotItemMaster): boolean {
  return master.type.equipType === SlotItemEquipType.CarrierTorpedoBomber;
}

function isCarrierDiveBomber(master: SlotItemMaster): boolean {
  return master.type.equipType === SlotItemEquipType.CarrierDiveBomber ||
    master.type.equipType === SlotItemEquipType.JetFighterBomber;
}

function isSeaplaneBomber(master: SlotItemMaster): boolean {
  return master.type.equipType === SlotItemEquipType.SeaplaneBomber;
}

function isAswAircraftAtLeast(master: SlotItemMaster, asw: number): boolean {
  return (isCarrierTorpedo(master) && master.stats.asw >= asw) || isAswPatrol(master) || isAutogyro(master);
}

function isCarrierAttackOrDiveAswAtLeast(master: SlotItemMaster, asw: number): boolean {
  return (isCarrierTorpedo(master) || isCarrierDiveBomber(master)) && master.stats.asw >= asw;
}

function isStandardAsw100Ship(shipType: ShipType, shipMasterId: number, rules: OpeningAswIndex): boolean {
  return shipType === ShipType.DD ||
    shipType === ShipType.CL ||
    shipType === ShipType.CT ||
    shipType === ShipType.CLT ||
    shipType === ShipType.AO ||
    rules.standardExtra.has(shipMasterId);
}

function supportsCommonCvlOpeningAsw(aswCur: number, equips: EquippedMaster[]): boolean {
  // Equipped slots already passed the game's equip restrictions. This also
  // covers new carriers (e.g. Independence Flight II) that can mount small sonar.
  const sonarOk = hasEquip(equips, isSonar);
  // Opening ASW remains possible even after the aircraft slot is wiped out.
  const hasAsw7Aircraft = hasEquip(equips, master => isAswAircraftAtLeast(master, 7));
  const hasAsw1AttackAircraft = hasEquip(equips, master => isCarrierAttackOrDiveAswAtLeast(master, 1));

  if (aswCur >= 50 && sonarOk && hasAsw7Aircraft) {
    return true;
  }
  if (aswCur >= 65 && hasAsw7Aircraft) {
    return true;
  }
  return aswCur >= 100 && sonarOk && hasAsw1AttackAircraft;
}

function supportsOpeningAsw(ctx: ShipCapabilityTagContext, equips: EquippedMaster[], rules: OpeningAswIndex): boolean {
  const shipType = ctx.stype as ShipType;
  const shipMasterId = ctx.shipMasterId;
  const aswCur = ctx.aswCur;

  if (rules.unconditional.has(shipMasterId)) {
    return true;
  }

  if (isStandardAsw100Ship(shipType, shipMasterId, rules)) {
    if (rules.requireEmbarkedAttackAsw.has(shipMasterId) &&
        hasEmbarkedEquip(equips, master => isCarrierTorpedo(master) || isCarrierDiveBomber(master)) &&
        !hasEmbarkedEquip(equips, master => isCarrierAttackOrDiveAswAtLeast(master, 1))) return false;
    return aswCur >= 100 && hasEquip(equips, isSonar);
  }

  if (shipType === ShipType.DE && !rules.escortExcluded.has(shipMasterId)) {
    return (aswCur >= 60 && hasEquip(equips, isSonar)) ||
      (aswCur >= 75 && whiteboardAswTotal(equips) >= 4);
  }

  if (rules.specialCarrier.has(shipMasterId)) {
    return hasEquip(equips, master =>
      (isCarrierTorpedo(master) || isCarrierDiveBomber(master) || isAswPatrol(master) || isAutogyro(master)) &&
        master.stats.asw >= 1);
  }

  if (shipType === ShipType.CVL) {
    return !rules.lightCarrierExcluded.has(shipMasterId) && supportsCommonCvlOpeningAsw(aswCur, equips);
  }

  if (rules.seaplaneOrDepthCharge.has(shipMasterId)) {
    return aswCur >= 100 &&
      hasEquip(equips, isSonar) &&
      (hasEmbarkedEquip(equips, master => isSeaplaneBomber(master) || isAutogyro(master)) ||
        hasEquip(equips, isDepthCharge));
  }

  if (rules.diveOrPatrol.has(shipMasterId)) {
    return aswCur >= 100 &&
      hasEquip(equips, isSonar) &&
      hasEmbarkedEquip(equips, master =>
        (isCarrierDiveBomber(master) || isAutogyro(master) || isAswPatrol(master)) && master.stats.asw >= 1);
  }

  if (rules.seaplaneOrRotor.has(shipMasterId)) {
    return aswCur >= 100 &&
      hasEquip(equips, isSonar) &&
      hasEmbarkedEquip(equips, master => isSeaplaneBomber(master) || isAutogyro(master));
  }

  if (rules.rotorCount.has(shipMasterId)) {
    const kaObservationCount = equips.filter(equip =>
      rules.ka.has(equip.master.id)).length;
    const s51Count = equips.filter(equip =>
      rules.s51.has(equip.master.id)).length;
    return kaObservationCount >= 2 || s51Count >= 1;
  }

  return false;
}

export function buildShipCapabilityTags(ctx: ShipCapabilityTagContext, rules: OpeningAswIndex | null): string[] {
  const equips = collectEquips(ctx);
  const tags: string[] = [];

  if (detectShipAaciDetails(ctx).length > 0) {
    tags.push(AACI_TAG);
  }
  // if (supportsNightCutIn(ctx.stype, masters)) {
  //   tags.push(NIGHT_CI_TAG);
  // }
  if (rules && supportsOpeningAsw(ctx, equips, rules)) {
    tags.push(OPENING_ASW_TAG);
  }

  return tags;
}

export function detectShipAaciDetails(ctx: ShipCapabilityTagContext): DetectedAaci[] {
  return detectAacis(ctx.shipMasterId, ctx.stype, ctx.ctype, collectMasters(collectEquips(ctx)));
}
