import { SlotItemMaster } from "../../../domain/models/struct/slotitem";
import { aaciShipsReady, inAaciGroup } from "./shipIndex";
import { AaciShipRestriction, AaciTypeId, AaciTypeInfo, aaciParametersReady, getAaciInfo } from "./aaci_types";
import {
  countEquipment,
  isHighAngleGun,
  hasEquipment,
  isAirRadar,
  isAirRadarAtLeast,
  isSpecialAAGun,
  isAtlantaGFCSMount,
  isAtlantaCentralizedGun,
  isMk30KaiGFCS,
  isMk30Kai,
  is10cmCentralizedMount,
  isYamatoRadar,
  isRocketLauncherK2,
  isSanshikidan,
  isDazzleGunK3K4,
  isAAGun,
  isLargeMainGun,
  isAADirector,
  isBuiltInAAFD,
  isSpecialHighAngleGun,
  isPomPomGun,
  is16inchMkIGunKai,
  is10cmHighAngleGunKai,
  is10cmHighAngleGunKaiDirectorKai,
  isType94AADirector,
  isAAGunAtLeast,
  isC3HMainGun,
  is25mmAAGunZoubi
} from "./equip_helper";
import { isSubmarine, matchesShipRestriction } from "./ship_helper";

// ==================== Type Detect ====================
export interface DetectedAaci {
  /** AACI 種別 */
  typeId: AaciTypeId;
  /** AACI 情報 */
  info: AaciTypeInfo;
}

export interface ShipAaciResult {
  /** 艦娘 UID */
  shipUid: number;
  /** 艦娘 Master ID */
  shipMasterId: number;
  /** 検出された全 AACI (優先度順) */
  detectedAacis: DetectedAaci[];
  /** 最優先の AACI */
  primaryAaci?: DetectedAaci;
}

// ==================== Equip check ====================


/**
 * 秋月型専用 AACI の装備条件
 */
function checkAkizukiAaciConditions(
  equips: SlotItemMaster[],
  shipMasterId: number,
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const haGunCount = countEquipment(equips, isHighAngleGun);
  const hasRadar = hasEquipment(equips, isAirRadar);
  const akizukiGunKaiDirectorCount = countEquipment(equips, is10cmHighAngleGunKaiDirectorKai);
  const hasAa4Radar = hasEquipment(equips, m => isAirRadarAtLeast(m, 4));

  // 48種: 10cm連装高角砲改+高射装置改×2 + 対空電探(素対空4以上)
  if (inAaciGroup('AKIZUKI_48', shipMasterId) &&
      akizukiGunKaiDirectorCount >= 2 && hasAa4Radar) {
    result.push(AaciTypeId.AKIZUKI_48);
  }

  // 1種: 高角砲×2 + 対空電探
  if (haGunCount >= 2 && hasRadar) {
    result.push(AaciTypeId.AKIZUKI_1);
  }

  // 2種: 高角砲 + 対空電探
  if (haGunCount >= 1 && hasRadar) {
    result.push(AaciTypeId.AKIZUKI_2);
  }

  // 3種: 高角砲×2
  if (haGunCount >= 2) {
    result.push(AaciTypeId.AKIZUKI_3);
  }

  return result;
}

/**
 * 摩耶改二専用 AACI の装備条件
 */
function checkMayaK2AaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const hasHaGun = hasEquipment(equips, isHighAngleGun);
  const hasSpecialMg = hasEquipment(equips, isSpecialAAGun);
  const hasRadar = hasEquipment(equips, isAirRadar);

  // 10種: 高角砲 + 特殊機銃 + 対空電探
  if (hasHaGun && hasSpecialMg && hasRadar) {
    result.push(AaciTypeId.MAYA_10);
  }

  // 11種: 高角砲 + 特殊機銃
  if (hasHaGun && hasSpecialMg) {
    result.push(AaciTypeId.MAYA_11);
  }

  return result;
}

