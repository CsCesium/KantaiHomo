/**
 * Anti-Air Cut-In (AACI) Type Definitions
 * 対空カットイン種別定義
 *
 * 参考: https://wikiwiki.jp/kancolle/対空砲火
 */

import { AaciParameter, AaciParameterTable, validateAaciParameters } from './parameterRules';

// ==================== AACI 種別値 ====================

/**
 * AACI 種別値
 */
export enum AaciTypeId {
  // 秋月型専用
  AKIZUKI_1 = 1,   // 高角砲×2 + 対空電探
  AKIZUKI_2 = 2,   // 高角砲 + 対空電探
  AKIZUKI_3 = 3,   // 高角砲×2

  // 戦艦三式弾
  BB_SANSHIKI_4 = 4,  // 大口径主砲 + 三式弾 + 高射装置 + 対空電探
  BB_SANSHIKI_6 = 6,  // 大口径主砲 + 三式弾 + 高射装置

  // 汎用
  GENERIC_5 = 5,   // 特殊高角砲×2 + 対空電探
  GENERIC_7 = 7,   // 高角砲 + 高射装置 + 対空電探
  GENERIC_8 = 8,   // 高射装置 + 対空電探
  GENERIC_9 = 9,   // 高角砲 + 高射装置

  // 摩耶改二専用
  MAYA_10 = 10,    // 高角砲 + 特殊機銃 + 対空電探
  MAYA_11 = 11,    // 高角砲 + 特殊機銃

  // 汎用機銃
  GENERIC_12 = 12, // 特殊機銃 + 機銃 + 対空電探

  // 伊勢型改二/日向改二専用
  ISE_25 = 25,     // 噴進砲改二 + 対空電探 + 三式弾
  ISE_28 = 28,     // 噴進砲改二 + 対空電探

  // 武蔵改二専用
  MUSASHI_26 = 26, // 10cm連装高角砲改+増設機銃 + 対空電探

  // 皐月改二/文月改二専用
  SATSUKI_22 = 22, // 特殊機銃

  // 鬼怒改二専用
  KINU_19 = 19,    // 高角砲(非高射装置) + 特殊機銃

  // UIT-25/伊504専用
  UIT_23 = 23,     // 通常機銃

  // 天龍改二専用
  TENRYU_24 = 24,  // 高角砲 + 通常機銃

  // 五十鈴改二専用
  ISUZU_14 = 14,   // 高角砲 + 対空機銃 + 対空電探
  ISUZU_15 = 15,   // 高角砲 + 対空機銃
  OOYODO_HIRYU_27 = 27, // 10cm改+増設機銃 + 噴進砲改二 + 対空電探
  HIRYU_KITAKAMI_53 = 53, // 高角砲(対空9以上) + 電探(対空4以上)

  // 霞改二乙専用
  KASUMI_16 = 16,  // 高角砲 + 機銃 + 対空電探
  KASUMI_17 = 17,  // 高角砲 + 機銃

  // 鳥海改二/摩耶改二専用
  CHOUKAI_20 = 20, // 高角砲 + 対空電探

  // 由良改二専用
  YURA_18 = 18,    // 高角砲 + 対空電探
  YURA_FUBUKI_21 = 21, // 高角砲 + 対空電探

  // 磯風乙改/浜風乙改専用
  ISOKAZE_29 = 29, // 高角砲 + 対空電探 + 対空電探 (実質機銃2?)
  HAMAKAZE_29_ALT = 129, // 別パターン (内部識別用)

  // Fletcher級専用
  FLETCHER_34 = 34, // 5inch単装砲 Mk.30改+GFCS Mk.37×2
  FLETCHER_35 = 35, // 5inch単装砲 Mk.30改+GFCS Mk.37 + 5inch単装砲 Mk.30(改)
  FLETCHER_36 = 36, // 5inch単装砲 Mk.30(改)×2 + GFCS Mk.37
  FLETCHER_37 = 37, // 5inch単装砲 Mk.30(改)×2

