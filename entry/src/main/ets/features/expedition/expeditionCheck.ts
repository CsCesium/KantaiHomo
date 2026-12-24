import { SlotItemEquipType } from '../../domain/models/struct/slotitem';
import type { GameState, ShipState } from '../state';

import type { ExpeditionRequirement, ExpeditionShiptypeRule } from './expeditionRules';
export type { ExpeditionRequirement, ExpeditionShiptypeRule } from './expeditionRules';

export interface ExpeditionFleetSummary {
  deckId: number;
  shipCount: number;
  flagshipLv: number;
  flagshipShiptype: number;
  levelSum: number;
  firepower: number;
  aa: number;
  asw: number;
  los: number;
  drumCount: number;
  drumCarrierCount: number;
  sparkledCount: number;
  allSparkled: boolean;
  higherLevelThanFlagshipCount: number;
}

export interface ExpeditionSchemeCheck {
  text: string;
  ok: boolean;
}

export interface ExpeditionCheckItem {
  label: string;
  ok: boolean;
  schemes: ExpeditionSchemeCheck[];
}

export interface ExpeditionBigSuccessResult {
  kind: string;
  rate: number;
  rawRate: number;
  ok: boolean;
  note: string;
  items: ExpeditionCheckItem[];
}

export interface ExpeditionCheckResult {
  deckId: number;
  ok: boolean;
  missing: string[];
  items: ExpeditionCheckItem[];
  summary: ExpeditionFleetSummary;
  bigSuccess: ExpeditionBigSuccessResult;
}

const DRUM_MASTER_ID = 75;
const SPARKLE_COND = 50;
const CVE_SHIPTYPE = 27;

const KNOWN_AREAS: Set<number> = new Set([1, 2, 3, 4, 5, 7]);

const CVE_NAME_PARTS: string[] = [
  '大鷹',
  '神鷹',
  '雲鷹',
  '鳳鷹',
  'Gambier Bay',
  'Langley',
  '瑞鳳改二乙',
];

const SHIPTYPE_LABELS: Record<number, string> = {
  1: '海防',
  2: '驱逐',
  3: '轻巡',
  4: '雷巡',
  5: '重巡',
  6: '航巡',
  7: '轻母',
  8: '高战',
  9: '战舰',
  10: '航战',
  11: '正母',
  13: '潜水',
  14: '潜母',
  16: '水母',
  18: '装母',
  20: '潜母艦',
  21: '练巡',
  27: '护卫空母',
};

function activeSlotUids(ship: ShipState): number[] {
  const result: number[] = [];
  for (let i = 0; i < ship.slotCount; i++) {
    const uid = ship.slots[i] ?? -1;
    if (uid > 0) result.push(uid);
  }
  if (ship.exSlot > 0) result.push(ship.exSlot);
  return result;
}

function isAswIgnoredRecon(equipType: number): boolean {
  return equipType === SlotItemEquipType.CarrierRecon
    || equipType === SlotItemEquipType.CarrierReconII
    || equipType === SlotItemEquipType.SeaplaneRecon
    || equipType === SlotItemEquipType.SeaplaneBomber
    || equipType === SlotItemEquipType.SeaplaneFighter
    || equipType === SlotItemEquipType.LargeFlyingBoat;
}

function shipIgnoredReconAsw(ship: ShipState, st: Readonly<GameState>): number {
  let total = 0;
  for (const uid of activeSlotUids(ship)) {
    const masterId = st.slotItemIndex.get(uid);
    if (masterId === undefined) continue;
    const equipType = st.slotItemEquipTypes.get(masterId) ?? 0;
    if (isAswIgnoredRecon(equipType)) {
      total += st.slotItemAsw.get(masterId) ?? 0;
    }
  }
  return total;
}

function countDrums(ship: ShipState, st: Readonly<GameState>): number {
  let count = 0;
  for (const uid of activeSlotUids(ship)) {
    if ((st.slotItemIndex.get(uid) ?? 0) === DRUM_MASTER_ID) {
      count++;
    }
  }
  return count;
}