/**
 * Atlanta専用 AACI の装備条件
 */
function checkAtlantaAaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const gfcsMountCount = countEquipment(equips, isAtlantaGFCSMount);
  const centralizedCount = countEquipment(equips, isAtlantaCentralizedGun);
  const hasRadar = hasEquipment(equips, m => m.id === 307);

  // 40種: 集中配備/GFCS砲を合計2門 + GFCS Mk.37
  if (gfcsMountCount + centralizedCount >= 2 && hasRadar) {
    result.push(AaciTypeId.ATLANTA_40);
  }

  // 41種: 集中配備/GFCS砲を合計2門
  if (gfcsMountCount + centralizedCount >= 2) {
    result.push(AaciTypeId.ATLANTA_41);
  }

  // 38種: GFCS砲×2
  if (gfcsMountCount >= 2) {
    result.push(AaciTypeId.ATLANTA_38);
  }

  // 39種: GFCS砲 + 集中配備
  if (gfcsMountCount >= 1 && centralizedCount >= 1) {
    result.push(AaciTypeId.ATLANTA_39);
  }

  return result;
}

/**
 * Fletcher級専用 AACI の装備条件
 */
function checkFletcherAaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const mk30KaiGfcsCount = countEquipment(equips, isMk30KaiGFCS);
  const mk30KaiCount = countEquipment(equips, isMk30Kai);
  const hasGFCS = hasEquipment(equips, m => m.id === 307); // GFCS Mk.37

  // 34種: Mk.30改+GFCS×2
  if (mk30KaiGfcsCount >= 2) {
    result.push(AaciTypeId.FLETCHER_34);
  }

  // 35種: Mk.30改+GFCS + Mk.30(改)
  if (mk30KaiGfcsCount >= 1 && mk30KaiCount >= 1) {
    result.push(AaciTypeId.FLETCHER_35);
  }

  // 36種: Mk.30(改)×2 + GFCS
  if (mk30KaiCount >= 2 && hasGFCS) {
    result.push(AaciTypeId.FLETCHER_36);
  }

  // 37種: Mk.30(改)×2
  if (mk30KaiCount >= 2) {
    result.push(AaciTypeId.FLETCHER_37);
  }

  return result;
}

/**
 * 吹雪改三護が共有する秋月型/Fletcher級 AACI の装備条件
 */
function checkFubukiKai3GoSharedAaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const specialHaGunCount = countEquipment(equips, isSpecialHighAngleGun);
  const hasRadar = hasEquipment(equips, isAirRadar);
  const akizukiGunKaiDirectorCount = countEquipment(equips, is10cmHighAngleGunKaiDirectorKai);
  const hasAa4Radar = hasEquipment(equips, m => isAirRadarAtLeast(m, 4));
  const mk30KaiGfcsCount = countEquipment(equips, isMk30KaiGFCS);
  const mk30KaiCount = countEquipment(equips, isMk30Kai);
  const hasGFCS = hasEquipment(equips, m => m.id === 307);

  // 2種: 特殊高角砲 + 対空電探
  if (specialHaGunCount >= 1 && hasRadar) {
    result.push(AaciTypeId.AKIZUKI_2);
  }

  // 48種: 10cm連装高角砲改+高射装置改×2 + 対空電探(素対空4以上)
  if (akizukiGunKaiDirectorCount >= 2 && hasAa4Radar) {
    result.push(AaciTypeId.AKIZUKI_48);
  }

  // 34種: Mk.30改+GFCS×2
  if (mk30KaiGfcsCount >= 2) {
    result.push(AaciTypeId.FLETCHER_34);
  }

  // 35種: Mk.30改+GFCS + Mk.30(改)
  if (mk30KaiGfcsCount >= 1 && mk30KaiCount >= 1) {
    result.push(AaciTypeId.FLETCHER_35);
  }

  // 36種: Mk.30(改)×2 + GFCS
  if (mk30KaiCount >= 2 && hasGFCS) {
    result.push(AaciTypeId.FLETCHER_36);
  }

  return result;
}

