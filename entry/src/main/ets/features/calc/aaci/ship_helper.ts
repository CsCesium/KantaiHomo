/**
 * AACI Ship Classification Helpers
 */

import { AaciShipRestriction } from './aaci_types';
import { inAaciGroup } from './shipIndex';

// ==================== 艦種 ID 定義 ====================

/** 戦艦 (航空戦艦含む) */
export const BATTLESHIP_STYPE: Set<number> = new Set([
  8,   // 巡洋戦艦 (金剛型など)
  9,   // 戦艦
  10,  // 航空戦艦
]);

/** 潜水艦 */
export const SUBMARINE_STYPE: Set<number> = new Set([
  13,  // 潜水艦
  14,  // 潜水空母
]);

/** イギリス艦の国籍 ctype */
export const BRITISH_CTYPES: Set<number> = new Set([
  67,  // Nelson級
  78,  // Queen Elizabeth級
  88,  // Ark Royal級
  93,  // Jervis級
  108, // Sheffield級
]);

// ==================== 判定関数 ====================

/**
 * 秋月型かどうか
 */
export function isAkizukiClass(shipMasterId: number, ctype: number = 0): boolean {
  return ctype === 54 || inAaciGroup('AKIZUKI_CLASS', shipMasterId);
}

/**
 * 摩耶改二かどうか
 */
export function isMayaK2(shipMasterId: number): boolean {
  return inAaciGroup('MAYA_K2', shipMasterId);
}

/**
 * 鳥海改二かどうか
 */
export function isChoukaiK2(shipMasterId: number): boolean {
  return inAaciGroup('CHOUKAI_K2', shipMasterId);
}

/**
 * 鳥海改二/摩耶改二かどうか
 */
export function isChoukaiOrMayaK2(shipMasterId: number): boolean {
  return isChoukaiK2(shipMasterId) || isMayaK2(shipMasterId);
}

/**
 * 伊勢型改二かどうか
 */
export function isIseClassK2(shipMasterId: number): boolean {
  return inAaciGroup('ISE_CLASS_K2', shipMasterId);
}

/**
 * 武蔵改二かどうか
 */
export function isMusashiK2(shipMasterId: number): boolean {
  return inAaciGroup('MUSASHI_K2', shipMasterId);
}

/**
 * 大和型改二かどうか
 */
export function isYamatoK2(shipMasterId: number): boolean {
  return inAaciGroup('YAMATO_K2', shipMasterId);
}

/**
 * 皐月改二/文月改二かどうか
 */
export function isSatsukiOrFumizukiK2(shipMasterId: number): boolean {
  return inAaciGroup('SATSUKI_K2', shipMasterId) || inAaciGroup('FUMIZUKI_K2', shipMasterId);
}

/**
 * 鬼怒改二かどうか
 */
export function isKinuK2(shipMasterId: number): boolean {
  return inAaciGroup('KINU_K2', shipMasterId);
}

/**
 * UIT-25/伊504かどうか
 */
export function isUitOrI504(shipMasterId: number): boolean {
  return inAaciGroup('UIT_I504', shipMasterId);
}

/**
 * 天龍改二かどうか
 */
export function isTenryuK2(shipMasterId: number): boolean {
  return inAaciGroup('TENRYU_K2', shipMasterId);
}

/**
 * 龍田改二かどうか
 */
export function isTatsutaK2(shipMasterId: number): boolean {
  return inAaciGroup('TATSUTA_K2', shipMasterId);
}

/**
 * 五十鈴改二かどうか
 */
export function isIsuzuK2(shipMasterId: number): boolean {
  return inAaciGroup('ISUZU_K2', shipMasterId);
}

/**
 * 霞改二乙かどうか
 */
export function isKasumiK2B(shipMasterId: number): boolean {
  return inAaciGroup('KASUMI_K2B', shipMasterId);
}

/**
 * 由良改二かどうか
 */
export function isYuraK2(shipMasterId: number): boolean {
  return inAaciGroup('YURA_K2', shipMasterId);
}

