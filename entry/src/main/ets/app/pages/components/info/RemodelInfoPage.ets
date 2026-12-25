import { ConsumedItem, ImprovementEntry, ReqGroup, Stage } from '../../../../domain/models/remodel';
import { loadEquipmentGroups, loadRemodel } from '../../../../features/referenceData';
import {
  subscribeGameState,
  getGameState,
  getSlotItemMasterName,
  getSlotItemMasterIconType,
  getUseItemMasterName,
  getShipMasterName,
} from '../../../../features/state';
import { EquipmentGroups } from '../../../../features/panel/equipmentGroups';
import { equipLabel } from '../../../../features/panel/panelConfig';
import { kvGetString, kvSet } from '../../../../infra/storage/kv';

// ==================== 视图模型 ====================

interface NamedShip { id: number; name: string; }

interface RemodelRow {
  id: number;
  name: string;
  group: string;    // 装备图标分类 key
  iconType: number;
  base: number[];
  stages: (Stage | null)[];
  convertTo: number;
  convertToName: string;
  reqs: ReqGroup[];
  days: boolean[];
  secretaries: NamedShip[];
  held: number;
  availToday: boolean;
}

// ==================== 常量 ====================

/** 收藏的装备 id 列表（JSON 数组）持久化到 KV。 */
const FAV_KEY = 'remodel.favorites';
const ADD_EQUIP_COMMAND = 'addEquip:';

const RES_ICON_DIR = 'resource://RAWFILE/icons/res/';
const DEV_ICON = `${RES_ICON_DIR}dev.png`;
const SCREW_ICON = `${RES_ICON_DIR}nail.png`;
const BASE_ICONS: string[] = [
  `${RES_ICON_DIR}fuel.png`,
  `${RES_ICON_DIR}ammo.png`,
  `${RES_ICON_DIR}iron.png`,
  `${RES_ICON_DIR}bauxite.png`,
];

const WEEK: string[] = ['日', '一', '二', '三', '四', '五', '六'];

interface AddEquipPayload { clips?: Array<string | number>; }

const STAGE_LABELS: string[] = ['★0 ～ 5', '★6 ～ 9', 'MAX'];

const COLOR_BG_PAGE = '#1a1d27';
const COLOR_BG_HEADER = '#0f1118';
const COLOR_BG_TOOLBAR = '#14171f';
const COLOR_BG_CHIP_ACTIVE = '#1c3535';
const COLOR_FG_CHIP_ACTIVE = '#56d8e0';
const COLOR_BG_CHIP = '#1c1f2a';
const COLOR_FG_CHIP = '#aab1bd';
const COLOR_BORDER = '#272a36';
const COLOR_SCREW = '#FFD54F';
const COLOR_DEV = '#80CBC4';
const COLOR_HELD = '#A5D6A7';
const COLOR_DAY_ON = '#56d8e0';
const COLOR_DAY_OFF = '#3a3f4c';
const COLOR_TODAY = '#FFD54F';
const COLOR_MUTED = '#5a6270';
const COLOR_SECRETARY = '#B0BEC5';
const COLOR_FAV = '#FFB300';   // 收藏（star_fill）警示色

// ==================== 工具函数 ====================

/** 当前日本时间（UTC+9）的星期，0=日 … 6=土。 */
function jstWeekday(): number {
  return new Date(Date.now() + 9 * 3600 * 1000).getUTCDay();
}

/** "普通 (确保)" 文本：确保值无效(<=0)或与普通相同时只显示普通值。 */
function amountText(normal: number, ensure: number): string {
  if (normal < 0) return '?';
  return ensure > 0 && ensure !== normal ? `${normal} (${ensure})` : `${normal}`;
}

function consumedName(c: ConsumedItem): string {
  const n = c.use ? getUseItemMasterName(c.id) : getSlotItemMasterName(c.id);
  if (n.length > 0) return n;
  return c.use ? `道具#${c.id}` : `装备#${c.id}`;
}

// ==================== 页面组件 ====================

@ComponentV2
export default struct RemodelInfoPage {
  @Event onClose: () => void;