/**
 * 吹雪改二/改三/改三護などの新規 AACI の装備条件
 */
function checkFubukiGroupAaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const specialHaGunCount = countEquipment(equips, isSpecialHighAngleGun);
  const hasAa4Radar = hasEquipment(equips, m => isAirRadarAtLeast(m, 4));
  const kaiGunCount = countEquipment(equips, is10cmHighAngleGunKai);
  const plainKaiGunCount = countEquipment(equips, m =>
    is10cmHighAngleGunKai(m) && !is10cmHighAngleGunKaiDirectorKai(m)
  );
  const hasType94Aafd = hasEquipment(equips, isType94AADirector);
  const hasAa5MachineGun = hasEquipment(equips, m => isAAGunAtLeast(m, 5));

  // 49種: 特殊高角砲×2 + 対空電探(素対空4以上)
  if (specialHaGunCount >= 2 && hasAa4Radar) {
    result.push(AaciTypeId.FUBUKI_49);
  }

  // 50種: 10cm連装高角砲改系×2 + 対空電探(素対空4以上) + 94式高射装置
  if (kaiGunCount >= 2 && hasAa4Radar && hasType94Aafd) {
    result.push(AaciTypeId.FUBUKI_50);
  }

  // 51種: 10cm連装高角砲改系 + 対空電探(素対空4以上) + 機銃(素対空5以上)
  if (kaiGunCount >= 1 && hasAa4Radar && hasAa5MachineGun) {
    result.push(AaciTypeId.FUBUKI_51);
  }

  // 52種: 10cm連装高角砲改×2 + 94式高射装置
  if (plainKaiGunCount >= 2 && hasType94Aafd) {
    result.push(AaciTypeId.FUBUKI_52);
  }

  return result;
}

/**
 * 白露改二/時雨改二・改三/村雨改二/春雨改二 C3H AACI の装備条件
 */
function checkShiratsuyuC3HAaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const c3hCount = countEquipment(equips, isC3HMainGun);
  const has25mmZoubi = hasEquipment(equips, is25mmAAGunZoubi);
  const hasAa4Radar = hasEquipment(equips, m => isAirRadarAtLeast(m, 4));

  // 47種: 12.7cm連装砲C型改三H + C3H/25mm対空機銃増備/対空電探(素対空4以上)
  if (c3hCount >= 1 && (c3hCount >= 2 || has25mmZoubi || hasAa4Radar)) {
    result.push(AaciTypeId.SHIRATSUYU_C3H_47);
  }

  return result;
}

/**
 * 大和型改二専用 AACI の装備条件
 */
function checkYamatoK2AaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const centralizedCount = countEquipment(equips, is10cmCentralizedMount);
  const hasYamatoRadar = hasEquipment(equips, isYamatoRadar);
  const hasRadar = hasEquipment(equips, isAirRadar);

  // 42種: 10cm集中配備 + 15m測距儀+21号改二
  if (centralizedCount >= 1 && hasYamatoRadar) {
    result.push(AaciTypeId.YAMATO_42);
  }

  // 43種: 10cm集中配備 + 対空電探
  if (centralizedCount >= 1 && hasRadar) {
    result.push(AaciTypeId.YAMATO_43);
  }

  // 44種: 10cm集中配備×2
  if (centralizedCount >= 2) {
    result.push(AaciTypeId.YAMATO_44);
  }

  return result;
}

/**
 * 伊勢型改二専用 AACI の装備条件
 */
function checkIseK2AaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const hasRocketK2 = hasEquipment(equips, isRocketLauncherK2);
  const hasRadar = hasEquipment(equips, isAirRadar);
  const hasSanshiki = hasEquipment(equips, isSanshikidan);

  // 25種: 噴進砲改二 + 対空電探 + 三式弾
  if (hasRocketK2 && hasRadar && hasSanshiki) {
    result.push(AaciTypeId.ISE_25);
  }

  // 28種: 噴進砲改二 + 対空電探
  if (hasRocketK2 && hasRadar) {
    result.push(AaciTypeId.ISE_28);
  }

  return result;
}