function isCveShip(ship: ShipState, st: Readonly<GameState>): boolean {
  const stype = st.shipMasterStype.get(ship.masterId) ?? 0;
  if (stype !== 7) return false;
  for (const part of CVE_NAME_PARTS) {
    if (ship.name.indexOf(part) >= 0) return true;
  }
  return false;
}

function shiptypeOf(ship: ShipState, st: Readonly<GameState>): number {
  return isCveShip(ship, st) ? CVE_SHIPTYPE : (st.shipMasterStype.get(ship.masterId) ?? 0);
}

function shipMatchesType(ship: ShipState, typeId: number, st: Readonly<GameState>): boolean {
  if (typeId === CVE_SHIPTYPE) return isCveShip(ship, st);
  return (st.shipMasterStype.get(ship.masterId) ?? 0) === typeId;
}

function groupCandidates(
  group: ExpeditionShiptypeRule,
  ships: ReadonlyArray<ShipState>,
  st: Readonly<GameState>,
): number[] {
  const result: number[] = [];
  for (let i = 0; i < ships.length; i++) {
    for (const typeId of group.shiptype) {
      if (shipMatchesType(ships[i], typeId, st)) {
        result.push(i);
        break;
      }
    }
  }
  return result;
}

function chooseCandidates(
  candidates: ReadonlyArray<number>,
  needed: number,
  start: number,
  used: ReadonlySet<number>,
  picked: Set<number>,
  onChosen: (nextUsed: Set<number>) => boolean,
): boolean {
  if (picked.size >= needed) {
    const next = new Set<number>(used);
    picked.forEach(v => next.add(v));
    return onChosen(next);
  }
  for (let i = start; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (used.has(candidate) || picked.has(candidate)) continue;
    picked.add(candidate);
    if (chooseCandidates(candidates, needed, i + 1, used, picked, onChosen)) {
      return true;
    }
    picked.delete(candidate);
  }
  return false;
}

function schemeMatches(
  scheme: ReadonlyArray<ExpeditionShiptypeRule>,
  ships: ReadonlyArray<ShipState>,
  st: Readonly<GameState>,
): boolean {
  if (scheme.length === 0) return true;
  const groups = scheme
    .map(group => ({ group, candidates: groupCandidates(group, ships, st) }))
    .sort((a, b) => a.candidates.length - b.candidates.length);

  for (const info of groups) {
    if (info.candidates.length < info.group.count) return false;
  }

  const assign = (idx: number, used: Set<number>): boolean => {
    if (idx >= groups.length) return true;
    const info = groups[idx];
    return chooseCandidates(
      info.candidates,
      info.group.count,
      0,
      used,
      new Set<number>(),
      (nextUsed: Set<number>): boolean => assign(idx + 1, nextUsed),
    );
  };
  return assign(0, new Set<number>());
}

function compositionSchemes(req: ExpeditionRequirement): ExpeditionShiptypeRule[][] {
  if (req.required_shiptype_schemes && req.required_shiptype_schemes.length > 0) {
    return req.required_shiptype_schemes;
  }
  return [req.required_shiptypes ?? []];
}

