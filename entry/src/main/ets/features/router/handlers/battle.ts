import { AnyBattleEvt, BattleDayPayload, BattleNightPayload, BattleResultPayload } from '../../../domain/events/battle';
import {
  BattleSegment,
  BattlePrediction,
  BattleHpFleet,
  mergeBattleSegments,
  BattleRecord,
  EnemyFleetInfo,
  generateBattleId,
  battleRecordToRow,
  createBattleContext,
  createSortieContext,
  FleetSnapshot,
  ShipSnapshot,
  SlotItemSnapshot,
  SortieCell,
  SortieContext,
} from '../../../domain/models';
import type { BattleResultEscapeCandidate } from '../../../domain/models';
import { getSortieContext, setSortieContext, clearSortieContext, enrichPredictionWithShipInfo, checkTaihaAdvanceRisk } from '../../../domain/service';
import { buildDayBattleStatus, buildNightBattleStatus, buildBattleResultSnapshot } from '../../state/battle_state';
import { updateBattleStatus, updateBattleResult, getShipSpecialEquip, getDeck, getDeckShips, getSlotItemMasterId, isShipEscaped,
  markSpecialAttackTriggeredShips, recordUseItemDrop } from '../../state/game_state';
import type { ShipState } from '../../state/type';
import { registerHandler } from '../persist/registry';
import { Handler, HandlerEvent, PersistDeps } from '../persist/type';
import { publishAlert } from '../../alerts/bus';
import { setLastBattleHasTaihaRisk, setLastBattleTaihaShips } from '../../alerts/lastBattleState';
import type { BattleResultAlert } from '../../alerts/type';
import { getBattlePredictionService, simSnapshotToDomainPrediction } from '../../simulator';
import type { ShipHPSnapshot } from '../../simulator';
import { isSpecialAttackApiCode } from '../../calc';

// ==================== 演习预览支持 ====================
//
// 演习不会触发 api_req_map/start，因此没有真实的 SortieContext。
// 为了让 BattlePreviewPanel 能在演习中显示预测/结果，演习首个 BATTLE_*
// 事件到达时按当前 deck 合成一个最小 SortieContext 写入全局，让后续
// 处理逻辑（包括 BATTLE_RESULT）走与正常出击一致的路径。
// 演习结算后再清掉合成上下文，避免影响后续真实出击。

function slotUidToSnapshot(slotUid: number): SlotItemSnapshot | null {
  if (slotUid <= 0) return null;
  return {
    uid: slotUid,
    masterId: getSlotItemMasterId(slotUid) ?? 0,
    name: '',
    level: 0,
  };
}

function buildPracticeFleetSnapshot(deckId: number, ts: number): FleetSnapshot | null {
  const deck = getDeck(deckId);
  if (!deck) return null;
  const ships = getDeckShips(deckId);
  if (ships.length === 0) return null;

  const shipSnaps: ShipSnapshot[] = ships.map((s: ShipState): ShipSnapshot => ({
    uid: s.uid,
    masterId: s.masterId,
    name: s.name,
    shipType: 0,
    level: s.level,
    hpNow: s.hpNow,
    hpMax: s.hpMax,
    fuel: s.fuel,
    ammo: s.ammo,
    fuelMax: s.fuelMax,
    ammoMax: s.ammoMax,
    cond: s.cond,
    slots: s.slots.slice(0, s.slotCount).map(slotUidToSnapshot),
    slotEx: slotUidToSnapshot(s.exSlot),
    onslot: [...s.onslot],
  }));

  return {
    deckId,
    name: deck.name,
    ships: shipSnaps,
    capturedAt: ts,
  };
}

/**
 * 从 prediction.friendMain/friendEscort 反推一个最小 FleetSnapshot —— 仅用于
 * 当 GameState 里实际 deck 为空（比如 master 包还没回来）时，让预览至少能
 * 按"敌我各 N 艘"的形态显示，而不是直接看不到。HP 占位用 prediction 数据。
 */