  // Atlanta専用
  ATLANTA_38 = 38, // GFCS Mk.37+5inch連装両用砲(集中配備)×2 (電探なし)
  ATLANTA_39 = 39, // GFCS Mk.37+5inch連装両用砲(集中配備) + 5inch連装両用砲(集中配備)
  ATLANTA_40 = 40, // GFCS Mk.37+5inch連装両用砲(集中配備)×2 + 対空電探
  ATLANTA_41 = 41, // GFCS Mk.37+5inch連装両用砲(集中配備) + 5inch連装両用砲(集中配備) + 対空電探

  // 大和型改二専用
  YAMATO_42 = 42,  // 10cm連装高角砲群 集中配備 + 15m二重測距儀+21号電探改二
  YAMATO_43 = 43,  // 10cm連装高角砲群 集中配備 + 対空電探
  YAMATO_44 = 44,  // 10cm連装高角砲群 集中配備×2

  // 榛名改二乙専用
  HARUNA_46 = 46,  // 35.6cm連装砲(ダズル迷彩)改三/四 + 機銃 + 対空電探

  // 白露型 C3H 専用
  SHIRATSUYU_C3H_47 = 47, // 12.7cm連装砲C型改三H + C3H/25mm対空機銃増備/対空電探

  // 秋月型専用 (秋月砲改)
  AKIZUKI_48 = 48, // 10cm連装高角砲改+増設機銃(対水上電探搭載) + 対空電探 or 10cm連装高角砲改+増設機銃×2

  // 吹雪改二/改三/改三護など
  FUBUKI_49 = 49, // 特殊高角砲×2 + 対空電探(素対空4以上)
  FUBUKI_50 = 50, // 10cm連装高角砲改系×2 + 対空電探(素対空4以上) + 94式高射装置
  FUBUKI_51 = 51, // 10cm連装高角砲改系 + 対空電探(素対空4以上) + 機銃(素対空5以上)
  FUBUKI_52 = 52, // 10cm連装高角砲改×2 + 94式高射装置

  // イギリス艦専用 (汎用)
  BRITISH_32 = 32, // QF 2ポンド8連装ポンポン砲 + 16inch Mk.I三連装砲改
  BRITISH_33 = 33, // 16inch Mk.I三連装砲改 + 機銃
}

// ==================== AACI Info ====================
export interface AaciTypeInfo {
  /** 種別値 */
  id: AaciTypeId;
  /** 固定ボーナス (最低保証撃墜+N) */
  fixedBonus: number;
  /** 変動ボーナス (固定撃墜倍率) */
  variableBonus: number;
  /** 基本発動率 (推定値, 0-1) */
  baseRate: number;
  /** 発動優先度 (大きいほど優先) */
  priority: number;
  /** 説明 */
  description: string;
  /** 対象艦種/艦娘 */
  shipRestriction: AaciShipRestriction;
}

