
// ==================== 状态管理类 ====================
import { Admiral, Materials, Deck, Ship, Ndock, Kdock, Quest, QuestState } from "../../domain/models";
import type { LbasBase, LbasSquadron } from '../../domain/models/struct/lbas';
import type { MapResourceGain } from '../../domain/models/struct/map';
import type { DamageControlItem } from '../../domain/models/struct/slotitem';
import type { PurchasedItem } from '../../domain/models/struct/useitem';
import { getSortieContext } from '../../domain/service/sortie';
import { kvSet } from "../../infra/storage/kv";
import {
  GameState,
  StateChangeListener,
  ExpChange,
  AdmiralSnapshot,
  MaterialsSnapshot,
  SortieResourceGains,
  DeckSnapshot,
  ShipState,
  ShipSpecialEquip,
  SenkaInfo,
  RankingSnapshot,
  StateChangeType,
  NDockSnapShot,
  KDockSnapShot,
  QuestSnapshot,
  CurrentBattleState,
  BattleStatusSnapshot,
  BattleResultSnapshot,
  FleetBattleStatus,
  EnemyBattleStatus,
  ShipBattleStatus,
  MapGaugeSnapshot,
  ShipModernizationCaps
} from "./type";

/**
 * 获取战果统计周期 ID（CST UTC+8 基准）。
 *
 * 今日周期为 01:00 ≤ CST < 次日 01:00。
 * 00:xx CST 仍归属前一天周期。
 */