function buildPracticeFleetSnapshotFromPrediction(
  predictions: { uid: number; name: string; hpBefore: number; hpMax: number }[],
  deckId: number,
  ts: number,
): FleetSnapshot {
  const ships: ShipSnapshot[] = predictions
    .filter(p => p.hpMax > 0)
    .map((p, i): ShipSnapshot => ({
      uid: p.uid > 0 ? p.uid : -(i + 1),
      masterId: 0,
      name: p.name || `艦${i + 1}`,
      shipType: 0,
      level: 0,
      hpNow: p.hpBefore,
      hpMax: p.hpMax,
      fuel: 0,
      ammo: 0,
      fuelMax: 0,
      ammoMax: 0,
      cond: 49,
      slots: [],
      slotEx: null,
      onslot: [],
    }));
  return { deckId, name: `Fleet ${deckId}`, ships, capturedAt: ts };
}

/**
 * 演习专用：若当前没有 SortieContext，按 segment + 当前 deck 合成一个并写入全局。
 * 已存在 context 时直接返回（避免覆盖真实出击）。
 *
 * 兜底策略（按优先级）：
 *   1. segment.meta.deckId 指定的 deck（响应里通常有 api_deck_id）
 *   2. deck 1..4 中第一个非空的 deck
 *   3. 直接由 prediction 反推，确保至少能渲染出舰列表
 */
function ensurePracticeContext(segment: BattleSegment, prediction: BattlePrediction): SortieContext | null {
  const existing = getSortieContext();
  if (existing) return existing;

  const isCombined = !!segment.start.friend.escort;
  const ts = Date.now();

  const preferredDeckId = segment.meta.deckId ?? 1;

  const tryDecks: number[] = [preferredDeckId, 1, 2, 3, 4];
  let fleetSnapshot: FleetSnapshot | null = null;
  let resolvedDeckId = preferredDeckId;
  for (const id of tryDecks) {
    const snap = buildPracticeFleetSnapshot(id, ts);
    if (snap) {
      fleetSnapshot = snap;
      resolvedDeckId = id;
      break;
    }
  }
  // 真实 deck 信息缺失时，从 prediction 反推一个最小 fleet snapshot。
  if (!fleetSnapshot) {
    fleetSnapshot = buildPracticeFleetSnapshotFromPrediction(prediction.friendMain, preferredDeckId, ts);
  }

  const fleetSnapshotEscort = isCombined
    ? (buildPracticeFleetSnapshot(resolvedDeckId + 1, ts)
        ?? (prediction.friendEscort
          ? buildPracticeFleetSnapshotFromPrediction(prediction.friendEscort, resolvedDeckId + 1, ts)
          : undefined))
    : undefined;

  const ctx = createSortieContext(0, 0, resolvedDeckId, fleetSnapshot, isCombined ? 1 : 0, fleetSnapshotEscort);
  const cell: SortieCell = {
    mapAreaId: 0,
    mapInfoNo: 0,
    cellId: 0,
    eventId: 0,
    eventKind: 0,
    next: 0,
    isBoss: false,
    updatedAt: ts,
  };
  ctx.currentCell = cell;

  setSortieContext(ctx);
  return ctx;
}


/**
 * 在主线程上 feed simulator 并把它的快照转成领域层 prediction。
 *
 * Parser 走 TaskPool worker 时拿不到主线程 simulator 单例；所以 simulator
 * 的累计状态必须由 handler 自己维护：BATTLE_DAY 时 reset 重开一局，
 * BATTLE_NIGHT 时不 reset、继续累计。
 *
 * 返回 null 表示 simulator 暂时不可用（service 没初始化、init 失败等），
 * 调用方应回退到 payload 自带的占位 prediction。
 */
function predictFromSimulator(
  apiPath: string,
  apiData: Record<string, unknown> | undefined,
  resetFirst: boolean,
  segment: BattleSegment,
): BattlePrediction | null {
  if (!apiData) return null;
  let svc;
  try {
    svc = getBattlePredictionService();
  } catch (_) {
    return null;
  }

  const simPath = '/kcsapi/' + apiPath;
  try {
    if (resetFirst) svc.reset();
    svc.onBattlePacket(simPath, { ...apiData, _path: simPath });
  } catch (e) {
    console.warn('[battle] simulator feed failed:', String(e));
    return null;
  }

  const snap = svc.getCurrentSnapshot();
  if (!snap) return null;

  const context = getSortieContext();
  if (context) {
    for (const ship of snap.mainFleet) recordDamageControls(context, segment, ship, 'main');
    for (const ship of snap.escortFleet) recordDamageControls(context, segment, ship, 'escort');
  }
  return simSnapshotToDomainPrediction(
    snap,
    context?.fleetSnapshot?.ships?.map(s => ({ uid: s.uid, name: s.name })),
    context?.fleetSnapshotEscort?.ships?.map(s => ({ uid: s.uid, name: s.name })),
  );
}

