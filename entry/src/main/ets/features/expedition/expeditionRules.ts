export interface ExpeditionName {
  jp?: string;
  ko?: string;
  en?: string;
  scn?: string;
  tcn?: string;
}

export interface ExpeditionRewardItem {
  itemtype: number;
  max_number: number;
}

export interface ExpeditionShiptypeRule {
  shiptype: number[];
  count: number;
}

export interface ExpeditionExtraRequirement {
  firepower?: number;
  aa?: number;
  asw?: number;
  los?: number;
}

export interface ExpeditionRequirement {
  id: number;
  code: string;
  area: number;
  name: ExpeditionName;
  reward_fuel: number;
  reward_bullet: number;
  reward_steel: number;
  reward_alum: number;
  reward_items: ExpeditionRewardItem[];
  flagship_lv: number;
  fleet_lv: number;
  flagship_shiptype: number;
  ship_count: number;
  drum_ship_count: number;
  drum_count: number;
  required_shiptypes: ExpeditionShiptypeRule[];
  required_shiptype_schemes?: ExpeditionShiptypeRule[][];
  required_extra: ExpeditionExtraRequirement;
  morale_min: number;
  big_success: { kind: 'normal' | 'flagship' } | { kind: 'drum'; min: number; max: number };
}

export interface ExpeditionTable {
  version: number;
  missions: ExpeditionRequirement[];
}

const COLUMNS = ['id', 'code', 'area', 'name', 'reward_fuel', 'reward_bullet', 'reward_steel', 'reward_alum',
  'reward_items', 'flagship_lv', 'fleet_lv', 'flagship_shiptype', 'ship_count', 'drum_ship_count', 'drum_count',
  'required_shiptypes', 'required_shiptype_schemes', 'required_extra', 'morale_min', 'big_success'];

function fields(data: object, allowed: string[]): boolean {
  return !!data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).every(k => allowed.includes(k));
}

function integer(n: number, max: number, min: number = 0): boolean {
  return Number.isSafeInteger(n) && n >= min && n <= max;
}

function label(s?: string): boolean {
  return typeof s === 'string' && s.trim().length > 0 && s.length <= 256;
}

function shipType(n: number): boolean {
  return integer(n, 22, 1) || n === 27;
}

// Each slot can satisfy only one requirement. Bound the search before it reaches the fleet matcher.
function validScheme(rules: ExpeditionShiptypeRule[]): boolean {
  if (!Array.isArray(rules) || rules.length > 6) return false;
  let count = 0;
  for (const r of rules) {
    if (!fields(r, ['shiptype', 'count']) || !integer(r.count, 6, 1) || !Array.isArray(r.shiptype) ||
      !integer(r.shiptype.length, 23, 1) || !r.shiptype.every(shipType) ||
      new Set(r.shiptype).size !== r.shiptype.length) return false;
    count += r.count;
  }
  return count <= 6;
}

function validMission(m: ExpeditionRequirement): boolean {
  if (!fields(m, COLUMNS) || !integer(m.id, 1000000, 1) || !label(m.code) || !/^[A-Z0-9-]{1,16}$/.test(m.code) ||
    !integer(m.area, 999, 1) || !fields(m.name, ['jp', 'ko', 'en', 'scn', 'tcn']) ||
    !(m.name.scn || m.name.jp || m.name.en) ||
    ![m.name.jp, m.name.ko, m.name.en, m.name.scn, m.name.tcn].every(n => n === undefined || label(n))) return false;
  if (![m.reward_fuel, m.reward_bullet, m.reward_steel, m.reward_alum].every(n => integer(n, 1000000)) ||
    !Array.isArray(m.reward_items) || m.reward_items.length > 8 ||
    !m.reward_items.every(item => fields(item, ['itemtype', 'max_number']) &&
      integer(item.itemtype, 100000, 1) && integer(item.max_number, 100000, 1))) return false;
  if (!integer(m.ship_count, 6, 1) || !integer(m.flagship_lv, 999) || !integer(m.fleet_lv, 5994) ||
    !(m.flagship_shiptype === 0 || shipType(m.flagship_shiptype)) || !integer(m.morale_min, 100) ||
    !integer(m.drum_ship_count, 6) || !integer(m.drum_count, 36) || !validScheme(m.required_shiptypes)) return false;
  const schemes = m.required_shiptype_schemes;
  if (schemes !== undefined && (m.required_shiptypes.length !== 0 || !Array.isArray(schemes) ||
    !integer(schemes.length, 16, 1) || !schemes.every(s => validScheme(s) && s.length > 0))) return false;
  const e = m.required_extra;
  if (!fields(e, ['firepower', 'aa', 'asw', 'los']) ||
    ![e.firepower, e.aa, e.asw, e.los].every(n => n === undefined || integer(n, 10000))) return false;
  const success = m.big_success;
  if (success?.kind === 'drum') {
    return fields(success, ['kind', 'min', 'max']) && integer(success.min, 35) &&
      integer(success.max, 36, success.min + 1);
  }
  return fields(success, ['kind']) && (success.kind === 'normal' || success.kind === 'flagship');
}

export function validateExpeditions(data: ExpeditionTable): ExpeditionTable {
  if (!fields(data, ['version', 'missions']) || !integer(data.version, 1000000000, 1) ||
    !Array.isArray(data.missions) || !integer(data.missions.length, 512, 1)) throw new Error('Invalid expedition table');
  const ids = new Set<number>();
  const codes = new Set<string>();
  for (const mission of data.missions) {
    if (!validMission(mission) || ids.has(mission.id) || codes.has(mission.code)) throw new Error('Invalid expedition row');
    ids.add(mission.id);
    codes.add(mission.code);
  }
  return data;
}