function summarizeFleet(deckId: number, st: Readonly<GameState>): ExpeditionFleetSummary {
  const deck = st.decks.find(d => d.deckId === deckId);
  const ships: ShipState[] = deck
    ? deck.shipUids
      .filter(uid => uid > 0)
      .map(uid => st.ships.get(uid))
      .filter((ship): ship is ShipState => ship !== undefined)
    : [];

  let firepower = 0;
  let aa = 0;
  let asw = 0;
  let los = 0;
  let levelSum = 0;
  let drumCount = 0;
  let drumCarrierCount = 0;
  let sparkledCount = 0;
  const flagshipLv = ships[0]?.level ?? 0;

  for (const ship of ships) {
    firepower += Math.max(0, ship.fireCur || 0);
    aa += Math.max(0, ship.aaCur || 0);
    asw += Math.max(0, (ship.aswCur || 0) - shipIgnoredReconAsw(ship, st));
    los += Math.max(0, ship.scoutCur || 0);
    levelSum += Math.max(0, ship.level || 0);
    const shipDrums = countDrums(ship, st);
    drumCount += shipDrums;
    if (shipDrums > 0) drumCarrierCount++;
    if (ship.cond >= SPARKLE_COND) sparkledCount++;
  }

  return {
    deckId,
    shipCount: ships.length,
    flagshipLv,
    flagshipShiptype: ships.length > 0 ? shiptypeOf(ships[0], st) : 0,
    levelSum,
    firepower,
    aa,
    asw,
    los,
    drumCount,
    drumCarrierCount,
    sparkledCount,
    allSparkled: ships.length > 0 && sparkledCount === ships.length,
    higherLevelThanFlagshipCount: ships.filter(ship => ship.level > flagshipLv).length,
  };
}

function capRate(rawRate: number): number {
  if (!Number.isFinite(rawRate) || rawRate < 0) return 0;
  return Math.min(100, rawRate);
}

function normalizedRate(score: number): number {
  return Math.round(score / 0.0099) / 100;
}

function checkItem(label: string, ok: boolean): ExpeditionCheckItem {
  return { label, ok, schemes: [] };
}

function evalBigSuccess(req: ExpeditionRequirement, summary: ExpeditionFleetSummary): ExpeditionBigSuccessResult {
  const sparkleItem = checkItem(
    `全员闪烁（士气≥${SPARKLE_COND}）：${summary.sparkledCount}/${summary.shipCount}`,
    summary.allSparkled,
  );

  if (req.big_success.kind === 'drum') {
    const overdrum = req.big_success;
    let score = 0;
    if (summary.drumCount >= overdrum.max) {
      score = summary.sparkledCount * 15 + 40;
    } else if (overdrum.min === 0) {
      score = summary.sparkledCount * 15 + 20;
    } else if (summary.drumCount >= overdrum.min) {
      score = summary.sparkledCount * 15 + 5;
    }
    const rawRate = normalizedRate(score);
    return {
      kind: 'drum',
      rate: capRate(rawRate),
      rawRate,
      ok: rawRate >= 100,
      note: `鼓${summary.drumCount}/${overdrum.max}`,
      items: [
        checkItem(`鼓桶携带数达到${overdrum.max}（当前${summary.drumCount}）`, summary.drumCount >= overdrum.max),
        sparkleItem,
      ],
    };
  }

  if (req.big_success.kind === 'flagship') {
    const score = summary.sparkledCount * 15 + 15
      + Math.floor(Math.sqrt(summary.flagshipLv) + summary.flagshipLv / 10);
    const rawRate = normalizedRate(score);
    const higherOk = summary.higherLevelThanFlagshipCount === 0;
    return {
      kind: 'flagship',
      rate: capRate(rawRate),
      rawRate,
      ok: rawRate >= 100 && higherOk,
      note: higherOk ? '旗舰型' : '有高Lv僚舰',
      items: [
        sparkleItem,
        checkItem('无等级高于旗舰的僚舰', higherOk),
      ],
    };
  }

  // 普通远征：大成功只能由全员闪烁触发，未全闪时大成功率直接归零
  const guaranteed = summary.shipCount > 0 && summary.allSparkled;
  return {
    kind: 'normal',
    rate: guaranteed ? 100 : 0,
    rawRate: guaranteed ? 100 : 0,
    ok: guaranteed,
    note: guaranteed ? '全闪' : '需全闪',
    items: [sparkleItem],
  };
}