/**
 * 武蔵改二専用 AACI の装備条件
 */
function checkMusashiK2AaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const hasBuiltInGun = hasEquipment(equips, m => m.id === 275); // 10cm連装高角砲改+増設機銃
  const hasRadar = hasEquipment(equips, isAirRadar);

  // 26種: 10cm高角砲改+増設機銃 + 対空電探
  if (hasBuiltInGun && hasRadar) {
    result.push(AaciTypeId.MUSASHI_26);
  }

  return result;
}

/**
 * 榛名改二乙専用 AACI の装備条件
 */
function checkHarunaK2BAaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const hasDazzleGun = hasEquipment(equips, isDazzleGunK3K4);
  const hasMg = hasEquipment(equips, isAAGun);
  const hasRadar = hasEquipment(equips, isAirRadar);

  // 46種: ダズル砲改三/四 + 機銃 + 対空電探
  if (hasDazzleGun && hasMg && hasRadar) {
    result.push(AaciTypeId.HARUNA_46);
  }

  return result;
}

/**
 * 戦艦三式弾 AACI の装備条件
 */
function checkBattleshipSanshikiAaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const hasLargeGun = hasEquipment(equips, isLargeMainGun);
  const hasSanshiki = hasEquipment(equips, isSanshikidan);
  const hasAafd = hasEquipment(equips, m => isAADirector(m) || isBuiltInAAFD(m));
  const hasRadar = hasEquipment(equips, isAirRadar);

  // 4種: 大口径主砲 + 三式弾 + 高射装置 + 対空電探
  if (hasLargeGun && hasSanshiki && hasAafd && hasRadar) {
    result.push(AaciTypeId.BB_SANSHIKI_4);
  }

  // 6種: 大口径主砲 + 三式弾 + 高射装置
  if (hasLargeGun && hasSanshiki && hasAafd) {
    result.push(AaciTypeId.BB_SANSHIKI_6);
  }

  return result;
}

/**
 * 汎用 AACI の装備条件
 */
function checkGenericAaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const specialHaGunCount = countEquipment(equips, isSpecialHighAngleGun);
  const haGunCount = countEquipment(equips, isHighAngleGun);
  const hasAafd = hasEquipment(equips, m => isAADirector(m) || isBuiltInAAFD(m));
  const pureAafd = hasEquipment(equips, isAADirector);
  const hasRadar = hasEquipment(equips, isAirRadar);
  const specialMgCount = countEquipment(equips, isSpecialAAGun);
  const mgCount = countEquipment(equips, isAAGun);

  // 5種: 特殊高角砲×2 + 対空電探
  if (specialHaGunCount >= 2 && hasRadar) {
    result.push(AaciTypeId.GENERIC_5);
  }

  // 8種: 高射装置 + 対空電探
  if (pureAafd && hasRadar) {
    result.push(AaciTypeId.GENERIC_8);
  }

  // 7種: 高角砲 + 高射装置 + 対空電探
  if (haGunCount >= 1 && hasAafd && hasRadar) {
    result.push(AaciTypeId.GENERIC_7);
  }

  // 9種: 高角砲 + 高射装置
  if (haGunCount >= 1 && hasAafd) {
    result.push(AaciTypeId.GENERIC_9);
  }

  // 12種: 特殊機銃 + 機銃 + 対空電探
  if (specialMgCount >= 1 && mgCount >= 2 && hasRadar) {
    result.push(AaciTypeId.GENERIC_12);
  }

  return result;
}

/**
 * 五十鈴改二専用 AACI の装備条件
 */