  @Local private dataLabel: string = '';
  @Local private allRows: RemodelRow[] = [];
  @Local private visibleRows: RemodelRow[] = [];
  @Local private presentCats: string[] = [];

  @Local private searchText: string = '';
  @Local private typeFilter: string = 'all';
  @Local private todayOnly: boolean = true;
  @Local private expandedId: number = -1;
  @Local private favorites: Set<number> = new Set<number>();
  @Local private unimprovedMaterialHeld: Map<number, number> = new Map<number, number>();

  private entries: ImprovementEntry[] = [];
  @Local private loaded: boolean = false;
  private groups: EquipmentGroups = new EquipmentGroups();
  private generation: number = 0;
  private unsubscribe: (() => void) | null = null;

  aboutToAppear(): void {
    this.loaded = false;
    void this.loadFavorites();
    void this.loadData(++this.generation);
    this.unsubscribe = subscribeGameState((changeType, _state) => {
      if (changeType === 'all' || changeType === 'ships') {
        this.rebuildRows();
      }
    });
  }

  aboutToDisappear(): void {
    this.generation++;
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
  }

  private async loadData(generation: number): Promise<void> {
    try {
      const result = await Promise.all([loadRemodel(), loadEquipmentGroups()]);
      if (generation !== this.generation) return;
      const snapshot = result[0];
      this.groups = result[1];
      this.entries = snapshot.data.equipment;
      this.dataLabel = snapshot.source + ' · ' + snapshot.data.fetchedAt;
    } catch (e) {
      if (generation !== this.generation) return;
      console.info('[RemodelInfoPage] improvement.json not loaded:', String(e));
      this.entries = [];
    }
    this.loaded = true;
    this.rebuildRows();
  }

  /** 从 KV 读取收藏的装备 id 列表。 */
  private async loadFavorites(): Promise<void> {
    try {
      const raw = await kvGetString(FAV_KEY, '[]');
      const arr = JSON.parse(raw) as number[];
      const set = new Set<number>();
      if (Array.isArray(arr)) {
        for (const v of arr) if (typeof v === 'number' && v > 0) set.add(v);
      }
      this.favorites = set;
      this.recompute();
    } catch (e) {
      console.info('[RemodelInfoPage] favorites not loaded:', String(e));
    }
  }

  /** 切换收藏并持久化；收藏后该装备优先显示。 */
  private toggleFavorite(id: number): void {
    const next = new Set<number>(this.favorites);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    this.favorites = next;
    void kvSet(FAV_KEY, JSON.stringify(Array.from(next)));
    this.recompute();
  }

  private parseAddEquipIds(text: string): number[] | null {
    const trimmed = text.trim();
    if (trimmed.indexOf(ADD_EQUIP_COMMAND) !== 0) return null;
    let payload = trimmed.substring(ADD_EQUIP_COMMAND.length).trim();
    if (payload.length <= 0) return [];
    if ((payload.charAt(0) === '"' && payload.charAt(payload.length - 1) === '"') ||
      (payload.charAt(0) === '\'' && payload.charAt(payload.length - 1) === '\'')) {
      payload = payload.substring(1, payload.length - 1);
      payload = payload.split('\\"').join('"');
    }
    try {
      const obj = JSON.parse(payload) as AddEquipPayload;
      const clips = obj.clips;
      if (!Array.isArray(clips)) return [];
      const ids: number[] = [];
      for (const raw of clips) {
        const id = typeof raw === 'number' ? raw : Number(String(raw).trim());
        if (Number.isInteger(id) && id > 0) {
          ids.push(id);
        }
      }
      return ids;
    } catch (e) {
      console.info('[RemodelInfoPage] addEquip parse failed:', String(e));
      return [];
    }
  }

  private tryApplyAddEquipCommand(text: string): boolean {
    const ids = this.parseAddEquipIds(text);
    if (ids === null) return false;
    if (ids.length <= 0) return false;
    const next = new Set<number>(this.favorites);
    for (const id of ids) {
      next.add(id);
    }
    this.favorites = next;
    void kvSet(FAV_KEY, JSON.stringify(Array.from(next)));
    this.searchText = '';
    this.recompute();
    return true;
  }