function checkMinRequirement(
  missing: string[],
  items: ExpeditionCheckItem[],
  shortLabel: string,
  verboseLabel: string,
  actual: number,
  required: number,
): void {
  if (required <= 0) return;
  const ok = actual >= required;
  if (!ok) {
    missing.push(`${shortLabel}${actual}/${required}`);
  }
  items.push(checkItem(`${verboseLabel}至少为${required}（当前${actual}）`, ok));
}

export function evaluateExpedition(
  req: ExpeditionRequirement,
  deckId: number,
  st: Readonly<GameState>,
): ExpeditionCheckResult {
  const deck = st.decks.find(d => d.deckId === deckId);
  const ships: ShipState[] = deck
    ? deck.shipUids
      .filter(uid => uid > 0)
      .map(uid => st.ships.get(uid))
      .filter((ship): ship is ShipState => ship !== undefined)
    : [];
  const summary = summarizeFleet(deckId, st);
  const missing: string[] = [];
  const items: ExpeditionCheckItem[] = [];

  if (!deck || ships.length === 0) {
    missing.push('无舰队');
    items.push(checkItem('舰队编入舰娘', false));
  }

  checkMinRequirement(missing, items, '旗Lv', '旗舰等级', summary.flagshipLv, req.flagship_lv);
  checkMinRequirement(missing, items, '舰数', '舰娘数', summary.shipCount, req.ship_count);
  checkMinRequirement(missing, items, '总Lv', '舰队总等级', summary.levelSum, req.fleet_lv);

  if (req.flagship_shiptype > 0) {
    const flagshipOk = ships.length > 0 && shipMatchesType(ships[0], req.flagship_shiptype, st);
    if (!flagshipOk) {
      missing.push(`旗舰${shiptypeLabel(req.flagship_shiptype)}`);
    }
    items.push(checkItem(`旗舰为${shiptypeLabel(req.flagship_shiptype)}`, flagshipOk));
  }

  const schemes = compositionSchemes(req).filter(scheme => scheme.length > 0);
  if (schemes.length > 0) {
    const schemeChecks: ExpeditionSchemeCheck[] = schemes.map((scheme): ExpeditionSchemeCheck => ({
      text: formatShiptypeRules(scheme),
      ok: schemeMatches(scheme, ships, st),
    }));
    const compositionOk = schemeChecks.some(check => check.ok);
    if (!compositionOk) {
      missing.push(schemes.length > 1 ? `编成（${schemes.length} 种方案均未满足）` : `编成${formatShiptypeRules(schemes[0])}`);
    }
    items.push({ label: '舰队构成', ok: compositionOk, schemes: schemeChecks });
  }

  checkMinRequirement(missing, items, '鼓舰', '携带鼓桶的舰娘数', summary.drumCarrierCount, req.drum_ship_count);
  checkMinRequirement(missing, items, '鼓桶', '鼓桶总数', summary.drumCount, req.drum_count);

  const extra = req.required_extra ?? {};
  checkMinRequirement(missing, items, '火力', '舰队火力', summary.firepower, extra.firepower ?? 0);
  checkMinRequirement(missing, items, '对空', '舰队对空', summary.aa, extra.aa ?? 0);
  checkMinRequirement(missing, items, '对潜', '舰队对潜', summary.asw, extra.asw ?? 0);
  checkMinRequirement(missing, items, '索敌', '舰队索敌', summary.los, extra.los ?? 0);

  const moraleReq = req.morale_min;
  if (moraleReq > 0) {
    const lowMorale = ships.filter(ship => ship.cond < moraleReq).length;
    if (lowMorale > 0) missing.push(`士气${moraleReq}+`);
    items.push(checkItem(
      lowMorale > 0 ? `全员士气至少为${moraleReq}（${lowMorale}舰不足）` : `全员士气至少为${moraleReq}`,
      lowMorale === 0,
    ));
  }

  const needSupply = ships.filter(ship => ship.needsResupply).length;
  if (needSupply > 0) missing.push(`补给${needSupply}`);
  items.push(checkItem(needSupply > 0 ? `舰队补给（${needSupply}舰未补给）` : '舰队补给', needSupply === 0));

  return {
    deckId,
    ok: missing.length === 0,
    missing,
    items,
    summary,
    bigSuccess: evalBigSuccess(req, summary),
  };
}