/** 模拟器跨昼夜累计，日志按命中拆分。按舰位、累计承伤定位同一次恢复。 */
function recordDamageControls(
  context: SortieContext, segment: BattleSegment, ship: ShipHPSnapshot, fleet: 'main' | 'escort',
): void {
  if (ship.repairs.length === 0) return;
  const idx = fleet === 'main' ? ship.pos : ship.pos - 6;
  const end = segment.end.friend[fleet];
  if (end && idx >= 0 && idx < end.now.length) end.now[idx] = ship.nowHP;

  const used = context.usedDamageControlUids ?? new Set<number>();
  for (const repair of ship.repairs) used.add(repair.uid);
  context.usedDamageControlUids = used;

  let received = 0;
  let next = 0;
  for (const phase of segment.phases) {
    for (const event of phase.events) {
      for (const hit of event.hits) {
        const target = hit.target;
        if (target.side !== 'friend' || target.fleet !== fleet || target.idx !== idx) continue;
        received += Math.max(0, Math.floor(hit.damage));
        if (received === ship.repairs[next].damageReceived) {
          hit.hpAfterRepair = ship.repairs[next].hpAfter;
          next++;
          if (next === ship.repairs.length) return;
        }
      }
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNumberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map((v: unknown): number => typeof v === 'number' ? v : Number(v));
}

function resolveFriendAttackerUid(context: SortieContext, rawIndex: number, isNightBattle: boolean): number {
  if (!Number.isFinite(rawIndex)) return 0;
  const idx = Math.floor(rawIndex);
  const mainShips = context.fleetSnapshot.ships;
  const escortShips = context.fleetSnapshotEscort?.ships ?? [];

  // Combined night special attacks are emitted with escort-local indexes.
  if (isNightBattle && escortShips.length > 0 && idx >= 0 && idx < escortShips.length) {
    return escortShips[idx]?.uid ?? 0;
  }

  // Battle hougeki attacker indices in raw packets are 0-based.  The previous
  // 1-based mapping missed flagship index 0, so a fired special attack was not
  // recorded and the panel tag stayed visible.
  if (idx >= 0 && idx < mainShips.length) return mainShips[idx]?.uid ?? 0;
  const escortIdx = idx - mainShips.length;
  if (escortIdx >= 0 && escortIdx < escortShips.length) return escortShips[escortIdx]?.uid ?? 0;

  // Keep a fallback for normalized/legacy 1-based inputs.
  const idx1 = idx - 1;
  if (idx1 >= 0 && idx1 < mainShips.length) return mainShips[idx1]?.uid ?? 0;
  const escortIdx1 = idx1 - mainShips.length;
  if (escortIdx1 >= 0 && escortIdx1 < escortShips.length) return escortShips[escortIdx1]?.uid ?? 0;
  return 0;
}

function scanSpecialAttackHougeki(
  value: Record<string, unknown>,
  context: SortieContext,
  out: Set<number>,
  isNightBattle: boolean,
): void {
  const atList = asNumberArray(value.api_at_list);
  if (atList.length === 0) return;

  const atType = asNumberArray(value.api_at_type);
  const spList = asNumberArray(value.api_sp_list);
  const atEflag = asNumberArray(value.api_at_eflag);
  const count = Math.max(atList.length, atType.length, spList.length);

  for (let i = 0; i < count; i++) {
    if ((atEflag[i] ?? 0) === 1) continue;

    const spCode = spList[i] ?? 0;
    const atCode = atType[i] ?? 0;
    const code = spCode > 0 ? spCode : atCode;
    if (!Number.isFinite(code) || !isSpecialAttackApiCode(code)) continue;

    const uid = resolveFriendAttackerUid(context, atList[i] ?? 0, isNightBattle);
    if (uid > 0) out.add(uid);
  }
}

function collectTriggeredSpecialAttackUids(
  apiData: Record<string, unknown> | undefined,
  context: SortieContext,
  isNightBattle: boolean,
): number[] {
  const out: Set<number> = new Set();
  if (!apiData) return [];

  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!isRecord(value)) return;

    scanSpecialAttackHougeki(value, context, out, isNightBattle);
    for (const key of Object.keys(value)) {
      visit(value[key]);
    }
  };

  visit(apiData);
  return Array.from(out);
}

