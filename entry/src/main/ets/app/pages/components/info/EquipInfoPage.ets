import {
  subscribeGameState,
  getGameState,
  getSlotItemMasterName,
  getSlotItemMasterEquipType,
  getSlotItemMasterIconType,
  getSlotItemMasterLos,
  getSlotItemMasterAa,
  getSlotItemMasterArmor,
  getSlotItemMasterAsw,
  getSlotItemMasterFire,
  getSlotItemMasterTorp,
  getSlotItemMasterBomb,
  getSlotItemMasterHit,
  getSlotItemMasterEvasion,
  getSlotItemMasterSpeed,
  getSlotItemMasterRange,
  getSlotItemMasterRare,
  getSlotItemMasterCost,
  getSlotItemMasterDistance,
} from '../../../../features/state';
import {
  buildEquipInventory, equipLevelRows, EquipHolder, EquipLevelRow, EquipStatusFilter, EquipStock,
} from '../../../../features/panel/equipInventory';
import { loadEquipmentGroups } from '../../../../features/referenceData';
import { EquipmentGroups } from '../../../../features/panel/equipmentGroups';
import { equipLabel } from '../../../../features/panel/panelConfig';

// ==================== Types ====================

type EquipTypeGroup = string;

type EquipSortKey =
  | 'master_asc'
  | 'level_desc'
  | 'alv_desc'
  | 'count_desc'
  | 'los_desc'
  | 'aa_desc'
  | 'asw_desc';

interface EquipInfoItem {
  stock: EquipStock;
  name: string;
  equipType: number;
  iconType: number;
  group: EquipTypeGroup;
  groupLabel: string;
  armor: number;
  fire: number;
  torp: number;
  bomb: number;
  los: number;
  aa: number;
  asw: number;
  hit: number;
  evasion: number;
  speed: number;
  range: number;
  rare: number;
  cost: number;
  distance: number;
  statLine: string;
  detailLine: string;
}

// ==================== Constants ====================

interface EquipStatusChipDef { key: EquipStatusFilter; label: string; }
interface EquipSortChipDef { key: EquipSortKey; label: string; }

const STATUS_CHIPS: EquipStatusChipDef[] = [
  { key: 'all',      label: '全部' },
  { key: 'kaisyuu',  label: '已改修' },
  { key: 'mastered', label: '有熟练' },
  { key: 'equipped', label: '装备中' },
  { key: 'spare',    label: '未装备' },
];

const SORT_CHIPS: EquipSortChipDef[] = [
  { key: 'master_asc', label: '默认' },
  { key: 'count_desc', label: '数量↓' },
  { key: 'level_desc', label: '改修↓' },
  { key: 'alv_desc',   label: '熟练↓' },
  { key: 'los_desc',   label: '索敌↓' },
  { key: 'aa_desc',    label: '对空↓' },
  { key: 'asw_desc',   label: '对潜↓' },
];

const COLOR_BG_PAGE = '#1a1d27';
const COLOR_BG_HEADER = '#0f1118';
const COLOR_BG_TOOLBAR = '#14171f';
const COLOR_BG_CHIP_ACTIVE = '#1c3535';
const COLOR_FG_CHIP_ACTIVE = '#56d8e0';
const COLOR_BG_CHIP = '#1c1f2a';
const COLOR_FG_CHIP = '#aab1bd';
const COLOR_BORDER = '#272a36';
const COLOR_LEVEL = '#FFD54F';
const COLOR_ALV = '#A5D6A7';
const COLOR_SPARE = '#9CA9BA';
const COLOR_EQUIPPED = '#B2D8E8';
const EQUIP_RENDER_BATCH_SIZE = 60;

// ==================== Helpers ====================

function levelStars(level: number): string {
  if (level <= 0) return '★0';
  if (level >= 10) return '★MAX';
  return `★${level}`;
}

function alvLabel(alv: number): string {
  if (alv <= 0) return '';
  if (alv >= 7) return '熟MAX';
  return `熟${alv}`;
}