  private buildHeldIndex(): Map<number, number> {
    const out = new Map<number, number>();
    const state = getGameState().getState();
    state.slotItemIndex.forEach((masterId: number) => {
      out.set(masterId, (out.get(masterId) ?? 0) + 1);
    });
    return out;
  }

  private buildUnimprovedMaterialHeldIndex(): Map<number, number> {
    const out = new Map<number, number>();
    const state = getGameState().getState();
    state.slotItemIndex.forEach((masterId: number, uid: number) => {
      const level = state.slotItemLevels.get(uid) ?? 0;
      if (level <= 0) {
        out.set(masterId, (out.get(masterId) ?? 0) + 1);
      }
    });
    return out;
  }

  /** 解析秘书舰：合并各 req 组的 ship id，去重保序，解析舰名。 */
  private resolveSecretaries(reqs: ReqGroup[], today: number): NamedShip[] {
    const collect = (todayOnly: boolean): NamedShip[] => {
      const seen = new Set<number>();
      const out: NamedShip[] = [];
      for (const r of reqs) {
        if (todayOnly && !(r.days.length === 7 && r.days[today])) continue;
        for (const sid of r.ships) {
          if (seen.has(sid)) continue;
          seen.add(sid);
          const nm = getShipMasterName(sid);
          out.push({ id: sid, name: nm !== undefined && nm.length > 0 ? nm : `#${sid}` });
        }
      }
      return out;
    };
    const todayList = collect(true);
    return todayList.length > 0 ? todayList : collect(false);
  }


  private rebuildRows(): void {
    if (!this.loaded) return;
    const held = this.buildHeldIndex();
    this.unimprovedMaterialHeld = this.buildUnimprovedMaterialHeldIndex();
    const today = jstWeekday();
    const rows: RemodelRow[] = [];
    for (const e of this.entries) {
      const iconType = getSlotItemMasterIconType(e.id);
      const group = this.groups.remodelKey(iconType);
      const masterName = getSlotItemMasterName(e.id);
      const convName = e.convertTo > 0 ? getSlotItemMasterName(e.convertTo) : '';
      rows.push({
        id: e.id,
        name: masterName.length > 0 ? masterName : `#${e.id}`,
        group,
        iconType,
        base: e.base ?? [],
        stages: e.stages,
        convertTo: e.convertTo,
        convertToName: convName.length > 0 ? convName : (e.convertTo > 0 ? `#${e.convertTo}` : ''),
        reqs: e.reqs,
        days: e.days,
        secretaries: this.resolveSecretaries(e.reqs, today),
        held: held.get(e.id) ?? 0,
        availToday: e.days.length === 7 ? e.days[today] : true,
      });
    }
    this.allRows = rows;
    this.recompute();
  }

  private rebuildPresentCats(): void {
    const cats = new Set<string>();
    for (const row of this.allRows) {
      if (this.todayOnly && !row.availToday) continue;
      cats.add(row.group);
    }
    this.presentCats = this.groups.visible(cats);
    if (this.typeFilter !== 'all' && this.presentCats.indexOf(this.typeFilter) < 0) {
      this.typeFilter = 'all';
    }
  }

  private recompute(): void {
    this.rebuildPresentCats();
    const q = this.searchText.trim().toLowerCase();
    const out: RemodelRow[] = [];
    for (const r of this.allRows) {
      if (this.todayOnly && !r.availToday) continue;
      if (q.length > 0 && r.name.toLowerCase().indexOf(q) < 0) continue;
      if (this.typeFilter !== 'all' && r.group !== this.typeFilter) continue;
      out.push(r);
    }
    out.sort((a, b) => {
      const fa = this.favorites.has(a.id) ? 1 : 0;
      const fb = this.favorites.has(b.id) ? 1 : 0;
      return (fb - fa) || (b.held - a.held) || (a.id - b.id);
    });
    this.visibleRows = out;
  }