function resolveEscapePositionUid(context: SortieContext, position: number | undefined): number {
  if (position === undefined || !Number.isFinite(position)) return 0;
  const pos = Math.floor(position);
  if (pos <= 0) return 0;

  const mainShips = context.fleetSnapshot?.ships ?? [];
  if (pos <= mainShips.length) {
    return mainShips[pos - 1]?.uid ?? 0;
  }

  const escortShips = context.fleetSnapshotEscort?.ships ?? [];
  const escortIdx = pos - mainShips.length - 1;
  if (escortIdx >= 0 && escortIdx < escortShips.length) {
    return escortShips[escortIdx]?.uid ?? 0;
  }

  // Compatibility with the official flattened 1-12 numbering for combined fleets.
  if (pos > 6 && escortShips.length > 0) {
    return escortShips[pos - 7]?.uid ?? 0;
  }

  return 0;
}

function resolvePendingEscapeUids(
  context: SortieContext,
  escape: BattleResultEscapeCandidate | undefined,
): number[] {
  if (!escape) return [];

  const uids: number[] = [];
  const add = (position: number | undefined): void => {
    const uid = resolveEscapePositionUid(context, position);
    if (uid > 0 && uids.indexOf(uid) < 0) {
      uids.push(uid);
    }
  };

  // The official client uses only the first target and first towing candidate.
  add(escape.targetShipIndexes[0]);
  add(escape.towingShipIndexes[0]);
  return uids;
}

function enemyInfoWithResultHp(info: EnemyFleetInfo | undefined, hp: BattleHpFleet | undefined): EnemyFleetInfo | undefined {
  if (!info) return undefined;
  return {
    ...info,
    hpNow: hp?.now ? hp.now.slice() : info.hpNow.slice(),
    hpMax: hp?.max ? hp.max.slice() : info.hpMax.slice(),
  };
}

function fleetSnapshotWithBattleHp(
  snapshot: FleetSnapshot | undefined,
  hp: BattleHpFleet | undefined,
): FleetSnapshot | undefined {
  if (!snapshot) return undefined;
  if (!hp || (hp.now.length === 0 && hp.max.length === 0)) return snapshot;
  return {
    ...snapshot,
    ships: snapshot.ships.map((ship, i) => ({
      ...ship,
      hpNow: hp.now[i] ?? ship.hpNow,
      hpMax: hp.max[i] ?? ship.hpMax,
    })),
  };
}

class BattleHandler implements Handler {
  async handle(ev: HandlerEvent, deps: PersistDeps): Promise<void> {
    const e = ev as AnyBattleEvt;

    if(!deps.repos?.battle&&!deps.repos?.sortie){
      console.warn('[persist][BATTLE] repository not provided');
      return;
    }

    switch (e.type){
      case 'BATTLE_DAY':
        await this.handleDayBattle(e.payload,deps);
        break;
      case 'BATTLE_NIGHT':
        await this.handleNightBattle(e.payload,deps);
        break;
      case 'BATTLE_RESULT':
        await this.handleBattleResult(e.payload,deps);
        break;
    }
  }

