/**
 * Transport Point (TP) Type Definitions and Constants
 *
 * TP is used in transport operations to reduce the transport gauge.
 * Total TP = Sum of ship type TP + Sum of equipment TP + Special bonuses
 *
 * Reference: https://wikiwiki.jp/kancolle/
 */

// ==================== Ship Type TP Values ====================

/**
 * Ship type IDs (stype)
 */
export enum ShipType {
  // Escort Ships
  CoastalDefenseShip = 1,  // 海防艦 (DE)

  // Destroyers
  Destroyer = 2,           // 駆逐艦 (DD)

  // Light Cruisers
  LightCruiser = 3,        // 軽巡洋艦 (CL)
  TorpedoCruiser = 4,      // 重雷装巡洋艦 (CLT)

  // Heavy Cruisers
  HeavyCruiser = 5,        // 重巡洋艦 (CA)
  AviationCruiser = 6,     // 航空巡洋艦 (CAV)

  // Carriers
  LightCarrier = 7,        // 軽空母 (CVL)
  StandardCarrier = 11,    // 正規空母 (CV)
  ArmoredCarrier = 18,     // 装甲空母 (CVB)

  // Battleships
  FastBattleship = 8,      // 高速戦艦 (FBB)
  Battleship = 9,          // 戦艦 (BB)
  AviationBattleship = 10, // 航空戦艦 (BBV)

  // Submarines
  Submarine = 13,          // 潜水艦 (SS)
  SubmarineCarrier = 14,   // 潜水空母 (SSV)

  // Auxiliary Ships
  FleetOilerAlternate = 15, // 補給艦
  SeaplaneTender = 16,     // 水上機母艦 (AV)
  AmphibiousAssaultShip = 17, // 揚陸艦 (LHA)
  RepairShip = 19,         // 工作艦 (AR)
  SubmarineTender = 20,    // 潜水母艦 (AS)
  TrainingCruiser = 21,    // 練習巡洋艦 (CT)
  FleetOiler = 22,         // 補給艦 (AO)
}

// Keep the existing public lookups. Values come from the session's validated transport table.
export {
  SHIP_TYPE_TP, SPECIAL_SHIP_TP, EQUIPMENT_TP, CONSUMABLE_TP_EQUIPMENT,
  getShipTypeTP, getSpecialShipTP, getEquipmentTP, isTransportEquipment, isConsumableTPEquipment,
} from './transportIndex';

// ==================== Equipment TP Values ====================

/**
 * Equipment master IDs for transport equipment
 */
export enum TransportEquipId {
  // Drum Can
  DrumCanister = 75,                    // ドラム缶(輸送用)

  // Daihatsu Landing Craft series
  Daihatsu = 68,                        // 大発動艇
  DaihatsuType89Tank = 166,             // 大発動艇(八九式中戦車＆陸戦隊)
  TokuDaihatsu = 193,                   // 特大発動艇
  TokuDaihatsuTank11 = 230,             // 特大発動艇+戦車第11連隊
  ArmedDaihatsu = 409,                  // 武装大発
  DaihatsuPanzerII = 436,               // 大発動艇(II号戦車/北アフリカ仕様)
  M4A1DD = 355,                         // M4A1 DD
  TokuDaihatsuChiha = 494,              // 特大発動艇+チハ
  TokuDaihatsuChihaKai = 495,           // 特大発動艇+チハ改
  DaihatsuHoniI = 449,                  // 大発動艇(一式砲戦車搭載)

  // Special Landing Craft
  Type2Amphibious = 167,                // 特二式内火艇

  // Combat Rations
  CombatRation = 145,                   // 戦闘糧食
  CombatRationSpecial = 241,            // 戦闘糧食(特別なおにぎり)
  SanmaCan = 150,                       // 秋刀魚の缶詰

  // Landing Craft (Amphibious Tank)
  ArmoredBoat = 408,                    // 装甲艇(AB艇)
  ArmedDaihatsuKai = 482,               // 特大発動艇+Ⅲ号戦車(北アフリカ仕様)
}

// ==================== Special Ship Bonuses ====================

/**
 * Ship master IDs with special TP bonuses
 */
export enum SpecialTPShipId {
  KinuKaiNi = 487,
}

// ==================== Victory Multipliers ====================

/**
 * Victory rank
 */
export enum VictoryRank {
  S = 'S',
  A = 'A',
  B = 'B',  // Transport fails below A
  C = 'C',
  D = 'D',
  E = 'E',
}

/**
 * TP multipliers by victory rank
 */
export const VICTORY_MULTIPLIERS: Record<VictoryRank, number> = {
  [VictoryRank.S]: 1.0,
  [VictoryRank.A]: 0.7,
  [VictoryRank.B]: 0,  // Transport fails
  [VictoryRank.C]: 0,
  [VictoryRank.D]: 0,
  [VictoryRank.E]: 0,
};

/**
 * Get TP multiplier for a victory rank
 */
export function getVictoryMultiplier(rank: VictoryRank): number {
  return VICTORY_MULTIPLIERS[rank];
}

// ==================== Fleet Types ====================

/**
 * Fleet formation types for transport operations
 */
export enum FleetType {
  /** Single fleet (通常艦隊) */
  Single = 1,
  /** Combined Fleet - Carrier Task Force (機動部隊) */
  CarrierTaskForce = 2,
  /** Combined Fleet - Surface Task Force (水上部隊) */
  SurfaceTaskForce = 3,
  /** Combined Fleet - Transport Escort (輸送護衛部隊) */
  TransportEscort = 4,
}

/**
 * Check if fleet type is a combined fleet
 */
export function isCombinedFleet(fleetType: FleetType): boolean {
  return fleetType !== FleetType.Single;
}