function signedStat(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

function rangeLabel(range: number): string {
  switch (range) {
    case 0: return '无';
    case 1: return '短';
    case 2: return '中';
    case 3: return '长';
    case 4: return '超长';
    case 5: return '超长+';
    default: return `${range}`;
  }
}

function buildStatLine(item: EquipInfoItem): string {
  const parts: string[] = [];
  if (item.armor !== 0) parts.push(`装甲 ${signedStat(item.armor)}`);
  if (item.fire !== 0) parts.push(`火力 ${signedStat(item.fire)}`);
  if (item.torp !== 0) parts.push(`雷装 ${signedStat(item.torp)}`);
  if (item.bomb !== 0) parts.push(`爆装 ${signedStat(item.bomb)}`);
  if (item.aa !== 0) parts.push(`对空 ${signedStat(item.aa)}`);
  if (item.asw !== 0) parts.push(`对潜 ${signedStat(item.asw)}`);
  if (item.los !== 0) parts.push(`索敌 ${signedStat(item.los)}`);
  if (item.hit !== 0) parts.push(`命中 ${signedStat(item.hit)}`);
  if (item.evasion !== 0) parts.push(`回避 ${signedStat(item.evasion)}`);
  if (item.speed !== 0) parts.push(`速力 ${signedStat(item.speed)}`);
  return parts.length > 0 ? parts.join('  ') : '属性 无';
}

function buildDetailLine(item: EquipInfoItem): string {
  const parts: string[] = [];
  if (item.range > 0) parts.push(`射程 ${rangeLabel(item.range)}`);
  if (item.distance > 0) parts.push(`航程 ${item.distance}`);
  if (item.cost > 0) parts.push(`铝耗 ${item.cost}`);
  if (item.rare > 0) parts.push(`稀有 ${item.rare}`);
  return parts.join('  ');
}

function compareEquips(a: EquipInfoItem, b: EquipInfoItem, key: EquipSortKey): number {
  const byMaster = a.stock.masterId - b.stock.masterId;
  switch (key) {
    case 'count_desc': return b.stock.total - a.stock.total || byMaster;
    case 'level_desc': return b.stock.maxLevel - a.stock.maxLevel || byMaster;
    case 'alv_desc':   return b.stock.maxAlv - a.stock.maxAlv || byMaster;
    case 'los_desc':   return b.los - a.los || byMaster;
    case 'aa_desc':    return b.aa - a.aa || byMaster;
    case 'asw_desc':   return b.asw - a.asw || byMaster;
    default:           return byMaster;
  }
}

function holderLabel(holder: EquipHolder): string {
  const proficiency = holder.alv > 0 ? `  ${alvLabel(holder.alv)}` : '';
  const count = holder.count > 1 ? `  ×${holder.count}` : '';
  return holder.label + proficiency + count;
}

// ==================== Page Component ====================

@ComponentV2
export default struct EquipInfoPage {
  @Event onClose: () => void;

  @Local private allEquips: EquipInfoItem[] = [];
  @Local private visibleEquips: EquipInfoItem[] = [];
  @Local private renderedEquips: EquipInfoItem[] = [];
  @Local private matchingCount: number = 0;
  @Local private expandedMasterId: number = -1;
  private dataRevision: number = 0;
  @Local private presentTypes: string[] = [];

  @Local private searchText: string = '';
  @Local private typeFilter: EquipTypeGroup = 'all';
  @Local private statusFilter: EquipStatusFilter = 'all';
  @Local private sortKey: EquipSortKey = 'master_asc';

  private groups: EquipmentGroups = new EquipmentGroups();
  @Local private loaded: boolean = false;
  private generation: number = 0;
  private unsubscribe: (() => void) | null = null;

  aboutToAppear(): void {
    this.loaded = false;
    void this.loadGroups(++this.generation);
    this.unsubscribe = subscribeGameState((changeType, _state) => {
      if (changeType === 'all' || changeType === 'ships' || changeType === 'lbas') {
        this.reloadAll(true);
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

  private async loadGroups(generation: number): Promise<void> {
    const groups = await loadEquipmentGroups();
    if (generation !== this.generation) return;
    this.groups = groups;
    this.loaded = true;
    this.reloadAll();
  }

  private reloadAll(keepBatch: boolean = false): void {
    if (!this.loaded) return;
    const inventory = buildEquipInventory(getGameState().getState(), this.statusFilter);
    const rows: EquipInfoItem[] = [];
    for (const stock of inventory) {
      const masterId = stock.masterId;
      const equipType = getSlotItemMasterEquipType(masterId);
      const iconType = getSlotItemMasterIconType(masterId);
      const group = this.groups.inventoryKey(iconType);
      const item: EquipInfoItem = {
        stock,
        name: getSlotItemMasterName(masterId) || '未知装备',
        equipType,
        iconType,
        group,
        groupLabel: this.groups.label(group),
        armor: getSlotItemMasterArmor(masterId),
        fire: getSlotItemMasterFire(masterId),
        torp: getSlotItemMasterTorp(masterId),
        bomb: getSlotItemMasterBomb(masterId),
        los: getSlotItemMasterLos(masterId),
        aa: getSlotItemMasterAa(masterId),
        asw: getSlotItemMasterAsw(masterId),
        hit: getSlotItemMasterHit(masterId),
        evasion: getSlotItemMasterEvasion(masterId),
        speed: getSlotItemMasterSpeed(masterId),
        range: getSlotItemMasterRange(masterId),
        rare: getSlotItemMasterRare(masterId),
        cost: getSlotItemMasterCost(masterId),
        distance: getSlotItemMasterDistance(masterId),
        statLine: '',
        detailLine: '',
      };
      item.statLine = buildStatLine(item);
      item.detailLine = buildDetailLine(item);
      rows.push(item);
    }
    // ForEach 需在同型号换装或星级变化后重新绑定行数据。
    this.dataRevision++;
    this.allEquips = rows;
    this.recompute(keepBatch);
  }

  private recompute(keepBatch: boolean = false): void {
    const q = this.searchText.trim().toLowerCase();
    const groups = new Set<string>();
    const matches: EquipInfoItem[] = [];
    for (const item of this.allEquips) {
      if (!item.stock.matches.length || !item.name.toLowerCase().includes(q)) continue;
      groups.add(item.group);
      matches.push(item);
    }
    this.presentTypes = this.groups.visible(groups);
    if (this.typeFilter !== 'all' && this.presentTypes.indexOf(this.typeFilter) < 0) {
      this.typeFilter = 'all';
    }

    const out = this.typeFilter === 'all' ? matches : matches.filter(item => item.group === this.typeFilter);
    out.sort((a, b) => compareEquips(a, b, this.sortKey));
    this.matchingCount = out.reduce((total, item) => total + item.stock.matches.length, 0);
    this.visibleEquips = out;
    const limit = keepBatch ? Math.max(this.renderedEquips.length, EQUIP_RENDER_BATCH_SIZE) : EQUIP_RENDER_BATCH_SIZE;
    this.renderedEquips = out.slice(0, limit);
    if (!this.renderedEquips.some(item => item.stock.masterId === this.expandedMasterId)) {
      this.expandedMasterId = -1;
    }
  }

  private loadMoreEquips(): void {
    if (this.renderedEquips.length >= this.visibleEquips.length) return;
    this.renderedEquips = this.visibleEquips.slice(0, this.renderedEquips.length + EQUIP_RENDER_BATCH_SIZE);
  }

  private toggleExpand(masterId: number): void {
    this.expandedMasterId = this.expandedMasterId === masterId ? -1 : masterId;
  }

  private setSearch(v: string): void {
    if (v === this.searchText) return;
    this.searchText = v;
    this.recompute();
  }

  private setTypeFilter(k: EquipTypeGroup): void {
    if (k === this.typeFilter) return;
    this.typeFilter = k;
    this.recompute();
  }

  private setStatusFilter(k: EquipStatusFilter): void {
    if (k === this.statusFilter) return;
    this.statusFilter = k;
    this.reloadAll();
  }

  private setSortKey(k: EquipSortKey): void {
    if (k === this.sortKey) return;
    this.sortKey = k;
    this.recompute();
  }

  // ==================== Builders ====================

  @Builder
  private TypeChip(type: EquipTypeGroup) {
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
  private StatusChip(def: EquipStatusChipDef) {
    Text(def.label)
      .fontSize(12)
      .fontColor(this.statusFilter === def.key ? COLOR_FG_CHIP_ACTIVE : COLOR_FG_CHIP)
      .fontWeight(this.statusFilter === def.key ? FontWeight.Medium : FontWeight.Regular)
      .padding({ left: 10, right: 10, top: 5, bottom: 5 })
      .backgroundColor(this.statusFilter === def.key ? COLOR_BG_CHIP_ACTIVE : COLOR_BG_CHIP)
      .borderRadius(12)
      .onClick(() => this.setStatusFilter(def.key))
  }

  @Builder
  private SortChip(def: EquipSortChipDef) {
    Text(def.label)
      .fontSize(12)
      .fontColor(this.sortKey === def.key ? COLOR_FG_CHIP_ACTIVE : COLOR_FG_CHIP)
      .fontWeight(this.sortKey === def.key ? FontWeight.Medium : FontWeight.Regular)
      .padding({ left: 10, right: 10, top: 5, bottom: 5 })
      .backgroundColor(this.sortKey === def.key ? COLOR_BG_CHIP_ACTIVE : COLOR_BG_CHIP)
      .borderRadius(12)
      .onClick(() => this.setSortKey(def.key))
  }

  @Builder
  private FilterBar() {
    Column({ space: 6 }) {
      // Search
      Row() {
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
        if (this.searchText.length > 0) {
          Text('清')
            .fontSize(12)
            .fontColor(COLOR_FG_CHIP)
            .padding({ left: 10, right: 10, top: 8, bottom: 8 })
            .margin({ left: 6 })
            .backgroundColor(COLOR_BG_CHIP)
            .borderRadius(8)
            .onClick(() => this.setSearch(''))
        }
      }
      .width('100%')

      // Type chips
      Scroll() {
        Row({ space: 6 }) {
          Text('类')
            .fontSize(11)
            .fontColor('#666')
            .width(20)
          this.TypeChip('all')
          ForEach(this.presentTypes, (c: string) => {
            this.TypeChip(c)
          }, (c: string) => `t-${c}-${this.groups.label(c)}`)
        }
      }
      .scrollable(ScrollDirection.Horizontal)
      .scrollBar(BarState.Off)
      .width('100%')

      // Status chips
      Scroll() {
        Row({ space: 6 }) {
          Text('状')
            .fontSize(11)
            .fontColor('#666')
            .width(20)
          ForEach(STATUS_CHIPS, (c: EquipStatusChipDef) => {
            this.StatusChip(c)
          }, (c: EquipStatusChipDef) => `s-${c.key}`)
        }
      }
      .scrollable(ScrollDirection.Horizontal)
      .scrollBar(BarState.Off)
      .width('100%')

      // Sort chips
      Scroll() {
        Row({ space: 6 }) {
          Text('序')
            .fontSize(11)
            .fontColor('#666')
            .width(20)
          ForEach(SORT_CHIPS, (c: EquipSortChipDef) => {
            this.SortChip(c)
          }, (c: EquipSortChipDef) => `o-${c.key}`)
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

  @Builder
  private LevelRow(row: EquipLevelRow) {
    Row({ space: 6 }) {
      Text(levelStars(row.level))
        .fontSize(12)
        .fontWeight(FontWeight.Medium)
        .fontColor(row.level > 0 ? COLOR_LEVEL : COLOR_SPARE)
        .width(48)
      Text(`×${row.count}`)
        .fontSize(12)
        .fontColor('#D6E0EA')
        .width(40)
      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center }) {
        ForEach(row.holders, (holder: EquipHolder) => {
          Text(holderLabel(holder))
            .fontSize(12)
            .fontColor(holder.equipped ? COLOR_EQUIPPED : COLOR_SPARE)
            .backgroundColor(holder.equipped ? '#203341' : '#252A35')
            .padding({ left: 7, right: 7, top: 4, bottom: 4 })
            .borderRadius(4)
            .margin({ right: 6, top: 2, bottom: 2 })
        })
      }
      .layoutWeight(1)
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
    .padding({ top: 4, bottom: 4 })
    .border({ width: { top: 0.5 }, color: COLOR_BORDER })
  }

  @Builder
  private EquipInfoRow(item: EquipInfoItem) {
    Column() {
      Row({ space: 10 }) {
        if (item.iconType > 0) {
          Image(equipLabel(item.iconType, item.equipType, item.stock.masterId))
            .width(28)
            .height(28)
        }
        Column({ space: 4 }) {
          Text(item.name)
            .fontSize(14)
            .fontWeight(FontWeight.Medium)
            .fontColor('#FFF')
            .width('100%')
            .maxLines(this.expandedMasterId === item.stock.masterId ? 3 : 1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Row({ space: 8 }) {
            Text(item.groupLabel)
              .fontSize(11)
              .fontColor('#C8B99A')
            Text(this.statusFilter === 'all'
              ? `装备中 ${item.stock.equipped}  ·  未装备 ${item.stock.total - item.stock.equipped}`
              : `符合筛选 ${item.stock.matches.length} 件`)
              .fontSize(11)
              .fontColor(this.statusFilter === 'all' ? COLOR_SPARE : COLOR_ALV)
              .layoutWeight(1)
          }
          .width('100%')
          Text(item.statLine)
            .fontSize(11)
            .fontColor(COLOR_EQUIPPED)
            .width('100%')
            .maxLines(this.expandedMasterId === item.stock.masterId ? 4 : 1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
        Text(`×${item.stock.total}`)
          .fontSize(16)
          .fontWeight(FontWeight.Medium)
          .fontColor(COLOR_FG_CHIP_ACTIVE)
        SymbolGlyph(this.expandedMasterId === item.stock.masterId
          ? $r('sys.symbol.chevron_down') : $r('sys.symbol.chevron_right'))
          .fontSize(14)
          .fontColor([COLOR_SPARE])
      }
      .width('100%')
      .padding({ left: 14, right: 14, top: 10, bottom: 10 })
      .alignItems(VerticalAlign.Center)
      .onClick(() => this.toggleExpand(item.stock.masterId))

      if (this.expandedMasterId === item.stock.masterId) {
        Column() {
          if (item.detailLine.length > 0) {
            Text(item.detailLine)
              .fontSize(11)
              .fontColor(COLOR_SPARE)
              .width('100%')
              .margin({ bottom: 8 })
          }
          ForEach(equipLevelRows(item.stock), (row: EquipLevelRow) => {
            this.LevelRow(row)
          }, (row: EquipLevelRow) => `${row.level}`)
        }
        .width('100%')
        .padding({ left: 14, right: 10, bottom: 8 })
      }
    }
    .width('100%')
    .backgroundColor(this.expandedMasterId === item.stock.masterId ? '#131922' : COLOR_BG_PAGE)
    .border({ width: { bottom: 0.5 }, color: COLOR_BORDER })
  }

  build() {
    Column() {
      // Header
      Row() {
        Text('装备信息')
          .fontSize(17)
          .fontWeight(FontWeight.Medium)
          .fontColor('#FFF')
          .layoutWeight(1)
        Text(`${this.statusFilter === 'all' ? '' : '匹配 '}${this.visibleEquips.length} 种 · ${this.matchingCount} 件`)
          .fontSize(13)
          .fontColor(COLOR_SPARE)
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

      if (this.visibleEquips.length === 0) {
        Column() {
          Text(!this.loaded ? '正在读取装备…' : this.allEquips.length === 0 ? '暂无装备数据' : '当前筛选下无匹配装备')
            .fontSize(13)
            .fontColor('#666')
        }
        .width('100%')
        .layoutWeight(1)
        .justifyContent(FlexAlign.Center)
        .backgroundColor(COLOR_BG_PAGE)
      } else {
        List() {
          ForEach(this.renderedEquips, (item: EquipInfoItem) => {
            ListItem() {
              this.EquipInfoRow(item)
            }
          }, (item: EquipInfoItem) => `${this.dataRevision}-${item.stock.masterId}-${this.expandedMasterId === item.stock.masterId}`)
        }
        .width('100%')
        .layoutWeight(1)
        .backgroundColor(COLOR_BG_PAGE)
        .onReachEnd(() => {
          this.loadMoreEquips();
        })
      }

      Text('点击装备查看星级与装备者  ·  右滑返回游戏')
        .fontSize(11)
        .fontColor(COLOR_SPARE)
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