export enum AaciShipRestriction {
  MAYA_HIRYU = 'maya_hiryu',
  MAYA_HIRYU_KITAKAMI = 'maya_hiryu_kitakami',
  HIRYU_KITAKAMI = 'hiryu_kitakami',
  OOYODO_HIRYU = 'ooyodo_hiryu',
  ISUZU_FUBUKI_SHIGURE = 'isuzu_fubuki_shigure',
  KASUMI_SHARED = 'kasumi_shared',
  AKIZUKI_FUBUKI_GROUP = 'akizuki_fubuki_group',
  FUBUKI_KITAKAMI = 'fubuki_kitakami',
  /** 汎用 (潜水艦以外) */
  GENERIC = 'generic',
  /** 秋月型のみ */
  AKIZUKI_CLASS = 'akizuki',
  /** 秋月型/吹雪改三護 */
  AKIZUKI_OR_FUBUKI_GO = 'akizuki_or_fubuki_go',
  /** 摩耶改二のみ */
  MAYA_K2 = 'maya_k2',
  /** 伊勢型改二のみ */
  ISE_CLASS_K2 = 'ise_k2',
  /** 武蔵改二のみ */
  MUSASHI_K2 = 'musashi_k2',
  /** 皐月改二/文月改二のみ */
  SATSUKI_FUMIZUKI_K2 = 'satsuki_fumizuki_k2',
  /** 鬼怒改二のみ */
  KINU_K2 = 'kinu_k2',
  /** UIT-25/伊504のみ */
  UIT_I504 = 'uit_i504',
  /** 天龍改二のみ */
  TENRYU_K2 = 'tenryu_k2',
  /** 五十鈴改二のみ */
  ISUZU_K2 = 'isuzu_k2',
  /** 霞改二乙のみ */
  KASUMI_K2B = 'kasumi_k2b',
  /** 由良改二のみ */
  YURA_K2 = 'yura_k2',
  /** 由良改二/吹雪改三/吹雪改三護 */
  YURA_FUBUKI_KAI3 = 'yura_fubuki_kai3',
  /** 鳥海改二/摩耶改二 */
  CHOUKAI_MAYA_K2 = 'choukai_maya_k2',
  /** 磯風乙改/浜風乙改 */
  ISOKAZE_HAMAKAZE_B = 'isokaze_hamakaze_b',
  /** Fletcher級 */
  FLETCHER_CLASS = 'fletcher',
  /** Fletcher級/吹雪改三護 */
  FLETCHER_OR_FUBUKI_GO = 'fletcher_or_fubuki_go',
  /** Atlanta */
  ATLANTA = 'atlanta',
  /** 大和型改二 */
  YAMATO_K2 = 'yamato_k2',
  /** 榛名改二乙 */
  HARUNA_K2B = 'haruna_k2b',
  /** 戦艦のみ */
  BATTLESHIP = 'battleship',
  /** イギリス艦 */
  BRITISH = 'british',
  /** 龍田改二 */
  TATSUTA_K2 = 'tatsuta_k2',
  /** Gotland改/andra */
  GOTLAND_K = 'gotland_k',
  /** 吹雪改二/改三/改三護および特型・夕雲型改二グループ */
  FUBUKI_AACI_GROUP = 'fubuki_aaci_group',
  /** 白露改二/時雨改二・改三/村雨改二/春雨改二 */
  SHIRATSUYU_C3H_GROUP = 'shiratsuyu_c3h_group',
}