  private async handleDayBattle(
    payload: BattleDayPayload,
    deps: PersistDeps
  ): Promise<void> {
    const { apiPath, segment, apiData, isPractice, isAirRaid } = payload;
    let { prediction } = payload;

    // 非空袭：在主线程 feed simulator（reset 后喂入），用它的快照作为预测来源。
    // 基地空袭的 prediction 由 parser 的 buildAirRaidPrediction 提供 —— simulator
    // 的 mainFleet 是出击舰娘，与空袭基地语义不符，所以走原 payload。
    if (!isAirRaid) {
      const simPred = predictFromSimulator(apiPath, apiData, /*resetFirst*/ true, segment);
      if (simPred) prediction = simPred;
    }

    // 演习首个事件：按当前 deck 合成一个最小 SortieContext 让预览生效。
    if (isPractice) {
      ensurePracticeContext(segment, prediction);
    }

    // 1. 获取出击上下文，更新内存状态
    const context = getSortieContext();
    if (context) {
      if (context.pendingBattle?.isAirRaid && !isAirRaid) {
        context.pendingBattle = null;
      }

      // simSnapshotToDomainPrediction 已经按 s.pos 贴了 uid/name，但对于在
      // 模拟器初始化前已经存在的演习上下文，或舰队 snapshot 与 simulator
      // 初始化时序错位时，下标可能仍需要修正。再 enrich 一次保证一致。
      if (!isAirRaid) {
        prediction = enrichPredictionWithShipInfo(
          prediction,
          context.fleetSnapshot.ships.map(s => ({ uid: s.uid, name: s.name })),
          context.fleetSnapshotEscort?.ships.map(s => ({ uid: s.uid, name: s.name }))
        );
      }

      // 首节点战斗或基地空袭时 pendingBattle 为 null，按当前节点补建。
      if (!context.pendingBattle && context.currentCell) {
        context.pendingBattle = createBattleContext(
          context.currentCell,
          isPractice,
          context.combinedType > 0,
        );
      }

      // 更新战斗上下文
      if (context.pendingBattle) {
        context.pendingBattle.daySegment = segment;
        context.pendingBattle.merged = segment;
        context.pendingBattle.prediction = prediction;
        context.pendingBattle.isPractice = isPractice;
        context.pendingBattle.isAirRaid = isAirRaid;

        // 填充敌方舰队信息（供 UI 显示敌舰 ID）
        if (segment.enemyMain) context.pendingBattle.enemyFleet = segment.enemyMain;
        if (segment.enemyEscort) context.pendingBattle.enemyFleetEscort = segment.enemyEscort;

        if (!isPractice) {
          markSpecialAttackTriggeredShips(collectTriggeredSpecialAttackUids(apiData, context, false));
        }

        // 更新战斗状态快照 (供前端显示)
        const battleStatus = buildDayBattleStatus(context, context.pendingBattle, prediction);
        updateBattleStatus(battleStatus);
      }
    }

  }

  /**
   * 处理夜战
   */
  private async handleNightBattle(
    payload: BattleNightPayload,
    deps: PersistDeps
  ): Promise<void> {
    const { apiPath, segment, apiData, isPractice } = payload;
    let { prediction } = payload;

    // 只有同一场战斗已经收到昼战段时，夜战才允许续接当前 simulator。
    // 开幕夜战（以及刷新后直接收到的夜战）必须新建 simulator，否则会把上一场
    // 夜战留下的 HP/伤害累计带进当前记录。新 simulator 会再以本包的 api_f_*hps
    // 对齐当前参战舰队 HP，避免刷新后的 GameState 快照滞后。
    const contextBeforeNight = getSortieContext();
    const daySegment = contextBeforeNight?.pendingBattle?.isAirRaid
      ? null : contextBeforeNight?.pendingBattle?.daySegment;
    const merged = daySegment ? mergeBattleSegments(daySegment, segment) : segment;
    const simPred = predictFromSimulator(apiPath, apiData, /*resetFirst*/ !daySegment, merged);
    if (simPred) prediction = simPred;

    // 演习直入夜战(api_req_practice/midnight_battle 罕见但可能)：合成上下文。
    if (isPractice) {
      ensurePracticeContext(segment, prediction);
    }

    // 1. 获取出击上下文
    const context = getSortieContext();
    if (context && context.pendingBattle?.isAirRaid) {
      context.pendingBattle = null;
    }

    // 2. 更新内存状态
    if (context) {
      // 再 enrich 一次：simulator 可能在演习/开幕夜战等场景下还没收到 sortie
      // 上下文的舰队信息（init 用的是 GameState），这里用当前 fleetSnapshot 兜底。
      prediction = enrichPredictionWithShipInfo(
        prediction,
        context.fleetSnapshot.ships.map(s => ({ uid: s.uid, name: s.name })),
        context.fleetSnapshotEscort?.ships.map(s => ({ uid: s.uid, name: s.name }))
      );

      // 开幕夜战(sp_midnight)：当前点没有前置昼战，pendingBattle 仍为 null。
      // 与昼战同样按当前节点补建一次。
      if (!context.pendingBattle && context.currentCell) {
        context.pendingBattle = createBattleContext(
          context.currentCell,
          isPractice,
          context.combinedType > 0,
        );
      }

      if (context.pendingBattle) {
        context.pendingBattle.nightSegment = segment;
        context.pendingBattle.merged = merged;
        context.pendingBattle.prediction = prediction;
        context.pendingBattle.isPractice = isPractice;

        // 开幕夜战(sp_midnight)无前置昼战，pendingBattle.enemyFleet 此时仍未填充。
        // 即便普通夜战，刷新一次也能保证敌舰列表与最新 segment 一致。
        if (segment.enemyMain) context.pendingBattle.enemyFleet = segment.enemyMain;
        if (segment.enemyEscort) context.pendingBattle.enemyFleetEscort = segment.enemyEscort;

        if (!isPractice) {
          markSpecialAttackTriggeredShips(collectTriggeredSpecialAttackUids(apiData, context, true));
        }

        // 更新战斗状态快照 (供前端显示)
        const battleStatus = buildNightBattleStatus(context, context.pendingBattle, prediction);
        updateBattleStatus(battleStatus);
      }
    }
  }