  private setSearch(v: string): void {
    if (this.tryApplyAddEquipCommand(v)) return;
    if (v === this.searchText) return;
    this.searchText = v;
    this.recompute();
  }

  private setTypeFilter(k: string): void {
    if (k === this.typeFilter) return;
    this.typeFilter = k;
    this.recompute();
  }

  private toggleToday(): void {
    this.todayOnly = !this.todayOnly;
    this.recompute();
  }

  private toggleExpand(id: number): void {
    this.expandedId = this.expandedId === id ? -1 : id;
  }

  // ==================== Builders ====================

  @Builder
  private DayStrip(days: boolean[], today: number) {
    Row({ space: 2 }) {
      ForEach(WEEK, (w: string, idx: number) => {
        Text(w)
          .fontSize(10)
          .fontColor(days.length === 7 && days[idx] ? COLOR_DAY_ON : COLOR_DAY_OFF)
          .fontWeight(idx === today ? FontWeight.Bold : FontWeight.Regular)
          .width(15)
          .height(15)
          .textAlign(TextAlign.Center)
          .borderRadius(3)
          .border({ width: idx === today ? 1 : 0, color: COLOR_TODAY })
      }, (w: string, idx: number) => `d-${idx}`)
    }
  }

  @Builder
  private CatChip(type: string) {
    Row({ space: 3 }) {
      if (type !== 'all' && this.groups.chipIcon(type) > 0) {
        Image(equipLabel(this.groups.chipIcon(type)))
          .width(15)
          .height(15)
      }
      Text(this.groups.label(type))
        .fontSize(12)
        .fontColor(this.typeFilter === type ? COLOR_FG_CHIP_ACTIVE : COLOR_FG_CHIP)
        .fontWeight(this.typeFilter === type ? FontWeight.Medium : FontWeight.Regular)
    }
    .padding({ left: 9, right: 9, top: 5, bottom: 5 })
    .backgroundColor(this.typeFilter === type ? COLOR_BG_CHIP_ACTIVE : COLOR_BG_CHIP)
    .borderRadius(12)
    .onClick(() => this.setTypeFilter(type))
  }

  @Builder
  private FilterBar() {
    Column({ space: 6 }) {
      Row({ space: 6 }) {
        TextInput({ text: this.searchText, placeholder: '按装备名搜索' })
          .fontSize(13)
          .fontColor('#C8D0DA')
          .caretColor(COLOR_FG_CHIP_ACTIVE)
          .placeholderColor('#5a6270')
          .placeholderFont({ size: 13 })
          .backgroundColor('#0C1018')
          .border({ width: 1, color: COLOR_BORDER })
          .borderRadius(8)
          .height(36)
          .layoutWeight(1)
          .onChange((v: string) => this.setSearch(v))
        Text(this.todayOnly ? '仅今日' : '全部日期')
          .fontSize(12)
          .fontColor(this.todayOnly ? COLOR_FG_CHIP_ACTIVE : COLOR_FG_CHIP)
          .fontWeight(this.todayOnly ? FontWeight.Medium : FontWeight.Regular)
          .padding({ left: 10, right: 10, top: 8, bottom: 8 })
          .backgroundColor(this.todayOnly ? COLOR_BG_CHIP_ACTIVE : COLOR_BG_CHIP)
          .borderRadius(8)
          .onClick(() => this.toggleToday())
      }
      .width('100%')

      Scroll() {
        Row({ space: 6 }) {
          this.CatChip('all')
          ForEach(this.presentCats, (c: string) => {
            this.CatChip(c)
          }, (c: string) => `c-${c}-${this.groups.label(c)}`)
        }
      }
      .scrollable(ScrollDirection.Horizontal)
      .scrollBar(BarState.Off)
      .width('100%')
    }
    .width('100%')
    .padding({ left: 12, right: 12, top: 10, bottom: 10 })
    .backgroundColor(COLOR_BG_TOOLBAR)
    .border({ width: { bottom: 0.5 }, color: COLOR_BORDER })
  }