function checkIsuzuK2AaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const hasHaGun = hasEquipment(equips, isHighAngleGun);
  const hasMg = hasEquipment(equips, isAAGun);
  const hasRadar = hasEquipment(equips, isAirRadar);

  // 14種: 高角砲 + 機銃 + 対空電探
  if (hasHaGun && hasMg && hasRadar) {
    result.push(AaciTypeId.ISUZU_14);
  }

  return result;
}

/**
 * 霞改二乙専用 AACI の装備条件
 */
function checkKasumiK2BAaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const hasHaGun = hasEquipment(equips, isHighAngleGun);
  const hasMg = hasEquipment(equips, isAAGun);
  const hasRadar = hasEquipment(equips, isAirRadar);

  // 16種: 高角砲 + 機銃 + 対空電探
  if (hasHaGun && hasMg && hasRadar) {
    result.push(AaciTypeId.KASUMI_16);
  }

  // 17種: 高角砲 + 機銃
  if (hasHaGun && hasMg) {
    result.push(AaciTypeId.KASUMI_17);
  }

  return result;
}

/**
 * 皐月改二/文月改二専用 AACI の装備条件
 */
function checkSatsukiFumizukiK2AaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const hasSpecialMg = hasEquipment(equips, isSpecialAAGun);

  // 22種: 特殊機銃
  if (hasSpecialMg) {
    result.push(AaciTypeId.SATSUKI_22);
  }

  return result;
}

/**
 * 鬼怒改二専用 AACI の装備条件
 */
function checkKinuK2AaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  // 高角砲 (高射装置一体型以外)
  const hasNonBuiltInHaGun = hasEquipment(equips, m =>
  isHighAngleGun(m) && !isBuiltInAAFD(m)
  );
  const hasSpecialMg = hasEquipment(equips, isSpecialAAGun);

  // 19種: 高角砲(非高射装置) + 特殊機銃
  if (hasNonBuiltInHaGun && hasSpecialMg) {
    result.push(AaciTypeId.KINU_19);
  }

  return result;
}

/**
 * 鳥海改二/摩耶改二専用 AACI の装備条件
 */
function checkChoukaiMayaK2AaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const hasHaGun = hasEquipment(equips, isHighAngleGun);
  const hasRadar = hasEquipment(equips, isAirRadar);

  // 20種: 高角砲 + 対空電探
  if (hasHaGun && hasRadar) {
    result.push(AaciTypeId.CHOUKAI_20);
  }

  return result;
}

/**
 * 由良改二/吹雪改三/吹雪改三護専用 AACI の装備条件
 */
function checkYuraFubukiKai3AaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const hasHaGun = hasEquipment(equips, isHighAngleGun);
  const hasRadar = hasEquipment(equips, isAirRadar);

  // 21種: 高角砲 + 対空電探
  if (hasHaGun && hasRadar) {
    result.push(AaciTypeId.YURA_FUBUKI_21);
  }

  return result;
}

/**
 * 磯風乙改/浜風乙改専用 AACI の装備条件
 */
function checkIsokazeHamazakeBaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const hasHaGun = hasEquipment(equips, isHighAngleGun);
  const hasRadar = hasEquipment(equips, isAirRadar);

  // 29種: 高角砲 + 対空電探
  if (hasHaGun && hasRadar) {
    result.push(AaciTypeId.ISOKAZE_29);
  }

  return result;
}

/**
 * 天龍改二専用 AACI の装備条件
 */
function checkTenryuK2AaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  // 24種: 高角砲 + 通常機銃 (特殊機銃は不可)
  if (hasEquipment(equips, isHighAngleGun) &&
      hasEquipment(equips, m => isAAGun(m) && !isSpecialAAGun(m))) {
    result.push(AaciTypeId.TENRYU_24);
  }

  return result;
}

/**
 * UIT-25/伊504専用 AACI の装備条件
 */
function checkUitI504AaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const hasMg = hasEquipment(equips, m => isAAGun(m) && !isSpecialAAGun(m));

  // 23種: 通常機銃 (特殊機銃は不可)
  if (hasMg) {
    result.push(AaciTypeId.UIT_23);
  }

  return result;
}

