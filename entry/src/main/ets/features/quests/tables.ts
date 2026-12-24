import type { QuestFormationDefinition, QuestFormationRule, QuestGoal, QuestGoalFile, QuestShipConstraint } from './types';

export interface QuestTables {
  goals: QuestGoalFile;
  formations: QuestFormationDefinition[];
  nations: Record<string, number[]>;
  license: string;
}

const EVENTS = new Set<string>([
  'battle_win', 'battle', 'battle_boss_win', 'sinking', 'battle_rank_s', 'battle_boss', 'sally',
  'battle_boss_win_rank_s', 'battle_boss_win_rank_a', 'practice', 'practice_win', 'practice_win_s',
  'practice_win_a', 'mission_success', 'supply', 'repair', 'create_ship', 'create_item', 'destroy_ship',
  'destory_item', 'remodel_item', 'remodel_ship', 'reach_mapcell',
]);
const GOAL_FIELDS = [
  'key', 'event', 'description', 'required', 'init', 'maparea', 'mapcell', 'flagshipId', 'secondshipId',
  'flagshiptype', 'flagshipclass', 'secondshipclass', 'escortshipId', 'escortshipIdAll', 'escortshiptype',
  'escortshipclass', 'banshiptype', 'fleetlimit', 'shipType', 'mission', 'slotitemType2', 'slotitemId',
  'materialShipType', 'materialShipMinCount', 'times',
];

function fields(value: object, keys: string[]): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(k => keys.includes(k));
}
function bounded(n: number, max: number, min: number = 1): boolean {
  return Number.isSafeInteger(n) && n >= min && n <= max;
}
function text(value: string): boolean {
  return typeof value === 'string' && value.length <= 256 && value.trim().length > 0;
}
function list<T>(a: T[], limit: number): boolean {
  return Array.isArray(a) && bounded(a.length, limit);
}
function numbers(a: number[]): boolean {
  return list(a, 256) && a.every(n => bounded(n, 1000000));
}
function strings(a: string[]): boolean {
  return list(a, 128) && a.every(text);
}
function constraint(a: QuestShipConstraint): boolean {
  return Array.isArray(a) && (a.length === 2 || (a.length === 3 && typeof a[2] === 'boolean')) &&
    numbers(a[0]) && bounded(a[1], 12);
}
function validGoal(g: QuestGoal): boolean {
  if (!fields(g, GOAL_FIELDS) || !EVENTS.has(g.event) || !text(g.key) || g.key.split('@')[0] !== g.event ||
    !bounded(g.required, 100000) || (g.init !== undefined && !bounded(g.init, g.required, 0)) ||
    (g.description !== undefined && !text(g.description)) || (g.mission !== undefined && !strings(g.mission)) ||
    (g.fleetlimit !== undefined && !bounded(g.fleetlimit, 12)) ||
    (g.materialShipMinCount !== undefined && (!g.materialShipType || !bounded(g.materialShipMinCount, 12)))) return false;
  for (const ids of [g.maparea, g.mapcell, g.flagshipId, g.secondshipId, g.flagshiptype, g.flagshipclass,
    g.secondshipclass, g.banshiptype, g.shipType, g.slotitemType2, g.slotitemId, g.materialShipType, g.times]) {
    if (ids !== undefined && !numbers(ids)) return false;
  }
  for (const groups of [g.escortshipId, g.escortshipIdAll, g.escortshiptype, g.escortshipclass]) {
    if (groups !== undefined && (!list(groups, 24) || !groups.every(constraint))) return false;
  }
  return true;
}

function validRule(r: QuestFormationRule, nations: string[]): boolean {
  if (!fields(r, ['舰', '舰型', '国籍', '位置', '等级', '大于等于', '小于等于', '等于'])) return false;
  const min = r.大于等于 === undefined ? 0 : r.大于等于;
  const max = r.小于等于 === undefined ? 12 : r.小于等于;
  return (r.舰 === undefined || strings(r.舰)) && (r.舰型 === undefined || numbers(r.舰型)) &&
    (r.国籍 === undefined || (strings(r.国籍) && r.国籍.every(n => nations.includes(n)))) &&
    (r.位置 === undefined || bounded(r.位置, 12)) && (r.等级 === undefined || bounded(r.等级, 999)) &&
    bounded(min, 12, 0) && bounded(max, 12, min) &&
    (r.等于 !== undefined ? bounded(r.等于, max, min) : r.大于等于 !== undefined || r.小于等于 !== undefined);
}

// Reject unknown predicates instead of accidentally treating them as unconstrained matches.
export function validateQuestTables(data: QuestTables): QuestTables {
  const { goals, formations, nations, license } = data;
  if (!fields(data, ['goals', 'formations', 'nations', 'license']) || !fields(goals, ['source', 'version', 'quests']) ||
    goals.source !== 'https://raw.githubusercontent.com/poooi/poi/master/assets/data/fcd/questgoal.json' ||
    !text(goals.version) || !/^\d{4}\/\d{2}\/\d{2}\/\d{2}$/.test(goals.version) ||
    !list(goals.quests, 4096) || !list(formations, 8192) || !nations || Array.isArray(nations) ||
    typeof nations !== 'object' || typeof license !== 'string' || license.length > 8192 ||
    !license.includes('version ' + goals.version) || !license.includes('Copyright (c) 2015-2021 poi contributors') ||
    !license.includes('Permission is hereby granted') || !license.trim().endsWith('SOFTWARE.')) {
    throw new Error('Invalid quest tables or license');
  }
  const ids = new Set<number>();
  for (const def of goals.quests) {
    if (!fields(def, ['id', 'type', 'resetInterval', 'goals']) || !bounded(def.id, 1000000) || ids.has(def.id) ||
      !([0, 1, 2, 3, 4, 8, 9].includes(def.type) || bounded(def.type, 112, 101)) ||
      ![0, 1].includes(def.resetInterval) || !list(def.goals, 64)) throw new Error('Invalid quest definition');
    ids.add(def.id);
    const keys = new Set<string>();
    for (const g of def.goals) {
      if (!validGoal(g) || keys.has(g.key)) throw new Error('Invalid quest goal ' + def.id);
      keys.add(g.key);
    }
  }
  const names = Object.keys(nations);
  const classes = new Set<number>();
  if (!list(names, 128)) throw new Error('Invalid quest nations');
  for (const name of names) {
    if (!text(name) || !numbers(nations[name])) throw new Error('Invalid quest nation');
    for (const id of nations[name]) {
      if (classes.has(id)) throw new Error('Ambiguous ship class');
      classes.add(id);
    }
  }
  // Repeated IDs describe alternative formations. Some quests only have formation data.
  for (const row of formations) {
    if (!fields(row, ['ID', '要求']) || !bounded(row.ID, 1000000) || !list(row.要求, 32) ||
      !row.要求.every(rule => validRule(rule, names))) throw new Error('Invalid quest formation');
  }
  return data;
}
