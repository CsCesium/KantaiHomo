/**
 * Special attack type
 */
export enum SpecialAttackType {
  /** ネルソンタッチ - Nelson Touch */
  NelsonTouch = 'nelson_touch',
  /** 長門タッチ - Nagato Touch */
  NagatoTouch = 'nagato_touch',
  /** 陸奥タッチ - Mutsu Touch */
  MutsuTouch = 'mutsu_touch',
  /** コロラドタッチ - Colorado Touch */
  ColoradoTouch = 'colorado_touch',
  /** リシュリュータッチ - Richelieu Touch */
  RichelieuTouch = 'richelieu_touch',
  /** ウォースパイトタッチ - Warspite Touch */
  WarspiteTouch = 'warspite_touch',
  /** 大和タッチ(2隻) - Yamato Touch (2 ships) */
  YamatoTouch2 = 'yamato_touch_2',
  /** 大和タッチ(3隻) - Yamato Touch (3 ships) */
  YamatoTouch3 = 'yamato_touch_3',
  /** 僚艦夜戦突撃 - Kongou Night Attack */
  KongouNightAttack = 'kongou_night_attack',
  /** 潜水艦隊攻撃 - Submarine Fleet Attack */
  SubmarineFleetAttack = 'submarine_fleet_attack',
}

/**
 * Get attack positions for special attack type
 */
export function getAttackPositions(type: SpecialAttackType): number[] {
  switch (type) {
    case SpecialAttackType.NelsonTouch:
      return [1, 3, 5]; // 1番艦, 3番艦, 5番艦
    case SpecialAttackType.NagatoTouch:
    case SpecialAttackType.MutsuTouch:
    case SpecialAttackType.RichelieuTouch:
    case SpecialAttackType.WarspiteTouch:
    case SpecialAttackType.YamatoTouch2:
      return [1, 2]; // 1番艦, 2番艦
    case SpecialAttackType.ColoradoTouch:
    case SpecialAttackType.YamatoTouch3:
      return [1, 2, 3]; // 1番艦, 2番艦, 3番艦
    case SpecialAttackType.KongouNightAttack:
      return [1, 2]; // Flagship + 2nd (special rules)
    case SpecialAttackType.SubmarineFleetAttack:
      return [1, 2, 3]; // AS flagship + submarines
    default:
      return [];
  }
}

// Fleet positions and battle logic belong to the app. The signed table supplies master IDs.
export interface SpecialAttackPartner {
  fleetIndex: number;
  validMasterIds: number[] | 'flagships' | null;
}

export interface ExtraPartners {
  flagshipId: number;
  partnerIds: number[];
}

export interface SpecialAttackTable {
  version: number;
  flagships: Record<SpecialAttackType, number[]>;
  partners: Record<SpecialAttackType, SpecialAttackPartner[]>;
  yamatoPartners: number[];
  kongouExtras: ExtraPartners[];
  extraBattleships: number[];
}

export const MAX_SPECIAL_ATTACKS = 64 * 1024;
export const SPECIAL_ATTACK_TYPES = Object.values(SpecialAttackType);

function validIds(ids: number[]): boolean {
  return Array.isArray(ids) && ids.length > 0 && ids.length <= 4096 &&
    ids.every(id => Number.isSafeInteger(id) && id > 0 && id <= 1000000) && new Set(ids).size === ids.length;
}

function validPositions(type: SpecialAttackType, specs: SpecialAttackPartner[]): boolean {
  const positions = getAttackPositions(type);
  if (!Array.isArray(specs) || specs.length !== positions.length - 1) return false;
  const shared = type === SpecialAttackType.RichelieuTouch || type === SpecialAttackType.WarspiteTouch;
  return specs.every((spec, i) => {
    if (!spec || Object.keys(spec).length !== 2 || spec.fleetIndex !== positions[i + 1] - 1) return false;
    const ids = spec.validMasterIds;
    // A list can narrow a slot, but cannot turn off class, fleet or damage checks.
    if (ids === 'flagships') return shared;
    return ids === null ? !shared : validIds(ids);
  });
}

export function validateSpecialAttacks(data: SpecialAttackTable): SpecialAttackTable {
  if (!data || Object.keys(data).length !== 6 || !Number.isSafeInteger(data.version) || data.version < 1 ||
    !data.flagships || Object.keys(data.flagships).length !== SPECIAL_ATTACK_TYPES.length ||
    !data.partners || Object.keys(data.partners).length !== SPECIAL_ATTACK_TYPES.length ||
    !validIds(data.extraBattleships) || !validIds(data.yamatoPartners) || !Array.isArray(data.kongouExtras)) {
    throw new Error('Invalid special attack table');
  }
  const flags = data.flagships;
  const seen = new Set(data.extraBattleships);
  for (const type of SPECIAL_ATTACK_TYPES) {
    const ids = flags[type];
    if (!validIds(ids) || !validPositions(type, data.partners[type])) {
      throw new Error('Invalid special attack group ' + type);
    }
    // Only Yamato's two- and three-ship variants share flagships.
    if (type === SpecialAttackType.YamatoTouch3) continue;
    for (const id of ids) {
      if (seen.has(id)) throw new Error('Conflicting special attack flagship ' + id);
      seen.add(id);
    }
  }
  const two = new Set(flags[SpecialAttackType.YamatoTouch2]);
  const three = new Set(flags[SpecialAttackType.YamatoTouch3]);
  const partners = new Set(data.yamatoPartners);
  const tenders = new Set(flags[SpecialAttackType.SubmarineFleetAttack]);
  if (three.size >= two.size || flags[SpecialAttackType.YamatoTouch3].some(id => !two.has(id)) ||
    flags[SpecialAttackType.YamatoTouch2].some(id => !three.has(id) && !partners.has(id)) ||
    data.yamatoPartners.some(id => three.has(id) || tenders.has(id))) {
    throw new Error('Invalid special attack Yamato pair');
  }
  const kongou = new Set(flags[SpecialAttackType.KongouNightAttack]);
  const extras = new Set<number>();
  for (const row of data.kongouExtras) {
    if (!row || Object.keys(row).length !== 2 || !kongou.has(row.flagshipId) || extras.has(row.flagshipId) ||
      !validIds(row.partnerIds) || row.partnerIds.some(id => kongou.has(id) || tenders.has(id))) {
      throw new Error('Invalid special attack Kongou pair');
    }
    extras.add(row.flagshipId);
  }
  return data;
}