  /** 单个消费装备 chip：[icon][名称]×N。 */
  @Builder
  private ConsumedChip(c: ConsumedItem) {
    Row({ space: 2 }) {
      if (!c.use && getSlotItemMasterIconType(c.id) > 0) {
        Image(equipLabel(getSlotItemMasterIconType(c.id), 0, c.id))
          .width(16)
          .height(16)
      } else {
        Text(c.use ? '道' : '装')
          .fontSize(9)
          .fontColor(COLOR_MUTED)
          .width(16)
          .height(16)
          .textAlign(TextAlign.Center)
          .backgroundColor('#222633')
          .borderRadius(3)
      }
      Text(consumedName(c))
        .fontSize(11)
        .fontColor('#C8D0DA')
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
      Text(`×${c.count}`)
        .fontSize(11)
        .fontColor('#9aa3b0')
      if (!c.use) {
        Text(`（${this.unimprovedMaterialHeld.get(c.id) ?? 0}）`)
          .fontSize(11)
          .fontColor(COLOR_HELD)
      }
    }
  }

  /** 阶段消耗表的一行。screw<=0 且无消费视为该段不存在。 */
  @Builder
  private StageRow(label: string, st: Stage | null) {
    Row() {
      Text(label)
        .fontSize(12)
        .fontColor('#C8D0DA')
        .width(58)
      if (st === null || (st.screw <= 0 && st.dev <= 0 && st.consumed.length === 0)) {
        Text('—').fontSize(12).fontColor(COLOR_MUTED).layoutWeight(1).textAlign(TextAlign.Center)
      } else {
        // 开发资材
        Row({ space: 2 }) {
          if (st.dev < 0) {
            Text('?').fontSize(12).fontColor(COLOR_MUTED)
          } else if (st.dev === 0 && st.devGS <= 0) {
            Text('0').fontSize(12).fontColor(COLOR_MUTED)
          } else {
            Image(DEV_ICON).width(14).height(14)
            Text(amountText(st.dev, st.devGS)).fontSize(12).fontColor(COLOR_DEV)
          }
        }
        .width(78)
        .justifyContent(FlexAlign.Center)
        // 改修资材
        Row({ space: 2 }) {
          Image(SCREW_ICON).width(14).height(14)
          Text(amountText(st.screw, st.screwGS)).fontSize(12).fontColor(COLOR_SCREW)
        }
        .width(72)
        .justifyContent(FlexAlign.Center)
        // 消耗装备
        Column({ space: 2 }) {
          if (st.consumed.length === 0) {
            Text('—').fontSize(12).fontColor(COLOR_MUTED)
          } else {
            ForEach(st.consumed, (c: ConsumedItem) => {
              this.ConsumedChip(c)
            }, (c: ConsumedItem) => `cs-${c.use ? 'u' : 's'}-${c.id}`)
          }
        }
        .layoutWeight(1)
        .alignItems(HorizontalAlign.Start)
      }
    }
    .width('100%')
    .padding({ top: 5, bottom: 5 })
    .alignItems(VerticalAlign.Center)
    .border({ width: { top: 0.5 }, color: '#20232e' })
  }