/**
 * 吹雪改三/吹雪改三護かどうか
 */
export function isFubukiKai3(shipMasterId: number): boolean {
  return inAaciGroup('FUBUKI_KAI3', shipMasterId);
}

/**
 * 吹雪改三護かどうか
 */
export function isFubukiKai3Go(shipMasterId: number): boolean {
  return inAaciGroup('FUBUKI_KAI3_GO', shipMasterId);
}

/**
 * 吹雪改二/改三/改三護および同系対空CI対応艦かどうか
 */
export function isFubukiAaciGroup(shipMasterId: number): boolean {
  return inAaciGroup('FUBUKI_AACI_GROUP', shipMasterId);
}

/**
 * 白露型 C3H 対空CI対応艦かどうか
 */
export function isShiratsuyuC3HAaciGroup(shipMasterId: number): boolean {
  return inAaciGroup('SHIRATSUYU_C3H_AACI_GROUP', shipMasterId);
}

/**
 * 磯風乙改/浜風乙改かどうか
 */
export function isIsokazeOrHamakazeB(shipMasterId: number): boolean {
  return inAaciGroup('ISOKAZE_B', shipMasterId) || inAaciGroup('HAMAKAZE_B', shipMasterId);
}

/**
 * Fletcher級かどうか
 */
export function isFletcherClass(shipMasterId: number, ctype: number = 0): boolean {
  return ctype === 91 || inAaciGroup('FLETCHER_CLASS', shipMasterId);
}

/**
 * Atlantaかどうか
 */
export function isAtlanta(shipMasterId: number, ctype: number = 0): boolean {
  return ctype === 99 || inAaciGroup('ATLANTA', shipMasterId);
}

/**
 * 榛名改二乙かどうか
 */
export function isHarunaK2B(shipMasterId: number): boolean {
  return inAaciGroup('HARUNA_K2B', shipMasterId);
}

/**
 * Gotland改/andraかどうか
 */
export function isGotlandK(shipMasterId: number): boolean {
  return inAaciGroup('GOTLAND_K', shipMasterId);
}

/**
 * 戦艦かどうか (艦種で判定)
 */
export function isBattleship(stype: number): boolean {
  return BATTLESHIP_STYPE.has(stype);
}

/**
 * 潜水艦かどうか (艦種で判定)
 */
export function isSubmarine(stype: number): boolean {
  return SUBMARINE_STYPE.has(stype);
}

/**
 * イギリス艦かどうか (ctypeで判定)
 */
export function isBritish(ctype: number): boolean {
  return BRITISH_CTYPES.has(ctype);
}

// ==================== 制限チェック ====================

/**
 * 艦娘が指定された AACI 制限を満たすかどうか
 */