/**
 * イギリス艦専用 AACI の装備条件
 */
function checkBritishAaciConditions(
  equips: SlotItemMaster[]
): AaciTypeId[] {
  const result: AaciTypeId[] = [];

  const hasPomPom = hasEquipment(equips, isPomPomGun);
  const has16inch = hasEquipment(equips, is16inchMkIGunKai);
  const hasMg = hasEquipment(equips, isAAGun);

  // 32種: ポンポン砲 + 16inch三連装砲改
  if (hasPomPom && has16inch) {
    result.push(AaciTypeId.BRITISH_32);
  }

  // 33種: 16inch三連装砲改 + 機銃
  if (has16inch && hasMg) {
    result.push(AaciTypeId.BRITISH_33);
  }

  return result;
}

// ===============================================================
/**
 * 艦娘と装備から発動可能な AACI を全て検出
 *
 * @param shipMasterId 艦娘 Master ID
 * @param stype 艦種
 * @param ctype 艦型
 * @param equips 装備一覧 (Master データ)
 * @returns 検出された AACI 種別一覧 (優先度順)
 */
export function detectAacis(
  shipMasterId: number,
  stype: number,
  ctype: number,
  equips: SlotItemMaster[]
): DetectedAaci[] {
  if (!aaciShipsReady() || !aaciParametersReady()) return [];
  const matches = (restriction: AaciShipRestriction): boolean =>
    matchesShipRestriction(restriction, shipMasterId, stype, ctype);
  const detected: AaciTypeId[] = [];

  // 潜水艦は対空カットイン不可
  if (isSubmarine(stype) && !matches(AaciShipRestriction.UIT_I504)) {
    return [];
  }

  // 艦娘固有チェック
  if (matches(AaciShipRestriction.AKIZUKI_CLASS)) {
    detected.push(...checkAkizukiAaciConditions(equips, shipMasterId));
    detected.push(...checkFubukiGroupAaciConditions(equips).filter(id =>
      id === AaciTypeId.FUBUKI_50 || id === AaciTypeId.FUBUKI_52));
  }

  if (matches(AaciShipRestriction.MAYA_HIRYU_KITAKAMI)) {
    detected.push(...checkMayaK2AaciConditions(equips).filter(id =>
      matches(AaciShipRestriction.MAYA_HIRYU) || id === AaciTypeId.MAYA_10));
  }

  if (matches(AaciShipRestriction.ATLANTA)) {
    detected.push(...checkAtlantaAaciConditions(equips));
  }

  if (matches(AaciShipRestriction.FLETCHER_CLASS)) {
    detected.push(...checkFletcherAaciConditions(equips));
  }

  if (inAaciGroup('FUBUKI_KAI3_GO', shipMasterId)) {
    detected.push(...checkFubukiKai3GoSharedAaciConditions(equips));
  }

  if (matches(AaciShipRestriction.FUBUKI_AACI_GROUP)) {
    detected.push(...checkFubukiGroupAaciConditions(equips));
  } else if (matches(AaciShipRestriction.FUBUKI_KITAKAMI)) {
    detected.push(...checkFubukiGroupAaciConditions(equips).filter(id => id === AaciTypeId.FUBUKI_49));
  }

  if (matches(AaciShipRestriction.HIRYU_KITAKAMI) &&
      hasEquipment(equips, m => isHighAngleGun(m) && m.stats.aa >= 9) &&
      hasEquipment(equips, m => isAirRadarAtLeast(m, 4))) {
    detected.push(AaciTypeId.HIRYU_KITAKAMI_53);
  }

  if (matches(AaciShipRestriction.OOYODO_HIRYU) &&
      hasEquipment(equips, m => m.id === 275) &&
      hasEquipment(equips, isRocketLauncherK2) && hasEquipment(equips, isAirRadar)) {
    detected.push(AaciTypeId.OOYODO_HIRYU_27);
  }

  if (matches(AaciShipRestriction.ISUZU_FUBUKI_SHIGURE) &&
      hasEquipment(equips, isHighAngleGun) && hasEquipment(equips, isAAGun)) {
    detected.push(AaciTypeId.ISUZU_15);
  }

  if (matches(AaciShipRestriction.KASUMI_SHARED) && !matches(AaciShipRestriction.KASUMI_K2B)) {
    detected.push(...checkKasumiK2BAaciConditions(equips).filter(id => id === AaciTypeId.KASUMI_16));
  }

  if (matches(AaciShipRestriction.SHIRATSUYU_C3H_GROUP)) {
    detected.push(...checkShiratsuyuC3HAaciConditions(equips));
  }

  if (matches(AaciShipRestriction.YAMATO_K2)) {
    detected.push(...checkYamatoK2AaciConditions(equips));
  }

  if (matches(AaciShipRestriction.HARUNA_K2B)) {
    detected.push(...checkHarunaK2BAaciConditions(equips));
  }

  if (matches(AaciShipRestriction.ISE_CLASS_K2)) {
    detected.push(...checkIseK2AaciConditions(equips));
  }

  if (matches(AaciShipRestriction.MUSASHI_K2)) {
    detected.push(...checkMusashiK2AaciConditions(equips));
  }

  if (matches(AaciShipRestriction.ISUZU_K2)) {
    detected.push(...checkIsuzuK2AaciConditions(equips));
  }

  if (matches(AaciShipRestriction.KASUMI_K2B)) {
    detected.push(...checkKasumiK2BAaciConditions(equips));
  }

  if (matches(AaciShipRestriction.SATSUKI_FUMIZUKI_K2)) {
    detected.push(...checkSatsukiFumizukiK2AaciConditions(equips));
  }

  if (matches(AaciShipRestriction.KINU_K2)) {
    detected.push(...checkKinuK2AaciConditions(equips));
  }

  if (matches(AaciShipRestriction.CHOUKAI_MAYA_K2)) {
    detected.push(...checkChoukaiMayaK2AaciConditions(equips));
  }

  if (matches(AaciShipRestriction.YURA_FUBUKI_KAI3)) {
    detected.push(...checkYuraFubukiKai3AaciConditions(equips));
  }

  if (matches(AaciShipRestriction.ISOKAZE_HAMAKAZE_B)) {
    detected.push(...checkIsokazeHamazakeBaciConditions(equips));
  }

  if (matches(AaciShipRestriction.TENRYU_K2)) {
    detected.push(...checkTenryuK2AaciConditions(equips));
  }

  if (matches(AaciShipRestriction.UIT_I504)) {
    detected.push(...checkUitI504AaciConditions(equips));
  }

  if (matches(AaciShipRestriction.BRITISH)) {
    detected.push(...checkBritishAaciConditions(equips));
  }

  // 戦艦三式弾
  if (matches(AaciShipRestriction.BATTLESHIP)) {
    detected.push(...checkBattleshipSanshikiAaciConditions(equips));
  }

  // 汎用 AACI (全艦種)
  detected.push(...checkGenericAaciConditions(equips));

  const uniqueTypes = [...new Set(detected)];
  const result: DetectedAaci[] = [];

  for (const typeId of uniqueTypes) {
    const info = getAaciInfo(typeId);
    if (info) {
      result.push({ typeId, info });
    }
  }

  result.sort((a, b) => b.info.priority - a.info.priority);

  return result;
}

export function detectShipAaci(
  shipUid: number,
  shipMasterId: number,
  stype: number,
  ctype: number,
  equips: SlotItemMaster[]
): ShipAaciResult {
  const detectedAacis = detectAacis(shipMasterId, stype, ctype, equips);

  return {
    shipUid,
    shipMasterId,
    detectedAacis,
    primaryAaci: detectedAacis[0],
  };
}