export function shiptypeLabel(typeId: number): string {
  return SHIPTYPE_LABELS[typeId] ?? `舰种${typeId}`;
}

export function formatShiptypeRules(rules: ReadonlyArray<ExpeditionShiptypeRule>): string {
  const parts: string[] = [];
  for (const rule of rules) {
    const types = rule.shiptype.map(shiptypeLabel).join('/');
    parts.push(`${types}${rule.count}`);
  }
  return parts.join(' ');
}

export function displayExpeditionName(req: ExpeditionRequirement): string {
  return req.name?.scn ?? req.name?.jp ?? req.name?.en ?? `远征 ${req.id}`;
}

export function isKnownExpeditionArea(area: number): boolean {
  return KNOWN_AREAS.has(area);
}

export function formatBigSuccessRate(rate: number): string {
  if (rate >= 99.95) return '100%';
  if (rate <= 0) return '0%';
  return `${rate.toFixed(1)}%`;
}

export function formatReward(req: ExpeditionRequirement): string {
  const resources: string[] = [];
  if (req.reward_fuel > 0) resources.push(`燃${req.reward_fuel}`);
  if (req.reward_bullet > 0) resources.push(`弹${req.reward_bullet}`);
  if (req.reward_steel > 0) resources.push(`钢${req.reward_steel}`);
  if (req.reward_alum > 0) resources.push(`铝${req.reward_alum}`);
  return resources.length > 0 ? resources.join(' ') : '无资源';
}

/** Both pages use the same alternatives. Ship-count and drum thresholds apply to every alternative. */
export function expeditionConditionLines(req: ExpeditionRequirement): string[] {
  const header = ['至少 ' + req.ship_count + ' 艘'];
  if (req.flagship_shiptype) header.push('旗舰 ' + shiptypeLabel(req.flagship_shiptype));
  if (req.flagship_lv) header.push('旗舰 Lv≥' + req.flagship_lv);
  if (req.fleet_lv) header.push('总 Lv≥' + req.fleet_lv);
  const lines = [header.join(' · ')];
  const schemes = compositionSchemes(req).filter(scheme => scheme.length > 0);
  schemes.forEach((scheme, i) => {
    const prefix = schemes.length === 1 ? '编成 ' : '方案 ' + (i + 1) + '  ';
    lines.push(prefix + formatShiptypeRules(scheme));
  });
  const extra = req.required_extra;
  const stats: string[] = [];
  if (extra.firepower) stats.push('火力≥' + extra.firepower);
  if (extra.aa) stats.push('对空≥' + extra.aa);
  if (extra.asw) stats.push('对潜≥' + extra.asw);
  if (extra.los) stats.push('索敌≥' + extra.los);
  if (req.morale_min) stats.push('全员士气≥' + req.morale_min);
  if (stats.length) lines.push(stats.join(' · '));
  const drums: string[] = [];
  if (req.drum_ship_count) drums.push('携带鼓桶的舰娘≥' + req.drum_ship_count);
  if (req.drum_count) drums.push('鼓桶总数≥' + req.drum_count);
  if (drums.length) lines.push(drums.join(' · '));
  const success = req.big_success;
  if (success.kind === 'drum') {
    const tiers = success.min ? success.min + ' / ' + success.max : String(success.max);
    lines.push('大成功参考 · 鼓桶档位 ' + tiers + '，结合闪烁舰数');
  } else if (success.kind === 'flagship') {
    lines.push('大成功参考 · 旗舰等级与闪烁舰数，僚舰等级不高于旗舰');
  } else {
    lines.push('大成功参考 · 全员闪烁');
  }
  return lines;
}