// ==================== AACI ====================
// Retain the original tie order regardless of the order of rows in the downloaded JSON.
const RESTRICTIONS: Map<AaciTypeId, AaciShipRestriction> = new Map([
  [AaciTypeId.ISUZU_15, AaciShipRestriction.ISUZU_FUBUKI_SHIGURE],
  [AaciTypeId.OOYODO_HIRYU_27, AaciShipRestriction.OOYODO_HIRYU],
  [AaciTypeId.HIRYU_KITAKAMI_53, AaciShipRestriction.HIRYU_KITAKAMI],
  [AaciTypeId.AKIZUKI_1, AaciShipRestriction.AKIZUKI_CLASS],
  [AaciTypeId.AKIZUKI_2, AaciShipRestriction.AKIZUKI_OR_FUBUKI_GO],
  [AaciTypeId.AKIZUKI_3, AaciShipRestriction.AKIZUKI_CLASS],
  [AaciTypeId.AKIZUKI_48, AaciShipRestriction.AKIZUKI_OR_FUBUKI_GO],
  [AaciTypeId.FUBUKI_50, AaciShipRestriction.AKIZUKI_FUBUKI_GROUP],
  [AaciTypeId.FUBUKI_49, AaciShipRestriction.FUBUKI_KITAKAMI],
  [AaciTypeId.FUBUKI_51, AaciShipRestriction.FUBUKI_AACI_GROUP],
  [AaciTypeId.FUBUKI_52, AaciShipRestriction.AKIZUKI_FUBUKI_GROUP],
  [AaciTypeId.MAYA_10, AaciShipRestriction.MAYA_HIRYU_KITAKAMI],
  [AaciTypeId.MAYA_11, AaciShipRestriction.MAYA_HIRYU],
  [AaciTypeId.ATLANTA_40, AaciShipRestriction.ATLANTA],
  [AaciTypeId.ATLANTA_41, AaciShipRestriction.ATLANTA],
  [AaciTypeId.ATLANTA_38, AaciShipRestriction.ATLANTA],
  [AaciTypeId.ATLANTA_39, AaciShipRestriction.ATLANTA],
  [AaciTypeId.FLETCHER_34, AaciShipRestriction.FLETCHER_OR_FUBUKI_GO],
  [AaciTypeId.FLETCHER_35, AaciShipRestriction.FLETCHER_OR_FUBUKI_GO],
  [AaciTypeId.FLETCHER_36, AaciShipRestriction.FLETCHER_OR_FUBUKI_GO],
  [AaciTypeId.FLETCHER_37, AaciShipRestriction.FLETCHER_CLASS],
  [AaciTypeId.YAMATO_42, AaciShipRestriction.YAMATO_K2],
  [AaciTypeId.YAMATO_43, AaciShipRestriction.YAMATO_K2],
  [AaciTypeId.YAMATO_44, AaciShipRestriction.YAMATO_K2],
  [AaciTypeId.HARUNA_46, AaciShipRestriction.HARUNA_K2B],
  [AaciTypeId.SHIRATSUYU_C3H_47, AaciShipRestriction.SHIRATSUYU_C3H_GROUP],
  [AaciTypeId.BB_SANSHIKI_4, AaciShipRestriction.BATTLESHIP],
  [AaciTypeId.BB_SANSHIKI_6, AaciShipRestriction.BATTLESHIP],
  [AaciTypeId.ISE_25, AaciShipRestriction.ISE_CLASS_K2],
  [AaciTypeId.ISE_28, AaciShipRestriction.ISE_CLASS_K2],
  [AaciTypeId.MUSASHI_26, AaciShipRestriction.MUSASHI_K2],
  [AaciTypeId.GENERIC_5, AaciShipRestriction.GENERIC],
  [AaciTypeId.GENERIC_7, AaciShipRestriction.GENERIC],
  [AaciTypeId.GENERIC_8, AaciShipRestriction.GENERIC],
  [AaciTypeId.GENERIC_9, AaciShipRestriction.GENERIC],
  [AaciTypeId.GENERIC_12, AaciShipRestriction.GENERIC],
  [AaciTypeId.ISUZU_14, AaciShipRestriction.ISUZU_K2],
  [AaciTypeId.KASUMI_16, AaciShipRestriction.KASUMI_SHARED],
  [AaciTypeId.KASUMI_17, AaciShipRestriction.KASUMI_K2B],
  [AaciTypeId.YURA_18, AaciShipRestriction.YURA_K2],
  [AaciTypeId.KINU_19, AaciShipRestriction.KINU_K2],
  [AaciTypeId.CHOUKAI_20, AaciShipRestriction.CHOUKAI_MAYA_K2],
  [AaciTypeId.YURA_FUBUKI_21, AaciShipRestriction.YURA_FUBUKI_KAI3],
  [AaciTypeId.SATSUKI_22, AaciShipRestriction.SATSUKI_FUMIZUKI_K2],
  [AaciTypeId.UIT_23, AaciShipRestriction.UIT_I504],
  [AaciTypeId.TENRYU_24, AaciShipRestriction.TENRYU_K2],
  [AaciTypeId.ISOKAZE_29, AaciShipRestriction.ISOKAZE_HAMAKAZE_B],
  [AaciTypeId.BRITISH_32, AaciShipRestriction.BRITISH],
  [AaciTypeId.BRITISH_33, AaciShipRestriction.BRITISH],
]);

export let AACI_DATABASE: ReadonlyMap<AaciTypeId, AaciTypeInfo> = new Map<AaciTypeId, AaciTypeInfo>();

export function aaciParametersReady(): boolean {
  return AACI_DATABASE.size === RESTRICTIONS.size;
}

export function installAaciParameters(table: AaciParameterTable): void {
  const rows = new Map<number, AaciParameter>();
  for (const row of validateAaciParameters(table).types) rows.set(row.id, row);
  const next = new Map<AaciTypeId, AaciTypeInfo>();
  RESTRICTIONS.forEach((restriction, id) => {
    const row = rows.get(id);
    if (!row) throw new Error('Missing AACI parameters for type ' + id);
    next.set(id, {
      id, shipRestriction: restriction, fixedBonus: row.fixedBonus, variableBonus: row.variableBonus,
      baseRate: row.baseRate, priority: row.priority, description: row.description,
    });
  });
  AACI_DATABASE = next;
}

export function getAaciInfo(typeId: AaciTypeId): AaciTypeInfo | undefined {
  return AACI_DATABASE.get(typeId);
}

export function getAllAaciTypesSorted(): AaciTypeInfo[] {
  return Array.from(AACI_DATABASE.values())
    .sort((a, b) => b.priority - a.priority);
}