export function matchesShipRestriction(
  restriction: AaciShipRestriction,
  shipMasterId: number,
  stype: number,
  ctype: number,
): boolean {
  switch (restriction) {
    case AaciShipRestriction.MAYA_HIRYU:
      return isMayaK2(shipMasterId) || inAaciGroup('HIRYU_K3', shipMasterId);
    case AaciShipRestriction.MAYA_HIRYU_KITAKAMI:
      return isMayaK2(shipMasterId) || inAaciGroup('HIRYU_K3', shipMasterId) || inAaciGroup('KITAKAMI_K3', shipMasterId);
    case AaciShipRestriction.HIRYU_KITAKAMI:
      return inAaciGroup('HIRYU_K3', shipMasterId) || inAaciGroup('KITAKAMI_K3', shipMasterId);
    case AaciShipRestriction.OOYODO_HIRYU:
      return inAaciGroup('OOYODO', shipMasterId) || inAaciGroup('HIRYU_K3', shipMasterId);
    case AaciShipRestriction.ISUZU_FUBUKI_SHIGURE:
      return isIsuzuK2(shipMasterId) || inAaciGroup('ISUZU_15_EXTRA', shipMasterId);
    case AaciShipRestriction.KASUMI_SHARED:
      return isKasumiK2B(shipMasterId) || inAaciGroup('KASUMI_16_EXTRA', shipMasterId);
    case AaciShipRestriction.AKIZUKI_FUBUKI_GROUP:
      return isAkizukiClass(shipMasterId, ctype) || isFubukiAaciGroup(shipMasterId);
    case AaciShipRestriction.FUBUKI_KITAKAMI:
      return isFubukiAaciGroup(shipMasterId) || inAaciGroup('KITAKAMI_K3', shipMasterId);
    case AaciShipRestriction.GENERIC:
      return !isSubmarine(stype);
    case AaciShipRestriction.AKIZUKI_CLASS:
      return isAkizukiClass(shipMasterId, ctype);
    case AaciShipRestriction.AKIZUKI_OR_FUBUKI_GO:
      return isAkizukiClass(shipMasterId, ctype) || isFubukiKai3Go(shipMasterId);
    case AaciShipRestriction.MAYA_K2:
      return isMayaK2(shipMasterId);
    case AaciShipRestriction.ISE_CLASS_K2:
      return isIseClassK2(shipMasterId);
    case AaciShipRestriction.MUSASHI_K2:
      return isMusashiK2(shipMasterId);
    case AaciShipRestriction.SATSUKI_FUMIZUKI_K2:
      return isSatsukiOrFumizukiK2(shipMasterId);
    case AaciShipRestriction.KINU_K2:
      return isKinuK2(shipMasterId);
    case AaciShipRestriction.UIT_I504:
      return isUitOrI504(shipMasterId);
    case AaciShipRestriction.TENRYU_K2:
      return isTenryuK2(shipMasterId) || isTatsutaK2(shipMasterId) || inAaciGroup('TENRYU_EXTRA', shipMasterId);
    case AaciShipRestriction.ISUZU_K2:
      return isIsuzuK2(shipMasterId) || inAaciGroup('KITAKAMI_K3', shipMasterId);
    case AaciShipRestriction.KASUMI_K2B:
      return isKasumiK2B(shipMasterId);
    case AaciShipRestriction.YURA_K2:
      return isYuraK2(shipMasterId);
    case AaciShipRestriction.YURA_FUBUKI_KAI3:
      return isYuraK2(shipMasterId) || isFubukiKai3(shipMasterId) || inAaciGroup('KITAKAMI_K3', shipMasterId);
    case AaciShipRestriction.CHOUKAI_MAYA_K2:
      return isChoukaiOrMayaK2(shipMasterId);
    case AaciShipRestriction.ISOKAZE_HAMAKAZE_B:
      return isIsokazeOrHamakazeB(shipMasterId);
    case AaciShipRestriction.FLETCHER_CLASS:
      return isFletcherClass(shipMasterId, ctype);
    case AaciShipRestriction.FLETCHER_OR_FUBUKI_GO:
      return isFletcherClass(shipMasterId, ctype) || isFubukiKai3Go(shipMasterId);
    case AaciShipRestriction.ATLANTA:
      return isAtlanta(shipMasterId, ctype);
    case AaciShipRestriction.YAMATO_K2:
      return isYamatoK2(shipMasterId);
    case AaciShipRestriction.HARUNA_K2B:
      return isHarunaK2B(shipMasterId);
    case AaciShipRestriction.BATTLESHIP:
      return isBattleship(stype);
    case AaciShipRestriction.BRITISH:
      return isBritish(ctype);
    case AaciShipRestriction.TATSUTA_K2:
      return isTatsutaK2(shipMasterId);
    case AaciShipRestriction.GOTLAND_K:
      return isGotlandK(shipMasterId);
    case AaciShipRestriction.FUBUKI_AACI_GROUP:
      return isFubukiAaciGroup(shipMasterId);
    case AaciShipRestriction.SHIRATSUYU_C3H_GROUP:
      return isShiratsuyuC3HAaciGroup(shipMasterId);
    default:
      return false;
  }
}