  /** 展开区：阶段消耗表 + 基础资源 + 秘书舰明细。 */
  @Builder
  private DetailPanel(row: RemodelRow, today: number) {
    Column({ space: 6 }) {
      // 标题栏：★ / 开发资材 / 改修资材 / 消耗装备
      Row() {
        Text('★').fontSize(11).fontColor('#9aa3b0').width(58)
        Text('开发资材').fontSize(11).fontColor('#9aa3b0').width(78).textAlign(TextAlign.Center)
        Text('改修资材').fontSize(11).fontColor('#9aa3b0').width(72).textAlign(TextAlign.Center)
        Text('消耗装备').fontSize(11).fontColor('#9aa3b0').layoutWeight(1)
      }
      .width('100%')

      this.StageRow(STAGE_LABELS[0], row.stages.length > 0 ? row.stages[0] : null)
      this.StageRow(STAGE_LABELS[1], row.stages.length > 1 ? row.stages[1] : null)
      this.StageRow(STAGE_LABELS[2], row.stages.length > 2 ? row.stages[2] : null)

      // MAX 改修更新先
      if (row.convertTo > 0) {
        Row({ space: 4 }) {
          Text('更新目标').fontSize(11).fontColor('#9aa3b0').width(58)
          if (getSlotItemMasterIconType(row.convertTo) > 0) {
            Image(equipLabel(getSlotItemMasterIconType(row.convertTo), 0, row.convertTo))
              .width(16).height(16)
          }
          Text(`→ ${row.convertToName}`)
            .fontSize(12)
            .fontColor('#C8B99A')
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
        }
        .width('100%')
        .padding({ top: 4 })
        .alignItems(VerticalAlign.Center)
      }

      // 基础资源（燃弹钢铝）
      if (row.base.length >= 4) {
        Row({ space: 10 }) {
          Text('基础').fontSize(11).fontColor('#9aa3b0').width(58)
          ForEach(row.base, (v: number, idx: number) => {
            Row({ space: 2 }) {
              Image(BASE_ICONS[idx]).width(13).height(13)
              Text(`${v}`).fontSize(11).fontColor('#9aa3b0')
            }
          }, (v: number, idx: number) => `b-${idx}`)
        }
        .width('100%')
        .padding({ top: 4 })
      }

      // 秘书舰
      Column({ space: 4 }) {
        Row() {
          Text('秘书舰').fontSize(11).fontColor('#9aa3b0').layoutWeight(1)
          this.DayStrip(row.days, today)
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)

        if (row.secretaries.length > 0) {
          Flex({ wrap: FlexWrap.Wrap }) {
            ForEach(row.secretaries, (s: NamedShip) => {
              Text(s.name)
                .fontSize(11)
                .fontColor(COLOR_SECRETARY)
                .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                .margin({ right: 4, bottom: 4 })
                .backgroundColor('#202634')
                .borderRadius(4)
            }, (s: NamedShip) => `sec-${s.id}`)
          }
          .width('100%')
        } else {
          Text('（无秘书舰数据）')
            .fontSize(10)
            .fontColor(COLOR_MUTED)
            .width('100%')
        }
      }
      .width('100%')
      .padding({ top: 6 })
      .border({ width: { top: 0.5 }, color: COLOR_BORDER })

      Text('※ 括号内为确保成功时')
        .fontSize(10)
        .fontColor(COLOR_MUTED)
        .width('100%')
    }
    .width('100%')
    .padding({ left: 14, right: 14, top: 8, bottom: 12 })
    .backgroundColor('#11141c')
  }

  /** 折叠行的秘书舰摘要：最多 3 个舰名 + 余量；无名时回退到日期条。 */
  @Builder
  private SecretarySummary(row: RemodelRow, today: number) {
    if (row.secretaries.length > 0) {
      Row({ space: 3 }) {
        ForEach(row.secretaries.slice(0, 3), (s: NamedShip) => {
          Text(s.name)
            .fontSize(10)
            .fontColor(COLOR_SECRETARY)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .constraintSize({ maxWidth: 64 })
        }, (s: NamedShip) => `ss-${s.id}`)
        if (row.secretaries.length > 3) {
          Text(`另${row.secretaries.length - 3}`)
            .fontSize(10)
            .fontColor(COLOR_MUTED)
        }
      }
    } else {
      this.DayStrip(row.days, today)
    }
  }