  /**
   * 处理战斗结果
   */
  private async handleBattleResult(
    payload: BattleResultPayload,
    deps: PersistDeps
  ): Promise<void> {
    const { isPractice, result: normalizedResult } = payload;
    if (!isPractice && normalizedResult.drop?.itemId) {
      recordUseItemDrop(normalizedResult.drop.itemId);
    }

    // 1. 获取出击上下文
    const context = getSortieContext();
    if (context && !isPractice) {
      const pendingEscapeUids = resolvePendingEscapeUids(context, normalizedResult.escape);
      context.pendingEscapeUids = pendingEscapeUids.length > 0 ? pendingEscapeUids : undefined;
      if (pendingEscapeUids.length > 0) {
        console.info('[battle] pending escape candidates:', pendingEscapeUids.join(','));
      }
    }

    // 2. 构建战斗记录
    const now = Date.now();
    const battleId = generateBattleId();
    const mergedSegment = context?.pendingBattle?.merged;
    const enemyMainAtResult = enemyInfoWithResultHp(
      context?.pendingBattle?.enemyFleet,
      mergedSegment?.end.enemy.main,
    ) ?? { shipIds: [], levels: [], hpNow: [], hpMax: [] };
    const enemyEscortAtResult = enemyInfoWithResultHp(
      context?.pendingBattle?.enemyFleetEscort,
      mergedSegment?.end.enemy.escort,
    );
    const friendFleetAtBattleStart = fleetSnapshotWithBattleHp(
      context?.fleetSnapshot,
      mergedSegment?.start.friend.main,
    ) ?? { deckId: 0, name: '', ships: [], capturedAt: 0 };
    const friendEscortAtBattleStart = fleetSnapshotWithBattleHp(
      context?.fleetSnapshotEscort,
      mergedSegment?.start.friend.escort,
    );

    const record: BattleRecord = {
      id: battleId,
      sortieId: context?.sortieId ?? '',

      // 点位信息
      mapAreaId: context?.mapAreaId ?? 0,
      mapInfoNo: context?.mapInfoNo ?? 0,
      cellId: context?.currentCell?.cellId ?? 0,
      cellEventId: context?.currentCell?.eventId ?? 0,
      isBoss: context?.currentCell?.isBoss ?? false,

      // 类型
      battleType: this.determineBattleType(context),
      isPractice,

      // 阵型
      friendFormation: mergedSegment?.meta.formation?.friend,
      enemyFormation: mergedSegment?.meta.formation?.enemy,
      engagement: mergedSegment?.meta.formation?.engagement,
      airState: mergedSegment?.meta.airState,

      // 舰队快照
      friendFleet: friendFleetAtBattleStart,
      friendFleetEscort: friendEscortAtBattleStart,

      // 敌方信息
      enemyFleet: enemyMainAtResult,
      enemyFleetEscort: enemyEscortAtResult,

      // 基地航空队
      airBases: context?.airBases,

      // HP
      hpStart: mergedSegment?.start ?? { friend: { main: { now: [], max: [] } }, enemy: { main: { now: [], max: [] } } },
      hpEnd: mergedSegment?.end ?? { friend: { main: { now: [], max: [] } }, enemy: { main: { now: [], max: [] } } },

      // 完整战斗过程段（供「出击日志」详情页逐次回放）
      segment: mergedSegment,

      // 结果
      rank: normalizedResult.rank,
      mvp: normalizedResult.mvp.main,
      mvpCombined: normalizedResult.mvp.combined,

      // 掉落
      dropShipId: normalizedResult.drop?.shipId,
      dropShipName: normalizedResult.drop?.shipName,
      dropItemId: normalizedResult.drop?.itemId,

      // 经验
      baseExp: normalizedResult.exp.base,

      // 时间
      startedAt: context?.pendingBattle?.startedAt ?? now,
      endedAt: now,
    };

    // 3. 战斗结算阶段不再回写 GameState.ships。
    //    BattlePreview 显示的结果数据来自 prediction（在战斗段时就已计算好），
    //    main panel 的 GameState 留到下一次 api_req_map/next 或 /api_port/port
    //    再统一刷新，避免本地预测的索引偏差污染主面板 HP。

    // 3b. 更新战斗结果状态快照 (供 BattlePreview 渲染 result header / drop 等)
    if (context && context.pendingBattle && context.pendingBattle.prediction) {
      const resultSnapshot = buildBattleResultSnapshot({
        battleId,
        sortieContext: context,
        battleContext: context.pendingBattle,
        prediction: context.pendingBattle.prediction,
        rank: normalizedResult.rank,
        mvp: normalizedResult.mvp.main,
        mvpCombined: normalizedResult.mvp.combined,
        dropShipId: normalizedResult.drop?.shipId,
        dropShipName: normalizedResult.drop?.shipName,
        dropItemId: normalizedResult.drop?.itemId,
        dropItemName: normalizedResult.drop?.itemName,
        baseExp: normalizedResult.exp.base,
      });
      updateBattleResult(resultSnapshot);
    }

    // 4. 持久化（非演习才存储）
    if (!isPractice && deps.repos?.battle) {
      try {
        const row = battleRecordToRow(record);
        await deps.repos.battle.insert(row);
        console.info('[battle] record saved:', record.id, 'rank:', record.rank);
      } catch (e) {
        console.error('[battle] save failed:', String(e));
      }
    }
    // 5a. 战斗结算提醒
    try {
      let hasTaihaRisk = false;
      const taihaShipsList: { uid: number; name: string; hpAfter: number; hpMax: number }[] = [];
      if (isPractice) {
        // 演习没有进击风险，但仍发送战斗结束提醒；同时清掉上一节点遗留的大破标记。
        setLastBattleHasTaihaRisk(false);
        setLastBattleTaihaShips([]);
      } else {
        // 计算大破无损管击沉风险（旗舰 i=0 不会击沉，从 i=1 开始）
        const prediction = context?.pendingBattle?.prediction;
        const mainPred = prediction?.friendMain ?? [];
        for (let i = 1; i < mainPred.length; i++) {
          const ship = mainPred[i];
          if (!ship || ship.hpMax <= 0 || ship.isSunk || isShipEscaped(ship.uid)) continue;
          if (ship.hpAfter > 0 && ship.hpAfter / ship.hpMax <= 0.25) {
            const equip = getShipSpecialEquip(ship.uid);
            if (!equip.hasDamageControl && !equip.hasGoddess) {
              hasTaihaRisk = true;
              taihaShipsList.push({
                uid: ship.uid,
                name: ship.name || `#${ship.uid}`,
                hpAfter: ship.hpAfter,
                hpMax: ship.hpMax,
              });
            }
          }
        }
        // 联合舰队时检查护卫舰队
        if (context && context.combinedType > 0) {
          const escortPred = prediction?.friendEscort ?? [];
          // 护卫舰队旗舰同样不会击沉，从 1 开始检查进击风险。
          for (let i = 1; i < escortPred.length; i++) {
            const ship = escortPred[i];
            if (!ship || ship.hpMax <= 0 || ship.isSunk || isShipEscaped(ship.uid)) continue;
            if (ship.hpAfter > 0 && ship.hpAfter / ship.hpMax <= 0.25) {
              const equip = getShipSpecialEquip(ship.uid);
              if (!equip.hasDamageControl && !equip.hasGoddess) {
                hasTaihaRisk = true;
                taihaShipsList.push({
                  uid: ship.uid,
                  name: ship.name || `#${ship.uid}`,
                  hpAfter: ship.hpAfter,
                  hpMax: ship.hpMax,
                });
              }
            }
          }
        }

        // 保存本次大破风险及大破舰娘列表，供下一节点进击提醒使用
        setLastBattleHasTaihaRisk(hasTaihaRisk);
        setLastBattleTaihaShips(taihaShipsList);
      }

      const battleResultAlert: BattleResultAlert = {
        type: 'battle_result',
        timestamp: now,
        cellId: record.cellId,
        isBoss: record.isBoss,
        isPractice,
        rank: record.rank,
        hasTaihaRisk,
      };
      publishAlert(battleResultAlert);
    } catch (e) {
      console.warn('[battle] publishAlert(BattleResultAlert) failed:', String(e));
    }

    // 6a. 把 simulator 的最终 HP 攒成「待写回」patches，挂到 SortieContext 上。
    //     不在这里写 GameState：BattlePreview 仍在显示战斗结果，mainpanel 应保持
    //     原样直到下一次进击 (SORTIE_NEXT) 再统一刷新。把 patches 现在算好是
    //     因为 simulator 马上要 reset，错过就拿不到了。
    if (context && !isPractice) {
      try {
        const snap = getBattlePredictionService().getCurrentSnapshot();
        if (snap) {
          const patches: { uid: number; hpNow: number; hpMax: number }[] = [];
          const mainShips = context.fleetSnapshot?.ships ?? [];
          for (const s of snap.mainFleet) {
            const uid = mainShips[s.pos]?.uid;
            if (!uid || uid <= 0) continue;
            patches.push({ uid, hpNow: Math.max(0, s.nowHP), hpMax: s.maxHP });
          }
          if (context.combinedType > 0) {
            const escortShips = context.fleetSnapshotEscort?.ships ?? [];
            for (const s of snap.escortFleet) {
              const uid = escortShips[s.pos - 6]?.uid;
              if (!uid || uid <= 0) continue;
              patches.push({ uid, hpNow: Math.max(0, s.nowHP), hpMax: s.maxHP });
            }
          }
          context.pendingHpPatches = patches;
        }
      } catch (e) {
        console.warn('[battle] capturing HP patches failed:', String(e));
      }
    }

    // 6b. 清理战斗上下文
    if (context) {
      context.pendingBattle = null;
    }
    // 演习的 SortieContext 是合成的，结算后清掉避免泄漏到下一次真实出击。
    if (isPractice) {
      clearSortieContext();
    }

    // 7. 重置模拟器，为下一场战斗做准备
    try {
      getBattlePredictionService().reset();
    } catch (_) { /* ignore if not initialised */ }

    console.info('[battle] result processed, rank:', record.rank, 'drop:', record.dropShipName ?? 'none');
  }

  private determineBattleType(context: ReturnType<typeof getSortieContext>): 'normal' | 'combined_ctf' | 'combined_stf' | 'combined_tcf' | 'practice' | 'air_raid' {
    if (!context) return 'normal';
    if (context.pendingBattle?.isPractice) return 'practice';
    if (context.pendingBattle?.isAirRaid) return 'air_raid';

    switch (context.combinedType) {
      case 1: return 'combined_ctf';
      case 2: return 'combined_stf';
      case 3: return 'combined_tcf';
      default: return 'normal';
    }
  }
}

const handler = new BattleHandler();

registerHandler('BATTLE_DAY', handler);
registerHandler('BATTLE_NIGHT', handler);
registerHandler('BATTLE_RESULT', handler);