function getCSTSenkaPeriodId(ts?: number): string {
  const ms = ts !== undefined ? ts : Date.now();
  const cstMs = ms + 8 * 60 * 60 * 1000; // CST = UTC+8
  const d = new Date(cstMs);
  const h = d.getUTCHours();

  const periodDate = h >= 1 ? d : new Date(cstMs - 24 * 60 * 60 * 1000);
  const y = periodDate.getUTCFullYear();
  const mo = periodDate.getUTCMonth() + 1;
  const day = periodDate.getUTCDate();

  return `${y}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * 获取战果月份 ID（CST UTC+8，01:00 为月内日界线）。
 */
function getCSTSenkaMonthId(ts?: number): string {
  const ms = ts !== undefined ? ts : Date.now();
  const cstMs = ms + 8 * 60 * 60 * 1000;
  const d = new Date(cstMs);
  const periodDate = d.getUTCHours() >= 1 ? d : new Date(cstMs - 24 * 60 * 60 * 1000);
  const y = periodDate.getUTCFullYear();
  const mo = periodDate.getUTCMonth() + 1;

  return `${y}-${String(mo).padStart(2, '0')}`;
}

const SENKA_EXP_PER_POINT = 1428;

/** 损管/女神 master ID 常量 */
const DAMAGE_CONTROL_MASTER_ID = 42;
const GODDESS_MASTER_ID = 43;

function sortieResourceGainId(gain: MapResourceGain): number | undefined {
  const itemId = gain.itemId;
  if (itemId !== undefined && itemId >= 1 && itemId <= 8) return itemId;

  const iconId = gain.iconId;
  if (iconId !== undefined && iconId >= 1 && iconId <= 8) return iconId;

  return undefined;
}

function deckToSnapshot(deck: Deck, capturedAt: number): DeckSnapshot {
  const snapshot: DeckSnapshot = {
    deckId: deck.deckId,
    name: deck.name,
    shipUids: deck.shipUids.slice(),
    expeditionReturnTime: deck.expedition?.returnTime ?? null,
    expeditionMissionId: deck.expedition?.missionId ?? 0,
    capturedAt,
  };
  return snapshot;
}

class GameStateManager {
  private state: GameState = {
    admiral: null,
    materials: null,
    useItemCounts: null,
    purchasedItems: null,
    sortieResourceGains: null,
    decks: [],
    combinedFleetType: 0,
    Ndocks:[],
    Kdocks:[],
    quests: [],
    ships: new Map(),
    currentBattle: {
      status: null,
      result: null,
      lastUpdatedAt: 0,
    },
    mapGauges: [],
    lbases: [],
    currentLbasAreaId: 0,
    lastUpdatedAt: 0,
    shipMasterNames: new Map(),
    shipMasterMaxSupply: new Map(),
    shipMasterSoku: new Map(),
    shipMasterStype: new Map(),
    shipMasterCtype: new Map(),
    shipMasterKyoukaCaps: new Map(),
    slotItemEquipTypes: new Map(),
    slotItemIconTypes: new Map(),
    slotItemLos: new Map(),
    slotItemAa: new Map(),
    slotItemArmor: new Map(),
    slotItemAsw: new Map(),
    slotItemHit: new Map(),
    slotItemEvasion: new Map(),
    slotItemDistance: new Map(),
    slotItemFire: new Map(),
    slotItemTorp: new Map(),
    slotItemBomb: new Map(),
    slotItemSpeed: new Map(),
    slotItemRange: new Map(),
    slotItemRare: new Map(),
    slotItemCost: new Map(),
    slotItemNames: new Map(),
    useItemMasterNames: new Map(),
    slotItemIndex: new Map(),
    slotItemInventoryReady: false,
    slotItemLocks: new Map(),
    slotItemLevels: new Map(),
    slotItemAlvs: new Map(),
    shipGraphFilenames: new Map(),
    gameServerUrl: null,
  };

  private listeners: Set<StateChangeListener> = new Set();

  private expHistory: ExpChange[] = [];
  private readonly MAX_EXP_HISTORY = 100;

  /** 当前出击中已使用退避机制的舰娘 UID 集合。
   * BATTLE_RESULT 会从 api_escape 读取退避候选并暂存在 SortieContext，
   * 之后由 /api_req_(combined_battle|sortie)/goback_port 成功响应确认。
   * 故"联合舰队退避 + 拖船"和"单舰退避（无拖船）"两种场景都覆盖。
   * 回港时（PortHandler）清除。
   * 这些舰娘不计入大破警告，UI 会以退避灰色遮罩显示。 */
  private escapedShipUids: Set<number> = new Set();

  /** 当前出击中已经发动过旗舰特殊攻击的舰娘 UID 及发动次数。 */
  private specialAttackTriggeredShipCounts: Map<number, number> = new Map();

  /** 每日战果追踪（含 CST 周期 ID，用于跨周期重置） */
  private dailySenkaStart: { exp: number; time: number; date: string } | null = null;

  /** 战绩页面战果快照 */
  private rankingSnapshot: RankingSnapshot | null = null;

  // ==================== 状态更新 ====================

  /**
   * 更新提督信息
   */
  updateAdmiral(admiral: Admiral): void {
    const oldExp = this.state.admiral?.experience ?? 0;
    const newExp = admiral.experience;

    this.state.admiral = {
      memberId: admiral.memberId,
      nickname: admiral.nickname,
      level: admiral.level,
      experience: admiral.experience,
      maxShips: admiral.maxShips,
      maxSlotItems: admiral.maxSlotItems,
      rank: admiral.rank,
      capturedAt: Date.now(),
    };

    // 记录经验变化
    if (oldExp > 0 && newExp !== oldExp) {
      this.recordExpChange(oldExp, newExp);
    }

    // 初始化或跨日重置每日战果追踪
    this.ensureDailySenka(newExp);

    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('admiral');
  }

  /**
   * 更新资源
   */
  updateMaterials(materials: Materials): void {
    this.state.materials = {
      fuel: materials.fuel,
      ammo: materials.ammo,
      steel: materials.steel,
      bauxite: materials.bauxite,
      instantBuild: materials.instantBuild,
      instantRepair: materials.instantRepair,
      devMaterial: materials.devMaterial,
      screw: materials.screw,
      capturedAt: Date.now(),
    };

    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('materials');
  }

  /**
   * 更新道具数量（来自 require_info / useitem 同类全量数据）。
   */
  updateUseItems(items: ReadonlyArray<{ itemId: number; count: number }>): void {
    const next = new Map<number, number>();
    for (const item of items) {
      if (item.itemId > 0) {
        next.set(item.itemId, item.count);
      }
    }
    this.state.useItemCounts = next;
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('materials');
  }

  updatePurchasedItems(items: ReadonlyArray<PurchasedItem> | null): void {
    if (items === null && this.state.purchasedItems === null) return;
    this.state.purchasedItems = items ? new Map(items.map(item => [item.packageId, item])) : null;
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('materials');
  }

  claimPurchasedItem(packageId: number): void {
    const items = this.state.purchasedItems;
    const item = items?.get(packageId);
    if (!items || !item) return;
    if (item.count <= 1) items.delete(packageId);
    else items.set(packageId, { ...item, count: item.count - 1 });
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('materials');
  }

  getKnownUseItemCount(itemId: number): number | undefined {
    const counts = this.state.useItemCounts;
    return counts ? (counts.get(itemId) ?? 0) : undefined;
  }

  getUseItemCount(itemId: number): number {
    return this.getKnownUseItemCount(itemId) ?? 0;
  }

  recordUseItemDrop(itemId: number): void {
    const counts = this.state.useItemCounts;
    if (!counts || itemId <= 0) return;
    counts.set(itemId, (counts.get(itemId) ?? 0) + 1);
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('materials');
  }

  patchMaterials(update: {
    fuel?: number;
    ammo?: number;
    steel?: number;
    bauxite?: number;
    instantBuild?: number;
    instantRepair?: number;
    devMaterial?: number;
    screw?: number;
  }): void {
    const current = this.state.materials;
    if (!current) return;

    this.state.materials = {
      fuel: update.fuel ?? current.fuel,
      ammo: update.ammo ?? current.ammo,
      steel: update.steel ?? current.steel,
      bauxite: update.bauxite ?? current.bauxite,
      instantBuild: update.instantBuild ?? current.instantBuild,
      instantRepair: update.instantRepair ?? current.instantRepair,
      devMaterial: update.devMaterial ?? current.devMaterial,
      screw: update.screw ?? current.screw,
      capturedAt: Date.now(),
    };
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('materials');
  }

  /**
   * 累加本次出击获得的资源（来自资源点 api_itemget）。
   * api_id/api_icon_id: 1=燃料, 2=弹药, 3=钢材, 4=铝土,
   *                    5=高速建造材, 6=高速修复材, 7=开发资材, 8=改修资材
   */
  addSortieResourceGains(gains: ReadonlyArray<MapResourceGain>): void {
    if (!gains || gains.length === 0) return;

    const prev = this.state.sortieResourceGains;
    const next: SortieResourceGains = {
      fuel: prev?.fuel ?? 0,
      ammo: prev?.ammo ?? 0,
      steel: prev?.steel ?? 0,
      bauxite: prev?.bauxite ?? 0,
      instantBuild: prev?.instantBuild ?? 0,
      instantRepair: prev?.instantRepair ?? 0,
      devMaterial: prev?.devMaterial ?? 0,
      screw: prev?.screw ?? 0,
      updatedAt: prev?.updatedAt ?? 0,
    };

    let changed = false;
    for (const g of gains) {
      const id = sortieResourceGainId(g);
      const count = g.count ?? 0;
      if (!id || count <= 0) continue;
      switch (id) {
        case 1: next.fuel += count; changed = true; break;
        case 2: next.ammo += count; changed = true; break;
        case 3: next.steel += count; changed = true; break;
        case 4: next.bauxite += count; changed = true; break;
        case 5: next.instantBuild += count; changed = true; break;
        case 6: next.instantRepair += count; changed = true; break;
        case 7: next.devMaterial += count; changed = true; break;
        case 8: next.screw += count; changed = true; break;
        default: break;
      }
    }

    if (!changed) return;
    next.updatedAt = Date.now();
    this.state.sortieResourceGains = next;
    this.state.lastUpdatedAt = next.updatedAt;
    this.notifyListeners('sortieGains');
  }

  /** 清除本次出击累计资源（出击开始 / 回港时调用） */
  clearSortieResourceGains(): void {
    if (this.state.sortieResourceGains === null) return;
    this.state.sortieResourceGains = null;
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('sortieGains');
  }

  /**
   * 更新修理渠
   */
  updateNDocks(ndocks:Ndock[]):void{
    const capturedAt = Date.now();
    this.state.Ndocks = ndocks.map(dock=>({
      dockId:dock.dockId,
      state:dock.state,
      shipUid:dock.shipUid,
      completeTime:dock.completeTime,
      completeTimeStr:dock.completeTimeStr,
      fuelCost:dock.cost?.fuel ?? 0,
      steelCost:dock.cost?.steel ?? 0,
      capturedAt
    }));
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('ndocks');
  }
  /**
   * 更新建造渠
   */
  updateKDocks(kdocks:Kdock[]):void{
    this.state.Kdocks = kdocks.map(dock=>({
      dockId:dock.dockId,
      state:dock.state,
      createdShipMasterId:dock.createdShipMasterId,
      completeTime:dock.completeTime,
      capturedAt:Date.now()
    }));
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('kdocks');
  }
  /**
   * 更新舰队
   */
  updateDecks(decks: Deck[]): void {
    if (decks.length === 0) return;

    const capturedAt = Date.now();
    const incoming = new Map<number, DeckSnapshot>();
    for (const deck of decks) {
      incoming.set(deck.deckId, deckToSnapshot(deck, capturedAt));
    }

    const seen = new Set<number>();
    const merged: DeckSnapshot[] = [];
    for (const deck of this.state.decks) {
      const nextDeck = incoming.get(deck.deckId);
      merged.push(nextDeck ?? deck);
      seen.add(deck.deckId);
    }
    for (const deck of decks) {
      if (seen.has(deck.deckId)) continue;
      const nextDeck = incoming.get(deck.deckId);
      if (nextDeck) {
        merged.push(nextDeck);
        seen.add(deck.deckId);
      }
    }

    // Non-port APIs can return only the touched sortie fleet. Merge those
    // partial updates so absent fleets are not cleared from the panel.
    this.state.decks = merged.sort((a, b) => a.deckId - b.deckId);

    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('decks');
  }

  /**
   * 局部更新某个舰队的远征状态。用于 `/api_req_mission/start` 等远征类
   * API 在下一次 `/api_port/port` 到来之前同步 UI；deckId 在内存里不存在
   * 时静默忽略（port 刷新会兜底）。
   */
  patchDeckExpedition(deckId: number, missionId: number, returnTime: number | null): void {
    let mutated = false;
    this.state.decks = this.state.decks.map(d => {
      if (d.deckId !== deckId) return d;
      if (d.expeditionMissionId === missionId && d.expeditionReturnTime === returnTime) {
        return d;
      }
      mutated = true;
      return {
        deckId: d.deckId,
        name: d.name,
        shipUids: d.shipUids,
        expeditionReturnTime: returnTime,
        expeditionMissionId: missionId,
        capturedAt: Date.now(),
      };
    });
    if (mutated) {
      this.state.lastUpdatedAt = Date.now();
      this.notifyListeners('decks');
    }
  }

  patchDeckShip(deckId: number, shipIdx: number, shipUid: number): void {
    if (deckId <= 0) return;
    const targetDeck = this.state.decks.find(d => d.deckId === deckId);
    if (!targetDeck) return;
    const targetIdx = Math.max(0, shipIdx);
    const sourceDeck = shipUid > 0
      ? this.state.decks.find(d => d.shipUids.indexOf(shipUid) >= 0)
      : undefined;
    const sourceDeckId = sourceDeck?.deckId ?? 0;
    const sourceDeckIdx = sourceDeck?.shipUids.indexOf(shipUid) ?? -1;
    const displacedShipUid = shipUid > 0 && targetIdx < targetDeck.shipUids.length
      ? targetDeck.shipUids[targetIdx]
      : -1;
    const capturedAt = Date.now();
    let mutated = false;

    this.state.decks = this.state.decks.map(d => {
      const isTargetDeck = d.deckId === deckId;
      let nextShipUids = d.shipUids.slice();

      if (!isTargetDeck) {
        if (shipUid > 0 && d.deckId === sourceDeckId && sourceDeckIdx >= 0) {
          if (displacedShipUid > 0) {
            nextShipUids[sourceDeckIdx] = displacedShipUid;
          } else {
            nextShipUids.splice(sourceDeckIdx, 1);
          }
          mutated = true;
          return { ...d, shipUids: nextShipUids.filter(uid => uid > 0), capturedAt };
        }
        return d;
      }

      if (shipUid === -2) {
        nextShipUids = nextShipUids.length > 0 ? [nextShipUids[0]] : [];
      } else if (shipUid === -1) {
        if (targetIdx < nextShipUids.length) {
          nextShipUids.splice(targetIdx, 1);
        }
      } else if (shipUid > 0) {
        const sourceIdx = nextShipUids.indexOf(shipUid);
        if (sourceIdx >= 0) {
          if (sourceIdx === targetIdx) {
            return d;
          }
          if (targetIdx >= nextShipUids.length) {
            nextShipUids.splice(sourceIdx, 1);
            nextShipUids.push(shipUid);
          } else {
            const targetShipUid = nextShipUids[targetIdx];
            nextShipUids[targetIdx] = shipUid;
            nextShipUids[sourceIdx] = targetShipUid;
          }
        } else if (targetIdx >= nextShipUids.length) {
          nextShipUids.push(shipUid);
        } else {
          nextShipUids[targetIdx] = shipUid;
        }
      } else {
        return d;
      }

      mutated = true;
      return { ...d, shipUids: nextShipUids.filter(uid => uid > 0), capturedAt };
    });

    if (mutated) {
      this.state.lastUpdatedAt = capturedAt;
      this.notifyListeners('decks');
    }
  }

  private questToSnapshot(quest: Quest, capturedAt: number): QuestSnapshot {
    return {
      questId: quest.questId,
      title: quest.title,
      detail: quest.detail,
      state: quest.state,
      category: quest.category,
      type: quest.type,
      progress: quest.progress,
      updatedAt: quest.updatedAt,
      capturedAt,
    };
  }

  /**
   * 更新任务。
   *
   * questlist 按 tab 返回局部列表，因此普通响应合并缓存；tab=0（全部）响应可全量覆盖。
   * 缓存保留未接取/已完成任务，供 start/stop 接口即时切换状态；面板只展示 ACTIVE。
   */
  updateQuests(quests: Quest[], replaceAll: boolean = false): void {
    const capturedAt = Date.now();
    const incoming = new Map<number, QuestSnapshot>();
    for (const quest of quests) {
      if (quest.questId <= 0) {
        continue;
      }
      incoming.set(quest.questId, this.questToSnapshot(quest, capturedAt));
    }

    if (replaceAll) {
      this.state.quests = Array.from(incoming.values());
      this.state.lastUpdatedAt = capturedAt;
      this.notifyListeners('quests');
      return;
    }

    if (incoming.size === 0) return;

    const merged: QuestSnapshot[] = [];
    const seen = new Set<number>();
    for (const existing of this.state.quests) {
      const next = incoming.get(existing.questId);
      if (next) {
        merged.push(next);
        incoming.delete(existing.questId);
      } else {
        merged.push(existing);
      }
      seen.add(existing.questId);
    }

    for (const quest of quests) {
      const next = incoming.get(quest.questId);
      if (next && !seen.has(next.questId)) {
        merged.push(next);
        seen.add(next.questId);
      }
    }

    this.state.quests = merged;

    this.state.lastUpdatedAt = capturedAt;
    this.notifyListeners('quests');
  }

  /** 接取/停止接口只返回成功标记，在已有任务快照上即时更新状态。 */
  setQuestState(questId: number, state: QuestState): void {
    const capturedAt = Date.now();
    let changed = false;
    this.state.quests = this.state.quests.map((quest: QuestSnapshot): QuestSnapshot => {
      if (quest.questId !== questId || quest.state === state) return quest;
      changed = true;
      return { ...quest, state, updatedAt: capturedAt, capturedAt };
    });
    if (!changed) return;
    this.state.lastUpdatedAt = capturedAt;
    this.notifyListeners('quests');
  }

  removeQuest(questId: number): void {
    const before = this.state.quests.length;
    this.state.quests = this.state.quests.filter((quest: QuestSnapshot) => quest.questId !== questId);
    if (this.state.quests.length === before) {
      return;
    }

    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('quests');
  }

  /**
   * 更新舰船（批量）
   */
  updateShips(ships: Ship[]): void {
    for (const ship of ships) {
      this.updateShip(ship, false);
    }

    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('ships');
  }

  /**
   * 更新单艘舰船
   */
  updateShip(ship: Ship, notify = true): void {
    const hpPercent = ship.hpMax > 0 ? ship.hpNow / ship.hpMax : 1;

    // 从图鉴缓存派生名称和最大补给量
    const name = this.state.shipMasterNames.get(ship.masterId) ?? `#${ship.masterId}`;
    const maxSupply = this.state.shipMasterMaxSupply.get(ship.masterId);
    const fuelMax = maxSupply?.fuelMax ?? 0;
    const ammoMax = maxSupply?.ammoMax ?? 0;
    const needsResupply = fuelMax > 0
      ? (ship.fuel < fuelMax || ship.ammo < ammoMax)
      : false;

    const slots: number[] = Array.isArray(ship.slots) ? [...ship.slots] : [];
    const onslot: number[] = Array.isArray(ship.onslot) ? [...ship.onslot] : [];
    const slotCount: number = typeof ship.slotCount === 'number' ? ship.slotCount : slots.length;
    const exSlot: number = typeof ship.exSlot === 'number' ? ship.exSlot : 0;

    this.state.ships.set(ship.uid, {
      uid: ship.uid,
      masterId: ship.masterId,
      name,
      level: ship.level,
      expToNext: ship.expToNext,
      hpNow: ship.hpNow,
      hpMax: ship.hpMax,
      cond: ship.cond,
      fuel: ship.fuel,
      ammo: ship.ammo,
      fuelMax,
      ammoMax,
      needsResupply,
      ndockTimeMs: ship.ndock?.timeMs ?? 0,
      ndockFuel: ship.ndock?.cost?.fuel ?? 0,
      ndockSteel: ship.ndock?.cost?.steel ?? 0,
      slots,
      onslot,
      slotCount,
      exSlot,
      scoutCur: ship.stats?.scout?.current ?? 0,
      aswCur: ship.stats?.asw?.current ?? 0,
      fireCur: ship.stats?.firepower?.current ?? 0,
      aaCur: ship.stats?.antiAir?.current ?? 0,
      armorCur: ship.stats?.armor?.current ?? 0,
      evasionCur: ship.stats?.evasion?.current ?? 0,
      torpCur: ship.stats?.torpedo?.current ?? 0,
      luckCur: ship.stats?.luck?.current ?? 0,
      mod: ship.mod,
      speed: ship.speed ?? 0,
      range: ship.range ?? 0,
      hpPercent,
      isTaiha: hpPercent <= 0.25,
      isChuuha: hpPercent <= 0.5,
    });

    if (notify) {
      this.state.lastUpdatedAt = Date.now();
      this.notifyListeners('ships');
    }
  }

  /**
   * 批量更新舰船补给字段（补给 API 专用，仅修改 fuel/ammo/onslot，不覆盖其他字段）
   */
  patchShipsSupply(updates: ReadonlyArray<{ uid: number; fuel: number; ammo: number; onslot: number[] }>): void {
    for (const u of updates) {
      const existing = this.state.ships.get(u.uid);
      if (!existing) continue;
      const fuelMax = existing.fuelMax;
      const ammoMax = existing.ammoMax;
      const needsResupply = fuelMax > 0 ? (u.fuel < fuelMax || u.ammo < ammoMax) : false;
      this.state.ships.set(u.uid, {
        ...existing,
        fuel: u.fuel,
        ammo: u.ammo,
        onslot: [...u.onslot],
        needsResupply,
      });
    }
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('ships');
  }

  private removeSlotItemFromOtherShips(itemUid: number, keepShipUid: number, keepSlotIdx: number, keepExSlot: boolean): boolean {
    if (itemUid <= 0) return false;
    let changed = false;

    this.state.ships.forEach((ship, uid) => {
      let shipChanged = false;
      const slots = ship.slots.map((slotUid, idx) => {
        if (slotUid !== itemUid || (uid === keepShipUid && idx === keepSlotIdx && !keepExSlot)) {
          return slotUid;
        }
        shipChanged = true;
        return -1;
      });
      let exSlot = ship.exSlot;
      if (exSlot === itemUid && !(uid === keepShipUid && keepExSlot)) {
        exSlot = -1;
        shipChanged = true;
      }
      if (shipChanged) {
        this.state.ships.set(uid, { ...ship, slots, exSlot });
        changed = true;
      }
    });

    return changed;
  }

  patchShipSlot(shipUid: number, slotIdx: number, itemUid: number): void {
    if (shipUid <= 0 || slotIdx < 0) return;
    const existing = this.state.ships.get(shipUid);
    if (!existing) return;

    if (slotIdx >= Math.max(existing.slotCount, existing.slots.length)) return;
    const nextItemUid = itemUid > 0 ? itemUid : -1;
    const removedElsewhere = this.removeSlotItemFromOtherShips(nextItemUid, shipUid, slotIdx, false);
    const base = this.state.ships.get(shipUid) ?? existing;
    const slots = base.slots.slice();
    while (slots.length <= slotIdx) {
      slots.push(-1);
    }
    if (slots[slotIdx] === nextItemUid && !removedElsewhere) return;

    slots[slotIdx] = nextItemUid;
    this.state.ships.set(shipUid, { ...base, slots });
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('ships');
  }

  patchShipExSlot(shipUid: number, itemUid: number): void {
    if (shipUid <= 0) return;
    const existing = this.state.ships.get(shipUid);
    if (!existing) return;

    const nextItemUid = itemUid > 0 ? itemUid : -1;
    const removedElsewhere = this.removeSlotItemFromOtherShips(nextItemUid, shipUid, -1, true);
    const base = this.state.ships.get(shipUid) ?? existing;
    if (base.exSlot === nextItemUid && !removedElsewhere) return;

    this.state.ships.set(shipUid, { ...base, exSlot: nextItemUid });
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('ships');
  }

  patchShipUnsetSlots(shipUid: number): void {
    if (shipUid <= 0) return;
    const existing = this.state.ships.get(shipUid);
    if (!existing) return;

    const slots = existing.slots.map((_slotUid, idx) => idx < existing.slotCount ? -1 : existing.slots[idx]);
    this.state.ships.set(shipUid, { ...existing, slots });
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('ships');
  }

  patchShipSlotExchange(shipUid: number, srcIdx: number, dstIdx: number): void {
    if (shipUid <= 0 || srcIdx < 0 || dstIdx < 0 || srcIdx === dstIdx) return;
    const existing = this.state.ships.get(shipUid);
    if (!existing) return;

    const slots = existing.slots.slice();
    const limit = Math.max(existing.slotCount, slots.length);
    if (srcIdx >= limit || dstIdx >= limit) return;
    while (slots.length < limit) {
      slots.push(-1);
    }
    const tmp = slots[srcIdx];
    slots[srcIdx] = slots[dstIdx];
    slots[dstIdx] = tmp;

    this.state.ships.set(shipUid, { ...existing, slots });
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('ships');
  }

  patchShipSlotDeprive(
    unsetShipUid: number,
    setShipUid: number,
    unsetSlotKind: number,
    setSlotKind: number,
    unsetIdx: number,
    setIdx: number
  ): void {
    if (unsetShipUid <= 0 || setShipUid <= 0) return;
    if (unsetSlotKind !== 0 && unsetSlotKind !== 1) return;
    if (setSlotKind !== 0 && setSlotKind !== 1) return;

    const unsetShip = this.state.ships.get(unsetShipUid);
    const setShip = this.state.ships.get(setShipUid);
    if (!unsetShip || !setShip) return;
    if (unsetSlotKind === 0 && unsetIdx < 0) return;
    if (setSlotKind === 0 && setIdx < 0) return;
    if (unsetShipUid === setShipUid && unsetSlotKind === setSlotKind && unsetIdx === setIdx) return;

    const unsetSlots = unsetShip.slots.slice();
    const setSlots = unsetShipUid === setShipUid ? unsetSlots : setShip.slots.slice();
    const unsetLimit = Math.max(unsetShip.slotCount, unsetSlots.length);
    const setLimit = Math.max(setShip.slotCount, setSlots.length);
    if (unsetSlotKind === 0 && unsetIdx >= unsetLimit) return;
    if (setSlotKind === 0 && setIdx >= setLimit) return;
    while (unsetSlotKind === 0 && unsetSlots.length < unsetLimit) {
      unsetSlots.push(-1);
    }
    while (setSlotKind === 0 && setSlots.length < setLimit) {
      setSlots.push(-1);
    }

    const unsetItemUid = unsetSlotKind === 1 ? unsetShip.exSlot : unsetSlots[unsetIdx];
    if (unsetItemUid <= 0) return;

    let nextUnsetExSlot = unsetShip.exSlot;
    let nextSetExSlot = setShip.exSlot;
    if (unsetSlotKind === 1) {
      nextUnsetExSlot = -1;
    } else {
      unsetSlots[unsetIdx] = -1;
    }
    if (setSlotKind === 1) {
      nextSetExSlot = unsetItemUid;
    } else {
      setSlots[setIdx] = unsetItemUid;
    }

    if (unsetShipUid === setShipUid) {
      this.state.ships.set(unsetShipUid, {
        ...unsetShip,
        slots: unsetSlots,
        exSlot: setSlotKind === 1 ? nextSetExSlot : nextUnsetExSlot,
      });
    } else {
      this.state.ships.set(unsetShipUid, {
        ...unsetShip,
        slots: unsetSlots,
        exSlot: nextUnsetExSlot,
      });
      this.state.ships.set(setShipUid, {
        ...setShip,
        slots: setSlots,
        exSlot: nextSetExSlot,
      });
    }
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('ships');
  }

  /**
   * 批量更新舰船 HP（战斗结算专用，仅覆盖 hpNow/hpMax 与派生伤害状态字段，
   * 其他字段保持不变）。BATTLE_RESULT 之后调用，以便主面板与侧边栏在
   * 下一次 /api_port/port 之前就反映真实战后 HP。
   */
  patchShipsHp(updates: ReadonlyArray<{ uid: number; hpNow: number; hpMax: number }>): void {
    let changed = false;
    for (const u of updates) {
      const existing = this.state.ships.get(u.uid);
      if (!existing) continue;
      const hpMax = u.hpMax > 0 ? u.hpMax : existing.hpMax;
      const hpNow = Math.max(0, u.hpNow);
      const hpPercent = hpMax > 0 ? hpNow / hpMax : 0;
      this.state.ships.set(u.uid, {
        ...existing,
        hpNow,
        hpMax,
        hpPercent,
        isTaiha: hpPercent <= 0.25,
        isChuuha: hpPercent <= 0.5,
      });
      changed = true;
    }
    if (changed) {
      this.state.lastUpdatedAt = Date.now();
      this.notifyListeners('ships');
    }
  }

  /**
   * 删除舰船（解体/近代化改修消耗）
   */
  removeShips(uids: number[]): void {
    for (const uid of uids) {
      this.state.ships.delete(uid);
    }

    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('ships');
  }

  /**
   * 批量更新（Port 数据）
   */
  updateFromPort(data: {
    admiral?: Admiral;
    materials?: Materials;
    decks?: Deck[];
    combinedFleetType?: number;
    ships?: Ship[];
  }): void {
    if (data.admiral) {
      const oldExp = this.state.admiral?.experience ?? 0;
      this.state.admiral = {
        memberId: data.admiral.memberId,
        nickname: data.admiral.nickname,
        level: data.admiral.level,
        experience: data.admiral.experience,
        maxShips: data.admiral.maxShips,
        maxSlotItems: data.admiral.maxSlotItems,
        rank: data.admiral.rank,
        capturedAt: Date.now(),
      };
      if (oldExp > 0 && data.admiral.experience !== oldExp) {
        this.recordExpChange(oldExp, data.admiral.experience);
      }
      this.ensureDailySenka(data.admiral.experience);
    }

    if (data.materials) {
      this.state.materials = {
        fuel: data.materials.fuel,
        ammo: data.materials.ammo,
        steel: data.materials.steel,
        bauxite: data.materials.bauxite,
        instantBuild: data.materials.instantBuild,
        instantRepair: data.materials.instantRepair,
        devMaterial: data.materials.devMaterial,
        screw: data.materials.screw,
        capturedAt: Date.now(),
      };
    }

    if (data.decks) {
      const capturedAt = Date.now();
      this.state.decks = data.decks.map(deck => deckToSnapshot(deck, capturedAt));
    }

    if (data.combinedFleetType !== undefined) {
      this.state.combinedFleetType = data.combinedFleetType;
    }

    if (data.ships) {
      // 清空旧数据，重新填充
      this.state.ships.clear();
      for (const ship of data.ships) {
        this.updateShip(ship, false);
      }
    }

    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('all');
  }

  // ==================== 状态查询 ====================

  /**
   * 获取完整状态
   */
  getState(): Readonly<GameState> {
    return this.state;
  }

  /**
   * 获取提督信息
   */
  getAdmiral(): AdmiralSnapshot | null {
    return this.state.admiral;
  }

  /**
   * 获取资源
   */
  getMaterials(): MaterialsSnapshot | null {
    return this.state.materials;
  }

  /** 按道具名称查询数量（无数据时返回 0）。 */
  getUseItemCountByName(name: string): number {
    let foundCount = 0;
    this.state.useItemMasterNames.forEach((itemName: string, itemId: number): void => {
      if (foundCount === 0 && itemName === name) {
        foundCount = this.getUseItemCount(itemId);
      }
    });
    return foundCount;
  }

  /**
   * 获取本次出击累计资源（null 表示无累计）
   */
  getSortieResourceGains(): SortieResourceGains | null {
    return this.state.sortieResourceGains;
  }

  /**
   * 获取修理渠
   */
  getNDocks(): readonly NDockSnapShot[] {
    return this.state.Ndocks;
  }

  /**
   * 获取修理渠
   */
  getKDocks(): readonly KDockSnapShot[] {
    return this.state.Kdocks;
  }


  /**
   * 获取舰队
   */
  getDecks(): readonly DeckSnapshot[] {
    return this.state.decks;
  }

  /**
   * 获取港口联合舰队类型（0=通常, 1=机动, 2=水上, 3=输送）
   */
  getCombinedFleetType(): number {
    return this.state.combinedFleetType;
  }

  /**
   * 获取指定舰队
   */
  getDeck(deckId: number): DeckSnapshot | undefined {
    return this.state.decks.find(d => d.deckId === deckId);
  }

  /**
   * 获取任务信息
   */
  getQuests() {
    return this.state.quests;
  }

  /**
   * 获取舰船状态
   */
  getShip(uid: number): ShipState | undefined {
    return this.state.ships.get(uid);
  }

  /**
   * 获取舰队中的舰船状态
   */
  getDeckShips(deckId: number): ShipState[] {
    const deck = this.getDeck(deckId);
    if (!deck) return [];

    return deck.shipUids
      .filter(uid => uid > 0)
      .map(uid => this.state.ships.get(uid))
      .filter(s => s !== undefined);
  }

  /**
   * 获取舰队中的大破舰
   */
  getDeckTaihaShips(deckId: number): ShipState[] {
    return this.getDeckShips(deckId).filter(s => s.isTaiha);
  }

  /**
   * 检查舰队是否有大破舰
   */
  hasTaihaInDeck(deckId: number): boolean {
    return this.getDeckTaihaShips(deckId).length > 0;
  }

  // ==================== 战果计算 ====================

  /**
   * 获取战果信息
   */
  getSenkaInfo(): SenkaInfo | null {
    if (!this.state.admiral) {
      return null;
    }

    const currentExp = this.state.admiral.experience;
    const startExp = this.dailySenkaStart?.exp ?? currentExp;
    const startTime = this.dailySenkaStart?.time ?? Date.now();
    const todayExp = Math.max(0, currentExp - startExp);

    let estimatedMonthlySenka: number | null = null;
    const rs = this.getRankingSnapshot();
    if (rs) {
      const expSinceRanking = Math.max(0, currentExp - rs.exp);
      estimatedMonthlySenka = rs.senka + Math.floor(expSinceRanking / SENKA_EXP_PER_POINT);
    }

    return {
      todayExp,
      estimatedTodaySenka: Math.floor(todayExp / SENKA_EXP_PER_POINT),
      rankingSnapshot: rs,
      estimatedMonthlySenka,
      startTime,
      startExp,
    };
  }

  /**
   * 更新战绩排行快照（访问战绩表示页面时调用）
   */
  updateRanking(snapshot: RankingSnapshot): RankingSnapshot {
    const normalized = this.normalizeRankingSnapshot(snapshot);
    this.rankingSnapshot = normalized;
    this.notifyListeners('admiral');
    return normalized;
  }

  /**
   * 获取战绩排行快照
   */
  getRankingSnapshot(): RankingSnapshot | null {
    const snapshot = this.rankingSnapshot;
    if (!snapshot || !this.state.admiral || snapshot.memberId !== String(this.state.admiral.memberId) ||
      getCSTSenkaMonthId(snapshot.capturedAt) !== getCSTSenkaMonthId()) return null;
    return snapshot;
  }

  /**
   * 从 KV 恢复数据时调用：设置每日战果起点（仅当周期 ID 与当前一致时有效）
   */
  initDailySenka(exp: number, time: number, date: string): void {
    const currentPeriod = getCSTSenkaPeriodId();
    if (date === currentPeriod) {
      this.dailySenkaStart = { exp, time, date: currentPeriod };
      this.notifyListeners('admiral');
    }
  }

  /**
   * 从 KV 恢复数据时调用：设置战绩快照
   */
  initRanking(snapshot: RankingSnapshot): void {
    this.rankingSnapshot = snapshot;
    this.notifyListeners('admiral');
  }

  /**
   * 获取最近的经验变化
   */
  getRecentExpChanges(count = 10): ExpChange[] {
    return this.expHistory.slice(-count);
  }

  /**
   * 强制重置当前周期战果追踪（手动调用）
   */
  resetDailySenka(): void {
    if (this.state.admiral) {
      const period = getCSTSenkaPeriodId();
      this.dailySenkaStart = {
        exp: this.state.admiral.experience,
        time: Date.now(),
        date: period,
      };
      this.persistDailySenka();
    }
  }

  /**
   * 确保战果起点已初始化；周期切换（01:00 CST）时自动重置。
   */
  private ensureDailySenka(currentExp: number): void {
    if (currentExp <= 0) return;
    const period = getCSTSenkaPeriodId();
    if (!this.dailySenkaStart) {
      this.dailySenkaStart = { exp: currentExp, time: Date.now(), date: period };
      this.persistDailySenka();
    } else if (this.dailySenkaStart.date !== period) {
      // CST 01:00 周期切换：重置起点
      this.dailySenkaStart = { exp: currentExp, time: Date.now(), date: period };
      this.persistDailySenka();
    }
  }

  /**
   * 访问战绩页时服务端战果可能仍停留在上次统计点。
   * 若本地已有本月记录，先按提督经验增量推进记录，再与新快照取较新的战果。
   */
  private normalizeRankingSnapshot(snapshot: RankingSnapshot): RankingSnapshot {
    const prev = this.rankingSnapshot;
    if (!prev || prev.memberId !== snapshot.memberId) {
      return snapshot;
    }
    if (getCSTSenkaMonthId(prev.capturedAt) !== getCSTSenkaMonthId(snapshot.capturedAt)) {
      return snapshot;
    }

    const deltaExp = Math.max(0, snapshot.exp - prev.exp);
    const gainedSenka = Math.floor(deltaExp / SENKA_EXP_PER_POINT);
    const carried: RankingSnapshot = {
      rank: snapshot.rank,
      senka: prev.senka + gainedSenka,
      exp: prev.exp + gainedSenka * SENKA_EXP_PER_POINT,
      memberId: snapshot.memberId,
      capturedAt: snapshot.capturedAt,
    };

    return carried.senka >= snapshot.senka ? carried : snapshot;
  }

  private persistDailySenka(): void {
    if (!this.dailySenkaStart) return;
    const payload = JSON.stringify(this.dailySenkaStart);
    void kvSet('senka.daily.v1', payload);
  }

  // ==================== 地图血量 ====================

  /**
   * 更新地图血量快照（来自 api_get_member/mapinfo）
   */
  updateMapGauges(gauges: MapGaugeSnapshot[]): void {
    this.state.mapGauges = gauges;
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('mapinfo');
  }

  /**
   * 获取地图血量快照列表
   */
  getMapGauges(): readonly MapGaugeSnapshot[] {
    return this.state.mapGauges;
  }

  // ==================== 基地航空队 ====================

  private mergeLbasSquadrons(existing: LbasSquadron[], incoming: LbasSquadron[]): LbasSquadron[] {
    if (incoming.length === 0) {
      return existing.slice();
    }
    if (existing.length === 0 || incoming.length >= existing.length) {
      return incoming.slice().sort((a, b) => a.squadronId - b.squadronId);
    }

    const merged = existing.slice();
    for (const sq of incoming) {
      const idx = merged.findIndex(item => item.squadronId === sq.squadronId);
      if (idx >= 0) {
        merged[idx] = sq;
      } else {
        merged.push(sq);
      }
    }
    return merged.sort((a, b) => a.squadronId - b.squadronId);
  }

  private mergeLbasBase(existing: LbasBase, incoming: LbasBase): LbasBase {
    const hasIncomingDistance = incoming.distanceBase >= 0 && incoming.distanceBonus >= 0;
    return {
      baseId: incoming.baseId > 0 ? incoming.baseId : existing.baseId,
      areaId: incoming.areaId > 0 ? incoming.areaId : existing.areaId,
      name: incoming.name || existing.name,
      distanceBase: hasIncomingDistance ? incoming.distanceBase : existing.distanceBase,
      distanceBonus: hasIncomingDistance ? incoming.distanceBonus : existing.distanceBonus,
      actionKind: incoming.actionKind >= 0 ? incoming.actionKind : existing.actionKind,
      squadrons: this.mergeLbasSquadrons(existing.squadrons, incoming.squadrons),
    };
  }

  /**
   * 更新基地航空队状态。
   * 若 bases 包含所有已知基地，全量替换；
   * 若只包含部分基地（如 api_req_air_corps/* 操作响应），则逐条合并。
   */
  updateLbas(bases: LbasBase[]): void {
    if (bases.length === 0) return;

    const areaId = bases.find(base => base.areaId > 0)?.areaId ?? 0;
    if (areaId > 0) {
      this.state.currentLbasAreaId = areaId;
    }

    if (this.state.lbases.length === 0) {
      this.state.lbases = [...bases].sort((a, b) => a.areaId - b.areaId || a.baseId - b.baseId);
    } else {
      const updated = [...this.state.lbases];
      for (const b of bases) {
        const idx = updated.findIndex(e => {
          if (e.areaId > 0 && b.areaId > 0) {
            return e.areaId === b.areaId && e.baseId === b.baseId;
          }
          return e.baseId === b.baseId;
        });
        if (idx >= 0) {
          updated[idx] = this.mergeLbasBase(updated[idx], b);
        } else {
          updated.push(b);
        }
      }
      this.state.lbases = updated.sort((a, b) => a.areaId - b.areaId || a.baseId - b.baseId);
    }

    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('lbas');
  }

  /** 获取当前基地航空队状态（只读） */
  getLbas(): readonly LbasBase[] {
    return this.state.lbases;
  }

  /** 按实例 UID 查询装备 masterId */
  getSlotItemMasterId(slotUid: number): number | undefined {
    return this.state.slotItemIndex.get(slotUid);
  }

  // ==================== 订阅机制 ====================

  /**
   * 订阅状态变更
   */
  subscribe(listener: StateChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * 通知所有监听器
   */
  private notifyListeners(changeType: StateChangeType): void {
    for (const listener of this.listeners) {
      try {
        listener(changeType, this.state);
      } catch (e) {
        console.error('[GameState] listener error:', e);
      }
    }
  }

  // ==================== 内部方法 ====================

  /**
   * 记录经验变化
   */
  private recordExpChange(before: number, after: number): void {
    const change: ExpChange = {
      before,
      after,
      delta: after - before,
      timestamp: Date.now(),
    };

    this.expHistory.push(change);

    // 限制历史记录数量
    if (this.expHistory.length > this.MAX_EXP_HISTORY) {
      this.expHistory.shift();
    }

    console.debug(`[GameState] exp change: ${before} → ${after} (+${change.delta})`);
  }

  /**
   * 清空状态（用于切换账号等场景）
   */
  clear(): void {
    this.state = {
      admiral: null,
      materials: null,
      useItemCounts: null,
      purchasedItems: null,
      sortieResourceGains: null,
      decks: [],
      combinedFleetType: 0,
      Ndocks:[],
      Kdocks:[],
      quests: [],
      ships: new Map(),
      currentBattle: {
        status: null,
        result: null,
        lastUpdatedAt: 0,
      },
      mapGauges: [],
      lbases: [],
      currentLbasAreaId: 0,
      lastUpdatedAt: 0,
      shipMasterNames: new Map(),
      shipMasterMaxSupply: new Map(),
      shipMasterSoku: new Map(),
      shipMasterStype: new Map(),
      shipMasterCtype: new Map(),
      shipMasterKyoukaCaps: new Map(),
      slotItemEquipTypes: new Map(),
      slotItemIconTypes: new Map(),
      slotItemLos: new Map(),
      slotItemAa: new Map(),
      slotItemArmor: new Map(),
      slotItemAsw: new Map(),
      slotItemHit: new Map(),
      slotItemEvasion: new Map(),
      slotItemDistance: new Map(),
      slotItemFire: new Map(),
      slotItemTorp: new Map(),
      slotItemBomb: new Map(),
      slotItemSpeed: new Map(),
      slotItemRange: new Map(),
      slotItemRare: new Map(),
      slotItemCost: new Map(),
      slotItemNames: new Map(),
      useItemMasterNames: new Map(),
      slotItemIndex: new Map(),
      slotItemInventoryReady: false,
      slotItemLocks: new Map(),
      slotItemLevels: new Map(),
      slotItemAlvs: new Map(),
      shipGraphFilenames:new Map(),
      gameServerUrl:null,
    };
    this.expHistory = [];
    this.specialAttackTriggeredShipCounts.clear();
    this.dailySenkaStart = null;
    this.rankingSnapshot = null;
    this.notifyListeners('all');
  }

  // ==================== 派生数据缓存更新 ====================

  /**
   * 更新舰船图鉴名称及最大补给量缓存（来自 api_start2 舰船图鉴）
   */
  updateShipMasterMeta(items: ReadonlyArray<{ id: number; name: string; fuelMax: number; ammoMax: number; soku?: number; stype?: number; ctype?: number; kyoukaCaps?: ShipModernizationCaps }>): void {
    for (const item of items) {
      this.state.shipMasterNames.set(item.id, item.name);
      this.state.shipMasterMaxSupply.set(item.id, { fuelMax: item.fuelMax, ammoMax: item.ammoMax });
      if (item.soku !== undefined) {
        this.state.shipMasterSoku.set(item.id, item.soku);
      }
      if (item.stype !== undefined) {
        this.state.shipMasterStype.set(item.id, item.stype);
      }
      if (item.ctype !== undefined) {
        this.state.shipMasterCtype.set(item.id, item.ctype);
      }
      if (item.kyoukaCaps !== undefined) {
        this.state.shipMasterKyoukaCaps.set(item.id, item.kyoukaCaps);
      }
    }
  }

  /** 按图鉴 ID 查询舰种（无数据时返回 0） */
  getShipMasterStype(masterId: number): number {
    return this.state.shipMasterStype.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询近代化改修上限；未收到 api_start2 时为 undefined */
  getShipModernizationCaps(masterId: number): ShipModernizationCaps | undefined {
    return this.state.shipMasterKyoukaCaps.get(masterId);
  }

  /**
   * 按图鉴 ID 查询舰船名称
   */
  getShipMasterName(masterId: number): string | undefined {
    return this.state.shipMasterNames.get(masterId);
  }

  /**
   * 是否为陆基/基地型（api_soku === 0），用于敌方陆上型展示术语区分。
   * 未知 master 返回 false（按舰船处理）。
   */
  isShipMasterLandBased(masterId: number): boolean {
    return this.state.shipMasterSoku.get(masterId) === 0;
  }

  /**
   * 更新装备图鉴类型缓存（来自 api_start2 装备图鉴，masterId → typeEquipType）
   */
  updateSlotItemEquipTypes(items: ReadonlyArray<{
    id: number;
    equipType: number;
    iconType: number;
    los?: number;
    aa?: number;
    armor?: number;
    asw?: number;
    fire?: number;
    torp?: number;
    bomb?: number;
    speed?: number;
    range?: number;
    rare?: number;
    cost?: number;
    hit?: number;
    evasion?: number;
    distance?: number;
    name?: string;
  }>): void {
    for (const item of items) {
      this.state.slotItemEquipTypes.set(item.id, item.equipType);
      this.state.slotItemIconTypes.set(item.id, item.iconType);
      if (item.los !== undefined) {
        this.state.slotItemLos.set(item.id, item.los);
      }
      if (item.aa !== undefined) {
        this.state.slotItemAa.set(item.id, item.aa);
      }
      if (item.armor !== undefined) {
        this.state.slotItemArmor.set(item.id, item.armor);
      }
      if (item.asw !== undefined) {
        this.state.slotItemAsw.set(item.id, item.asw);
      }
      if (item.fire !== undefined) {
        this.state.slotItemFire.set(item.id, item.fire);
      }
      if (item.torp !== undefined) {
        this.state.slotItemTorp.set(item.id, item.torp);
      }
      if (item.bomb !== undefined) {
        this.state.slotItemBomb.set(item.id, item.bomb);
      }
      if (item.speed !== undefined) {
        this.state.slotItemSpeed.set(item.id, item.speed);
      }
      if (item.range !== undefined) {
        this.state.slotItemRange.set(item.id, item.range);
      }
      if (item.rare !== undefined) {
        this.state.slotItemRare.set(item.id, item.rare);
      }
      if (item.cost !== undefined) {
        this.state.slotItemCost.set(item.id, item.cost);
      }
      if (item.hit !== undefined) {
        this.state.slotItemHit.set(item.id, item.hit);
      }
      if (item.evasion !== undefined) {
        this.state.slotItemEvasion.set(item.id, item.evasion);
      }
      if (item.distance !== undefined) {
        this.state.slotItemDistance.set(item.id, item.distance);
      }
      if (item.name !== undefined) {
        this.state.slotItemNames.set(item.id, item.name);
      }
    }
  }

  /** 按图鉴 ID 查询装备 LoS（无数据时返回 0） */
  getSlotItemMasterLos(masterId: number): number {
    return this.state.slotItemLos.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备对空（无数据时返回 0） */
  getSlotItemMasterAa(masterId: number): number {
    return this.state.slotItemAa.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备装甲（无数据时返回 0） */
  getSlotItemMasterArmor(masterId: number): number {
    return this.state.slotItemArmor.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备对潜（无数据时返回 0） */
  getSlotItemMasterAsw(masterId: number): number {
    return this.state.slotItemAsw.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备火力（无数据时返回 0） */
  getSlotItemMasterFire(masterId: number): number {
    return this.state.slotItemFire.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备雷装（无数据时返回 0） */
  getSlotItemMasterTorp(masterId: number): number {
    return this.state.slotItemTorp.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备爆装（无数据时返回 0） */
  getSlotItemMasterBomb(masterId: number): number {
    return this.state.slotItemBomb.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备命中（无数据时返回 0） */
  getSlotItemMasterHit(masterId: number): number {
    return this.state.slotItemHit.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备回避（无数据时返回 0） */
  getSlotItemMasterEvasion(masterId: number): number {
    return this.state.slotItemEvasion.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备速力（无数据时返回 0） */
  getSlotItemMasterSpeed(masterId: number): number {
    return this.state.slotItemSpeed.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备射程（无数据时返回 0） */
  getSlotItemMasterRange(masterId: number): number {
    return this.state.slotItemRange.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备稀有度（无数据时返回 0） */
  getSlotItemMasterRare(masterId: number): number {
    return this.state.slotItemRare.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询航空机消耗（无数据时返回 0） */
  getSlotItemMasterCost(masterId: number): number {
    return this.state.slotItemCost.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询航空机航程（无数据时返回 0） */
  getSlotItemMasterDistance(masterId: number): number {
    return this.state.slotItemDistance.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备类型（无数据时返回 0） */
  getSlotItemMasterEquipType(masterId: number): number {
    return this.state.slotItemEquipTypes.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备图标类型 api_type[3]（无数据时返回 0） */
  getSlotItemMasterIconType(masterId: number): number {
    return this.state.slotItemIconTypes.get(masterId) ?? 0;
  }

  /** 按图鉴 ID 查询装备名称（无数据时返回空串） */
  getSlotItemMasterName(masterId: number): string {
    return this.state.slotItemNames.get(masterId) ?? '';
  }

  /**
   * 更新道具图鉴名称缓存（来自 api_start2 useitem 数据）。
   */
  updateUseItemMasterNames(items: ReadonlyArray<{ id: number; name: string }>): void {
    for (const item of items) {
      if (item.id > 0) {
        this.state.useItemMasterNames.set(item.id, item.name);
      }
    }
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('all');
  }

  /** 按 id 查询道具图鉴名称（无数据时返回空串） */
  getUseItemMasterName(id: number): string {
    return this.state.useItemMasterNames.get(id) ?? '';
  }

  /** 只有完整库存才移除已消失的装备，其他响应中的局部装备列表仅合并。 */
  updateSlotItemIndex(
    items: ReadonlyArray<{ uid: number; masterId: number; level?: number; alv?: number; locked?: boolean }>,
    mode: 'merge' | 'replace' = 'merge'
  ): void {
    let changed = false;
    if (mode === 'replace') {
      changed = !this.state.slotItemInventoryReady;
      this.state.slotItemInventoryReady = true;
      const owned = new Set(items.map(item => item.uid));
      this.state.slotItemIndex.forEach((_masterId, uid) => {
        if (owned.has(uid)) return;
        this.state.slotItemIndex.delete(uid);
        this.state.slotItemLocks.delete(uid);
        this.state.slotItemLevels.delete(uid);
        this.state.slotItemAlvs.delete(uid);
        changed = true;
      });
    }
    for (const item of items) {
      if (this.state.slotItemIndex.get(item.uid) !== item.masterId) {
        this.state.slotItemIndex.set(item.uid, item.masterId);
        this.state.slotItemLocks.delete(item.uid);
        changed = true;
      }
      if (mode === 'replace' && item.locked === undefined && this.state.slotItemLocks.delete(item.uid)) {
        changed = true;
      } else if (item.locked !== undefined && this.state.slotItemLocks.get(item.uid) !== item.locked) {
        this.state.slotItemLocks.set(item.uid, item.locked);
        changed = true;
      }
      if (item.level !== undefined) {
        if (this.state.slotItemLevels.get(item.uid) !== item.level) {
          this.state.slotItemLevels.set(item.uid, item.level);
          changed = true;
        }
      }
      if (item.alv !== undefined) {
        if (this.state.slotItemAlvs.get(item.uid) !== item.alv) {
          this.state.slotItemAlvs.set(item.uid, item.alv);
          changed = true;
        }
      }
    }
    if (changed) {
      this.state.lastUpdatedAt = Date.now();
      this.notifyListeners('ships');
    }
  }

  removeSlotItems(uids: number[]): void {
    let changed = false;
    for (const uid of uids) {
      if (!this.state.slotItemIndex.delete(uid)) continue;
      this.state.slotItemLocks.delete(uid);
      this.state.slotItemLevels.delete(uid);
      this.state.slotItemAlvs.delete(uid);
      changed = true;
    }
    if (changed) {
      this.state.lastUpdatedAt = Date.now();
      this.notifyListeners('ships');
    }
  }

  /** 按 slot uid 查询改修度（无数据时返回 0） */
  getSlotItemLevel(uid: number): number {
    return this.state.slotItemLevels.get(uid) ?? 0;
  }

  /** 按 slot uid 查询熟练度（无数据时返回 0） */
  getSlotItemAlv(uid: number): number {
    return this.state.slotItemAlvs.get(uid) ?? 0;
  }

  /**
   * 更新舰娘图像文件名缓存（来自 api_start2 shipgraph 数据）
   */
  updateShipGraphFilenames(items: ReadonlyArray<{ id: number; filename: string }>): void {
    for (const item of items) {
      this.state.shipGraphFilenames.set(item.id, item.filename);
    }
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('all');
  }

  /** 按图鉴 ID 获取舰娘图像文件名 */
  getShipGraphFilename(masterId: number): string | null {
    return this.state.shipGraphFilenames.get(masterId) ?? null;
  }

  /** 设置游戏服务器基础 URL */
  setGameServerUrl(url: string): void {
    if (url && this.state.gameServerUrl !== url) {
      this.state.gameServerUrl = url;
      this.state.lastUpdatedAt = Date.now();
      this.notifyListeners('all');
    }
  }

  /** 获取游戏服务器基础 URL */
  getGameServerUrl(): string | null {
    return this.state.gameServerUrl;
  }

  /** 实战优先消耗增设槽，再从上到下消耗普通槽。 */
  getShipDamageControls(uid: number): DamageControlItem[] {
    const ship = this.state.ships.get(uid);
    if (!ship) return [];
    const used = getSortieContext()?.usedDamageControlUids;
    const items: DamageControlItem[] = [];
    for (const slotUid of [ship.exSlot, ...ship.slots]) {
      if (slotUid <= 0 || used?.has(slotUid)) continue;
      const masterId = this.state.slotItemIndex.get(slotUid);
      if ((masterId === GODDESS_MASTER_ID || masterId === DAMAGE_CONTROL_MASTER_ID)
        && !items.some(item => item.uid === slotUid)) {
        items.push({ uid: slotUid, masterId });
      }
    }
    return items;
  }

  getShipSpecialEquip(uid: number): ShipSpecialEquip {
    const items = this.getShipDamageControls(uid);
    return {
      hasDamageControl: items.some(item => item.masterId === DAMAGE_CONTROL_MASTER_ID),
      hasGoddess: items.some(item => item.masterId === GODDESS_MASTER_ID),
    };
  }

  private rebuildFleetBattleStatusForEscapedShips(fleet: FleetBattleStatus): FleetBattleStatus {
    const ships: ShipBattleStatus[] = fleet.ships.map((ship: ShipBattleStatus): ShipBattleStatus => {
      if (!this.escapedShipUids.has(ship.uid) || !ship.hasSinkRisk) {
        return ship;
      }
      return { ...ship, hasSinkRisk: false };
    });
    return {
      ...fleet,
      ships,
      taihaCount: ships.filter((ship: ShipBattleStatus): boolean => ship.isTaiha && !this.escapedShipUids.has(ship.uid)).length,
      sunkCount: ships.filter((ship: ShipBattleStatus): boolean => ship.isSunk && !this.escapedShipUids.has(ship.uid)).length,
    };
  }

  private hasNonEscapedSunkRisk(fleet: FleetBattleStatus | undefined, skipFlagship: boolean): boolean {
    if (!fleet) return false;
    return fleet.ships.some((ship: ShipBattleStatus, index: number): boolean => {
      if (skipFlagship && index === 0) return false;
      return ship.isSunk && !this.escapedShipUids.has(ship.uid);
    });
  }

  private rebuildBattleStatusForEscapedShips(status: BattleStatusSnapshot): BattleStatusSnapshot {
    const friendMain = this.rebuildFleetBattleStatusForEscapedShips(status.friendMain);
    const friendEscort = status.friendEscort
      ? this.rebuildFleetBattleStatusForEscapedShips(status.friendEscort)
      : undefined;
    const taihaShips = status.taihaShips.filter(ship => !this.escapedShipUids.has(ship.uid));
    return {
      ...status,
      friendMain,
      friendEscort,
      hasTaihaRisk: taihaShips.length > 0,
      taihaShips,
      hasSunkRisk: this.hasNonEscapedSunkRisk(friendMain, true) || this.hasNonEscapedSunkRisk(friendEscort, false),
    };
  }

  private rebuildBattleResultForEscapedShips(result: BattleResultSnapshot): BattleResultSnapshot {
    return {
      ...result,
      friendMain: this.rebuildFleetBattleStatusForEscapedShips(result.friendMain),
      friendEscort: result.friendEscort
        ? this.rebuildFleetBattleStatusForEscapedShips(result.friendEscort)
        : undefined,
    };
  }

  // ==================== 战斗状态管理 ====================

  /**
   * 更新战斗状态快照 (战斗进行中)
   */
  updateBattleStatus(status: BattleStatusSnapshot): void {
    this.state.currentBattle = {
      ...this.state.currentBattle,
      status,
      result: null, // 清空之前的结果
      lastUpdatedAt: Date.now(),
    };
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('battle');
  }

  /**
   * 更新战斗结果快照 (战斗结束后)
   */
  updateBattleResult(result: BattleResultSnapshot): void {
    this.state.currentBattle = {
      ...this.state.currentBattle,
      result,
      lastUpdatedAt: Date.now(),
    };
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('battle');
  }

  /**
   * 清空当前战斗状态
   */
  clearBattleState(): void {
    this.state.currentBattle = {
      status: null,
      result: null,
      lastUpdatedAt: Date.now(),
    };
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('battle');
  }

  // ==================== 退避状态 ====================

  /** 标记舰娘已退避（使用 goback_port 机制）。多次调用会累加。 */
  markShipsEscaped(uids: ReadonlyArray<number>): void {
    let added = false;
    for (const uid of uids) {
      if (uid > 0 && !this.escapedShipUids.has(uid)) {
        this.escapedShipUids.add(uid);
        added = true;
      }
    }
    if (added) {
      const now = Date.now();
      let battleChanged = false;
      let currentBattle = this.state.currentBattle;
      if (currentBattle.status) {
        currentBattle = {
          ...currentBattle,
          status: this.rebuildBattleStatusForEscapedShips(currentBattle.status),
          lastUpdatedAt: now,
        };
        battleChanged = true;
      }
      if (currentBattle.result) {
        currentBattle = {
          ...currentBattle,
          result: this.rebuildBattleResultForEscapedShips(currentBattle.result),
          lastUpdatedAt: now,
        };
        battleChanged = true;
      }
      if (battleChanged) {
        this.state.currentBattle = currentBattle;
      }
      this.state.lastUpdatedAt = now;
      this.notifyListeners('ships');
      if (battleChanged) {
        this.notifyListeners('battle');
      }
    }
  }

  /** 清空退避集合（出击结束/回港时调用）。 */
  clearEscapedShips(): void {
    if (this.escapedShipUids.size === 0) return;
    this.escapedShipUids.clear();
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('ships');
  }

  /** 判断指定舰娘是否已退避。 */
  isShipEscaped(uid: number): boolean {
    return this.escapedShipUids.has(uid);
  }

  /** 获取所有已退避的舰娘 UID（只读副本）。 */
  getEscapedShipUids(): ReadonlyArray<number> {
    return Array.from(this.escapedShipUids);
  }

  /** 标记本次出击中已经发动过旗舰特殊攻击的舰娘。 */
  markSpecialAttackTriggeredShips(uids: ReadonlyArray<number>): void {
    let added = false;
    for (const uid of uids) {
      if (uid > 0) {
        const current = this.specialAttackTriggeredShipCounts.get(uid) ?? 0;
        this.specialAttackTriggeredShipCounts.set(uid, current + 1);
        added = true;
      }
    }
    if (added) {
      this.state.lastUpdatedAt = Date.now();
      this.notifyListeners('battle');
    }
  }

  /** 清空当前出击的特殊攻击发动记录。 */
  clearSpecialAttackTriggeredShips(): void {
    if (this.specialAttackTriggeredShipCounts.size === 0) return;
    this.specialAttackTriggeredShipCounts.clear();
    this.state.lastUpdatedAt = Date.now();
    this.notifyListeners('battle');
  }

  /** 判断指定舰娘是否已在当前出击中发动过旗舰特殊攻击。 */
  isSpecialAttackTriggeredShip(uid: number): boolean {
    return (this.specialAttackTriggeredShipCounts.get(uid) ?? 0) > 0;
  }

  /** 获取当前出击中已发动过旗舰特殊攻击的舰娘 UID（只读副本）。 */
  getSpecialAttackTriggeredShipUids(): ReadonlyArray<number> {
    return Array.from(this.specialAttackTriggeredShipCounts.keys());
  }

  /** 获取当前出击中特殊攻击发动次数（只读副本）。 */
  getSpecialAttackTriggeredShipCounts(): Map<number, number> {
    return new Map(this.specialAttackTriggeredShipCounts);
  }

  /**
   * 获取当前战斗状态
   */
  getCurrentBattle(): CurrentBattleState {
    return this.state.currentBattle;
  }

  /**
   * 获取战斗状态快照
   */
  getBattleStatus(): BattleStatusSnapshot | null {
    return this.state.currentBattle.status;
  }

  /**
   * 获取战斗结果快照
   */
  getBattleResult(): BattleResultSnapshot | null {
    return this.state.currentBattle.result;
  }

  /**
   * 检查是否在战斗中（含战斗结算阶段）。
   * BATTLE_RESULT 不再立即切回 main panel；BattlePreview 持续显示到 sortie_next
   * 调用 clearBattleState() 为止，避免战斗结算瞬间出现错位的 HP 显示。
   */
  isInBattle(): boolean {
    return this.state.currentBattle.status !== null;
  }

  /**
   * 检查是否有战斗结果待显示
   */
  hasBattleResult(): boolean {
    return this.state.currentBattle.result !== null;
  }

  /**
   * 导出状态快照（用于调试/持久化）
   */
  exportSnapshot(): object {
    return {
      admiral: this.state.admiral,
      materials: this.state.materials,
      decks: this.state.decks,
      combinedFleetType: this.state.combinedFleetType,
      Ndocks: this.state.Ndocks,
      Kdocks: this.state.Kdocks,
      quests: this.state.quests,
      ships: Array.from(this.state.ships.values()),
      lbases: this.state.lbases,
      currentLbasAreaId: this.state.currentLbasAreaId,
      currentBattle: this.state.currentBattle,
      lastUpdatedAt: this.state.lastUpdatedAt,
      expHistory: this.expHistory,
      dailySenkaStart: this.dailySenkaStart,
      rankingSnapshot: this.rankingSnapshot,
    };
  }
}

// ==================== 单例导出 ====================

const gameStateManager = new GameStateManager();

export function getGameState(): GameStateManager {
  return gameStateManager;
}

// 便捷函数
export const updateShipMasterMeta = (items: ReadonlyArray<{ id: number; name: string; fuelMax: number; ammoMax: number; soku?: number; stype?: number; ctype?: number }>) =>
  gameStateManager.updateShipMasterMeta(items);
export const getShipMasterStype = (masterId: number): number => gameStateManager.getShipMasterStype(masterId);
export const getShipModernizationCaps = (masterId: number): ShipModernizationCaps | undefined =>
  gameStateManager.getShipModernizationCaps(masterId);
export const updateSlotItemEquipTypes = (items: ReadonlyArray<{
  id: number;
  equipType: number;
  iconType: number;
  los?: number;
  aa?: number;
  armor?: number;
  asw?: number;
  fire?: number;
  torp?: number;
  bomb?: number;
  speed?: number;
  range?: number;
  rare?: number;
  cost?: number;
  hit?: number;
  evasion?: number;
  distance?: number;
  name?: string;
}>) =>
  gameStateManager.updateSlotItemEquipTypes(items);
export const getSlotItemMasterAa = (masterId: number): number => gameStateManager.getSlotItemMasterAa(masterId);
export const getSlotItemMasterArmor = (masterId: number): number => gameStateManager.getSlotItemMasterArmor(masterId);
export const getSlotItemMasterAsw = (masterId: number): number => gameStateManager.getSlotItemMasterAsw(masterId);
export const getSlotItemMasterFire = (masterId: number): number => gameStateManager.getSlotItemMasterFire(masterId);
export const getSlotItemMasterTorp = (masterId: number): number => gameStateManager.getSlotItemMasterTorp(masterId);
export const getSlotItemMasterBomb = (masterId: number): number => gameStateManager.getSlotItemMasterBomb(masterId);
export const getSlotItemMasterHit = (masterId: number): number => gameStateManager.getSlotItemMasterHit(masterId);
export const getSlotItemMasterEvasion = (masterId: number): number => gameStateManager.getSlotItemMasterEvasion(masterId);
export const getSlotItemMasterSpeed = (masterId: number): number => gameStateManager.getSlotItemMasterSpeed(masterId);
export const getSlotItemMasterRange = (masterId: number): number => gameStateManager.getSlotItemMasterRange(masterId);
export const getSlotItemMasterRare = (masterId: number): number => gameStateManager.getSlotItemMasterRare(masterId);
export const getSlotItemMasterCost = (masterId: number): number => gameStateManager.getSlotItemMasterCost(masterId);
export const getSlotItemMasterDistance = (masterId: number): number => gameStateManager.getSlotItemMasterDistance(masterId);
export const getSlotItemMasterEquipType = (masterId: number): number => gameStateManager.getSlotItemMasterEquipType(masterId);
export const getSlotItemMasterIconType = (masterId: number): number => gameStateManager.getSlotItemMasterIconType(masterId);
export const getSlotItemMasterName = (masterId: number): string => gameStateManager.getSlotItemMasterName(masterId);
export const updateSlotItemIndex = (
  items: ReadonlyArray<{ uid: number; masterId: number; level?: number; alv?: number; locked?: boolean }>,
  mode: 'merge' | 'replace' = 'merge'
) => gameStateManager.updateSlotItemIndex(items, mode);
export const getSlotItemLevel = (uid: number): number => gameStateManager.getSlotItemLevel(uid);
export const getSlotItemAlv = (uid: number): number => gameStateManager.getSlotItemAlv(uid);
export const getSlotItemMasterLos = (masterId: number): number => gameStateManager.getSlotItemMasterLos(masterId);
export const updateShipGraphFilenames = (items: ReadonlyArray<{ id: number; filename: string }>) =>
  gameStateManager.updateShipGraphFilenames(items);
export const getShipGraphFilename = (masterId: number) => gameStateManager.getShipGraphFilename(masterId);
export const setGameServerUrl = (url: string) => gameStateManager.setGameServerUrl(url);
export const getGameServerUrl = () => gameStateManager.getGameServerUrl();
export const getShipSpecialEquip = (uid: number) => gameStateManager.getShipSpecialEquip(uid);
export const getShipDamageControls = (uid: number) => gameStateManager.getShipDamageControls(uid);
export const getShipMasterName = (masterId: number) => gameStateManager.getShipMasterName(masterId);
export const isShipMasterLandBased = (masterId: number) => gameStateManager.isShipMasterLandBased(masterId);

export const updateAdmiral = (admiral: Admiral) => gameStateManager.updateAdmiral(admiral);
export const updateMaterials = (materials: Materials) => gameStateManager.updateMaterials(materials);
export const updateUseItems = (items: ReadonlyArray<{ itemId: number; count: number }>) =>
  gameStateManager.updateUseItems(items);
export const getKnownUseItemCount = (itemId: number) => gameStateManager.getKnownUseItemCount(itemId);
export const getUseItemCount = (itemId: number): number => gameStateManager.getUseItemCount(itemId);
export const recordUseItemDrop = (itemId: number) => gameStateManager.recordUseItemDrop(itemId);
export const updateUseItemMasterNames = (items: ReadonlyArray<{ id: number; name: string }>) =>
  gameStateManager.updateUseItemMasterNames(items);
export const getUseItemMasterName = (id: number): string => gameStateManager.getUseItemMasterName(id);
export const getUseItemCountByName = (name: string): number => gameStateManager.getUseItemCountByName(name);
export const patchMaterials = (update: Parameters<GameStateManager['patchMaterials']>[0]) =>
  gameStateManager.patchMaterials(update);
export const addSortieResourceGains = (gains: ReadonlyArray<MapResourceGain>) =>
  gameStateManager.addSortieResourceGains(gains);
export const clearSortieResourceGains = () => gameStateManager.clearSortieResourceGains();
export const getSortieResourceGains = () => gameStateManager.getSortieResourceGains();
export const updateNdocks = (ndocks:Ndock[]) => gameStateManager.updateNDocks(ndocks);
export const updateKdocks = (kdocks:Kdock[]) => gameStateManager.updateKDocks(kdocks);
export const updateDecks = (decks: Deck[]) => gameStateManager.updateDecks(decks);
export const patchDeckExpedition = (deckId: number, missionId: number, returnTime: number | null) =>
  gameStateManager.patchDeckExpedition(deckId, missionId, returnTime);
export const patchDeckShip = (deckId: number, shipIdx: number, shipUid: number) =>
  gameStateManager.patchDeckShip(deckId, shipIdx, shipUid);
export const updateQuests = (quests: Quest[], replaceAll?: boolean) => gameStateManager.updateQuests(quests, replaceAll);
export const setQuestState = (questId: number, state: QuestState) => gameStateManager.setQuestState(questId, state);
export const removeQuest = (questId: number) => gameStateManager.removeQuest(questId);
export const updateShips = (ships: Ship[]) => gameStateManager.updateShips(ships);
export const patchShipsSupply = (updates: ReadonlyArray<{ uid: number; fuel: number; ammo: number; onslot: number[] }>) =>
  gameStateManager.patchShipsSupply(updates);
export const patchShipSlot = (shipUid: number, slotIdx: number, itemUid: number) =>
  gameStateManager.patchShipSlot(shipUid, slotIdx, itemUid);
export const patchShipExSlot = (shipUid: number, itemUid: number) =>
  gameStateManager.patchShipExSlot(shipUid, itemUid);
export const patchShipUnsetSlots = (shipUid: number) =>
  gameStateManager.patchShipUnsetSlots(shipUid);
export const patchShipSlotExchange = (shipUid: number, srcIdx: number, dstIdx: number) =>
  gameStateManager.patchShipSlotExchange(shipUid, srcIdx, dstIdx);
export const patchShipSlotDeprive = (
  unsetShipUid: number,
  setShipUid: number,
  unsetSlotKind: number,
  setSlotKind: number,
  unsetIdx: number,
  setIdx: number
) => gameStateManager.patchShipSlotDeprive(unsetShipUid, setShipUid, unsetSlotKind, setSlotKind, unsetIdx, setIdx);
export const patchShipsHp = (updates: ReadonlyArray<{ uid: number; hpNow: number; hpMax: number }>) =>
  gameStateManager.patchShipsHp(updates);
export const updateFromPort = (data: Parameters<GameStateManager['updateFromPort']>[0]) =>
gameStateManager.updateFromPort(data);

export const getAdmiral = () => gameStateManager.getAdmiral();
export const getMaterials = () => gameStateManager.getMaterials();
export const getNDocks = ()=> gameStateManager.getNDocks();
export const getKDocks = ()=> gameStateManager.getKDocks();
export const getDecks = () => gameStateManager.getDecks();
export const getCombinedFleetType = () => gameStateManager.getCombinedFleetType();
export const getDeck = (deckId: number) => gameStateManager.getDeck(deckId);
export const getQuests = () => gameStateManager.getQuests();
export const getShip = (uid: number) => gameStateManager.getShip(uid);
export const getDeckShips = (deckId: number) => gameStateManager.getDeckShips(deckId);
export const getDeckTaihaShips = (deckId: number) => gameStateManager.getDeckTaihaShips(deckId);
export const hasTaihaInDeck = (deckId: number) => gameStateManager.hasTaihaInDeck(deckId);
export const getSenkaInfo = () => gameStateManager.getSenkaInfo();
export const getRecentExpChanges = (count?: number) => gameStateManager.getRecentExpChanges(count);
export const resetDailySenka = () => gameStateManager.resetDailySenka();
export const updateRanking = (snapshot: RankingSnapshot) => gameStateManager.updateRanking(snapshot);
export const getRankingSnapshot = () => gameStateManager.getRankingSnapshot();
export const initDailySenka = (exp: number, time: number, date: string) => gameStateManager.initDailySenka(exp, time, date);
export const initRanking = (snapshot: RankingSnapshot) => gameStateManager.initRanking(snapshot);
export const clearGameState = () => gameStateManager.clear();
export const subscribeGameState = (listener: StateChangeListener) => gameStateManager.subscribe(listener);
export const exportGameStateSnapshot = () => gameStateManager.exportSnapshot();

export const updateMapGauges = (gauges: MapGaugeSnapshot[]) => gameStateManager.updateMapGauges(gauges);
export const getMapGauges = () => gameStateManager.getMapGauges();

export const updateLbas = (bases: LbasBase[]) => gameStateManager.updateLbas(bases);
export const getLbas = () => gameStateManager.getLbas();
export const getSlotItemMasterId = (slotUid: number) => gameStateManager.getSlotItemMasterId(slotUid);

// 战斗状态便捷函数
export const updateBattleStatus = (status: BattleStatusSnapshot) => gameStateManager.updateBattleStatus(status);
export const updateBattleResult = (result: BattleResultSnapshot) => gameStateManager.updateBattleResult(result);
export const clearBattleState = () => gameStateManager.clearBattleState();
export const getCurrentBattle = () => gameStateManager.getCurrentBattle();
export const getBattleStatus = () => gameStateManager.getBattleStatus();
export const getBattleResult = () => gameStateManager.getBattleResult();
export const isInBattle = () => gameStateManager.isInBattle();
export const hasBattleResult = () => gameStateManager.hasBattleResult();

// 退避状态便捷函数
export const markShipsEscaped = (uids: ReadonlyArray<number>) => gameStateManager.markShipsEscaped(uids);
export const clearEscapedShips = () => gameStateManager.clearEscapedShips();
export const isShipEscaped = (uid: number) => gameStateManager.isShipEscaped(uid);
export const getEscapedShipUids = () => gameStateManager.getEscapedShipUids();
export const markSpecialAttackTriggeredShips = (uids: ReadonlyArray<number>) =>
  gameStateManager.markSpecialAttackTriggeredShips(uids);
export const clearSpecialAttackTriggeredShips = () => gameStateManager.clearSpecialAttackTriggeredShips();
export const isSpecialAttackTriggeredShip = (uid: number) => gameStateManager.isSpecialAttackTriggeredShip(uid);
export const getSpecialAttackTriggeredShipUids = () => gameStateManager.getSpecialAttackTriggeredShipUids();
export const getSpecialAttackTriggeredShipCounts = () => gameStateManager.getSpecialAttackTriggeredShipCounts();