  @Builder
  private RemodelRowView(row: RemodelRow, today: number) {
    Column() {
      Row({ space: 8 }) {
        // 可点击区：展开/收起详情
        Row({ space: 8 }) {
          if (row.iconType > 0) {
            Image(equipLabel(row.iconType, 0, row.id))
              .width(28)
              .height(28)
          } else {
            Text('改')
              .fontSize(12)
              .fontColor(COLOR_MUTED)
              .width(28)
              .height(28)
              .textAlign(TextAlign.Center)
              .backgroundColor('#222633')
              .borderRadius(4)
          }
          Column({ space: 2 }) {
            Text(row.name.length > 0 ? row.name : `#${row.id}`)
              .fontSize(14)
              .fontWeight(FontWeight.Medium)
              .fontColor('#FFF')
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .width('100%')
            this.SecretarySummary(row, today)
          }
          .layoutWeight(1)
          .alignItems(HorizontalAlign.Start)

          Text(`×${row.held}`)
            .fontSize(13)
            .fontColor(row.held > 0 ? COLOR_HELD : COLOR_MUTED)
            .fontWeight(FontWeight.Medium)
            .width(38)
            .textAlign(TextAlign.End)
        }
        .layoutWeight(1)
        .alignItems(VerticalAlign.Center)
        .onClick(() => this.toggleExpand(row.id))

        // 收藏按钮：sys.symbol.star / star_fill（警示色）
        Button({ type: ButtonType.Normal, stateEffect: true }) {
          SymbolGlyph(this.favorites.has(row.id) ? $r('sys.symbol.star_fill') : $r('sys.symbol.star'))
            .fontSize(20)
            .fontColor([this.favorites.has(row.id) ? COLOR_FAV : '#566070'])
        }
        .width(36)
        .height(36)
        .backgroundColor(Color.Transparent)
        .border({ width: 0 })
        .onClick(() => this.toggleFavorite(row.id))
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)
      .padding({ left: 14, right: 6, top: 10, bottom: 10 })

      if (this.expandedId === row.id) {
        this.DetailPanel(row, today)
      }
    }
    .width('100%')
    .backgroundColor(this.expandedId === row.id ? '#161922' : COLOR_BG_PAGE)
    .border({ width: { bottom: 0.5 }, color: COLOR_BORDER })
  }

  build() {
    Column() {
      // Header
      Row() {
        Row({ space: 8 }) {
          Text('改修信息')
            .fontSize(17)
            .fontWeight(FontWeight.Medium)
            .fontColor('#FFF')
          if (this.dataLabel.length > 0) {
            Text(this.dataLabel)
              .fontSize(10)
              .fontColor('#9097a4')
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
          }
        }
        .layoutWeight(1)
        .alignItems(VerticalAlign.Center)
        Text(`${this.visibleRows.length}/${this.allRows.length}`)
          .fontSize(13)
          .fontColor('#888')
          .margin({ right: 12 })
        Button({ type: ButtonType.Normal, stateEffect: true }) {
          Text('×').fontSize(22).fontColor('#999')
        }
        .width(40)
        .height(40)
        .backgroundColor(Color.Transparent)
        .border({ width: 0 })
        .onClick(() => this.onClose?.())
      }
      .width('100%')
      .height(48)
      .padding({ left: 16, right: 6 })
      .backgroundColor(COLOR_BG_HEADER)
      .alignItems(VerticalAlign.Center)

      this.FilterBar()

      if (this.visibleRows.length === 0) {
        Column() {
          Text(!this.loaded ? '正在读取改修资料…' : this.allRows.length === 0 ? '暂无改修数据' : '当前筛选下无可改修装备')
            .fontSize(13)
            .fontColor('#666')
        }
        .width('100%')
        .layoutWeight(1)
        .justifyContent(FlexAlign.Center)
        .backgroundColor(COLOR_BG_PAGE)
      } else {
        List() {
          ForEach(this.visibleRows, (row: RemodelRow) => {
            ListItem() {
              this.RemodelRowView(row, jstWeekday())
            }
          }, (row: RemodelRow) => `${row.id}-${this.favorites.has(row.id) ? 1 : 0}-${this.expandedId === row.id ? 1 : 0}`)
        }
        .width('100%')
        .layoutWeight(1)
        .backgroundColor(COLOR_BG_PAGE)
      }

      Text('右滑返回游戏')
        .fontSize(11)
        .fontColor('#555')
        .width('100%')
        .height(24)
        .textAlign(TextAlign.Center)
        .backgroundColor(COLOR_BG_HEADER)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(COLOR_BG_PAGE)
    .gesture(
      PanGesture({ direction: PanDirection.Right, distance: 60 })
        .onActionEnd(() => this.onClose?.())
    )
    .onClick(() => {})
  }
}
