import { listResourceLog } from '../../../../infra/storage/dao/sortie';
import { sampleHistory } from '../../../../infra/storage/dao/materials';
import { getActiveUserKey } from '../../../../infra/storage/db';
import { changeColor, InventoryChange, resourceEntry, ResourceEntry, ResourceTrend,
  resourceTrends, signed } from '../../../../features/resources/log';
import { formatMmDdHhMm, mapCode } from './sortieLogModel';
import ResourceChart from './ResourceChart';
import ResourceItems from './ResourceItems';

type ResourceTab = 'sorties' | 'trends' | 'items';

const ACCENT = '#55DAF3';
const MUTED = '#A0B1C4';
const SURFACE = '#141923';
const HOUR = 3600000;
const DAYS = [1, 7, 30, 90, 0];
const INTERVAL = [HOUR / 4, HOUR * 2, HOUR * 6, HOUR * 24];
const SAMPLE_LABEL = ['15 分钟', '2 小时', '6 小时', '24 小时'];
const PAGE_SIZE = 20;

@ComponentV2
export default struct ResourceLogPage {
  @Event onClose: () => void;
  @Local tab: ResourceTab = 'sorties';
  @Local period: number = 1;
  @Local mapInput: string = '';
  @Local map: string = '';
  @Local page: number = 0;
  @Local more: boolean = false;
  @Local expanded: string = '';
  @Local rows: ResourceEntry[] = [];
  @Local trends: ResourceTrend[] = [];
  @Local resource: number = 0;
  @Local loading: boolean = false;
  @Local error: string = '';
  @Local start: number = 0;
  private scroll: Scroller = new Scroller();
  private request: number = 0;

  aboutToAppear(): void {
    void this.load();
  }

  aboutToDisappear(): void {
    this.request++;
  }

  private async load(page: number = 0): Promise<void> {
    const request = ++this.request;
    if (request > 1) this.scroll.scrollEdge(Edge.Top);
    if (this.tab === 'items') {
      this.loading = false;
      this.error = '';
      return;
    }
    const user = getActiveUserKey();
    const end = Date.now();
    const days = DAYS[this.period];
    this.start = days ? end - days * 24 * HOUR : 0;
    this.loading = true;
    this.error = '';
    this.expanded = '';
    this.page = page;
    try {
      if (this.tab === 'trends') {
        const history = await sampleHistory(this.start, end, INTERVAL[this.period]);
        if (request !== this.request) return;
        this.trends = resourceTrends(history);
      } else {
        const data = await listResourceLog(this.start, this.map, PAGE_SIZE + 1, page * PAGE_SIZE);
        if (request !== this.request) return;
        this.more = data.length > PAGE_SIZE;
        this.rows = data.slice(0, PAGE_SIZE).map(resourceEntry);
      }
      if (user !== getActiveUserKey()) {
        this.rows = [];
        this.trends = [];
        this.error = '账号已切换，请刷新。';
      }
    } catch (error) {
      if (request === this.request) this.error = '读取资源日志失败，请刷新重试。';
      console.warn('[ResourceLog]', String(error));
    } finally {
      if (request === this.request) this.loading = false;
    }
  }

  private search(): void {
    const input = this.mapInput.trim();
    if (input && !/^\d+-\d+$/.test(input)) {
      this.error = '请按 1-1 的格式填写海域，留空查询全部海域。';
      return;
    }
    this.map = input;
    void this.load();
  }

  @Builder private Tab(label: string, tab: ResourceTab): void {
    Text(label).fontSize(13).fontColor(this.tab === tab ? ACCENT : MUTED)
      .fontWeight(this.tab === tab ? FontWeight.Bold : FontWeight.Normal)
      .padding({ left: 6, right: 6, top: 8, bottom: 8 })
      .borderWidth({ bottom: 2 }).borderColor(this.tab === tab ? ACCENT : Color.Transparent)
      .onClick(() => {
        this.tab = tab;
        if (tab === 'trends' && !DAYS[this.period]) this.period = 1;
        void this.load();
      })
  }

  @Builder private Header(): void {
    Row() {
      Text('资源日志').maxFontSize(17).minFontSize(12).maxLines(1)
        .fontWeight(FontWeight.Medium).fontColor('#FFF').layoutWeight(1)
      this.Tab('出击明细', 'sorties')
      this.Tab('资源趋势', 'trends')
      this.Tab('持有道具', 'items')
      Button('×').width(40).height(40).fontSize(22).fontColor(MUTED).backgroundColor(Color.Transparent)
        .onClick(() => this.onClose?.())
    }
    .width('100%').height(48).padding({ left: 14, right: 4 }).backgroundColor('#0F1118')
  }

  @Builder private Filters(): void {
    Row({ space: 5 }) {
      ForEach(DAYS, (days: number, index: number) => {
        if (days || this.tab === 'sorties') {
          Text(days === 1 ? '24 时' : days ? days + ' 天' : '全部')
            .fontSize(13).fontColor(this.period === index ? ACCENT : MUTED)
            .height(30).layoutWeight(1).textAlign(TextAlign.Center)
            .backgroundColor(this.period === index ? '#203C4C' : SURFACE).borderRadius(7)
            .onClick(() => { this.period = index; void this.load(); })
        }
      }, (days: number) => String(days))
      Text('刷新').fontSize(13).fontColor(ACCENT).height(32).width(44).textAlign(TextAlign.Center)
        .onClick(() => { void this.load(); })
    }.width('100%').padding({ left: 12, right: 8, top: 8, bottom: 6 })
    if (this.tab === 'sorties') {
      Row({ space: 8 }) {
        TextInput({ text: this.mapInput, placeholder: '全部海域，如 1-1' })
          .height(34).fontSize(13).backgroundColor(SURFACE).fontColor('#FFF').placeholderColor(MUTED)
          .layoutWeight(1).enterKeyType(EnterKeyType.Search)
          .onChange((text: string) => { this.mapInput = text; })
          .onSubmit(() => { this.search(); })
        Button('查询').fontSize(13).height(32).backgroundColor('#17697B').onClick(() => this.search())
        Text('清空').fontSize(13).fontColor(MUTED).height(32)
          .onClick(() => { this.mapInput = ''; this.search(); })
      }.width('100%').padding({ left: 12, right: 15, bottom: 4 })
    }
  }

  @Builder private StockTable(entry: ResourceEntry): void {
    Column({ space: 8 }) {
      Row() {
        Text('库存').fontSize(12).fontColor(MUTED).layoutWeight(1.3)
        Text('出击前').fontSize(12).fontColor(MUTED).layoutWeight(1).textAlign(TextAlign.End)
        Text('返港时').fontSize(12).fontColor(MUTED).layoutWeight(1).textAlign(TextAlign.End)
        Text('后续支出').fontSize(12).fontColor(MUTED).layoutWeight(1).textAlign(TextAlign.End)
        Text('净变化').fontSize(12).fontColor(MUTED).layoutWeight(1).textAlign(TextAlign.End)
      }.width('100%')
      ForEach(entry.changes, (item: InventoryChange) => {
        Row() {
          Text(item.name).fontSize(13).fontColor('#DCE5EF').layoutWeight(1.3)
          Text(item.before).fontSize(13).fontColor(MUTED).layoutWeight(1).textAlign(TextAlign.End)
          Text(item.after).fontSize(13).fontColor('#FFFFFF').layoutWeight(1).textAlign(TextAlign.End)
          Text(item.cost ? String(item.cost) : '—').fontSize(13).fontColor(MUTED).layoutWeight(1).textAlign(TextAlign.End)
          Text(signed(item.delta)).fontSize(13).fontColor(changeColor(item.delta))
            .layoutWeight(1).textAlign(TextAlign.End)
        }.width('100%')
      }, (item: InventoryChange) => item.name)
      Text('返港 ' + formatMmDdHhMm(entry.sortie.endedAt)).fontSize(12).fontColor(MUTED).width('100%')
      ForEach(entry.charges, (line: string) => {
        Text(line).fontSize(13).lineHeight(18).fontColor('#DCE5EF').width('100%')
      }, (line: string) => line)
    }.width('100%').padding({ top: 10 }).borderWidth({ top: 1 }).borderColor('#283142')
  }

  @Builder private SortieCard(entry: ResourceEntry): void {
    Column({ space: 9 }) {
      Row({ space: 8 }) {
        Text(mapCode(entry.sortie.mapAreaId, entry.sortie.mapInfoNo)).fontSize(15).fontWeight(FontWeight.Bold)
          .fontColor(ACCENT).padding({ left: 8, right: 8, top: 3, bottom: 3 })
          .backgroundColor('#1D3544').borderRadius(5)
        Text(entry.sortie.combinedType > 0 ? '联合舰队' : '第 ' + entry.sortie.deckId + ' 舰队')
          .fontSize(13).fontColor('#DFE8F4').layoutWeight(1)
        Text(formatMmDdHhMm(entry.sortie.startedAt)).fontSize(12).fontColor(MUTED)
        Text(this.expanded === entry.sortie.id ? '收起' : '展开').fontSize(12).fontColor(ACCENT)
      }.width('100%')
      Row({ space: 12 }) {
        Text('舰载消耗').fontSize(13).fontColor(MUTED)
        Text('燃料 ' + (entry.sortie.fuelUsed ?? '—')).fontSize(15).fontColor('#FFFFFF').layoutWeight(1)
        Text('弹药 ' + (entry.sortie.ammoUsed ?? '—')).fontSize(15).fontColor('#FFFFFF').layoutWeight(1)
      }.width('100%')
      Row({ space: 12 }) {
        Text('合计收支').fontSize(13).fontColor(MUTED)
        Text(entry.summary).fontSize(13).fontColor('#CBD7E7').layoutWeight(1)
      }.width('100%')
      if (this.expanded === entry.sortie.id) {
        this.StockTable(entry)
      }
    }.width('100%').padding(12).backgroundColor(SURFACE).borderRadius(12)
    .onClick(() => { this.expanded = this.expanded === entry.sortie.id ? '' : entry.sortie.id; })
  }

  @Builder private Sorties(): void {
    Text('合计收支包含出击期间的库存变化及返港后的修理、舰队补给和陆航补给。舰载油弹差额单独展示，补给时只扣一次。')
      .fontSize(12).fontColor(MUTED).lineHeight(18).width('100%')
    if (this.rows.length === 0) {
      Text('没有符合条件的出击记录。启用资源日志后，完成一次出击并返港即可查看。')
        .fontSize(14).fontColor(MUTED).lineHeight(22).padding(28).textAlign(TextAlign.Center)
    }
    ForEach(this.rows, (entry: ResourceEntry) => {
      this.SortieCard(entry)
    }, (entry: ResourceEntry) => entry.sortie.id + entry.charges.join('|'))
    if (this.page > 0 || this.more) {
      Row({ space: 16 }) {
        Button('上一页').height(32).fontSize(13).backgroundColor('#24485C')
          .enabled(this.page > 0).onClick(() => { void this.load(this.page - 1); })
        Text('第 ' + (this.page + 1) + ' 页').fontSize(13).fontColor(MUTED)
        Button('下一页').height(32).fontSize(13).backgroundColor('#24485C')
          .enabled(this.more).onClick(() => { void this.load(this.page + 1); })
      }
    }
  }

  @Builder private TrendTile(index: number): void {
    Column({ space: 4 }) {
      Text(this.trends[index].name).fontSize(12).maxLines(1)
        .fontColor(index === this.resource ? ACCENT : MUTED)
      Text(String(this.trends[index].latest)).fontSize(15).fontColor('#FFFFFF').fontWeight(FontWeight.Medium)
      Text(signed(this.trends[index].change)).fontSize(12).fontColor(changeColor(this.trends[index].change))
    }
    .layoutWeight(1).padding({ top: 9, bottom: 9 }).borderRadius(9)
    .backgroundColor(index === this.resource ? '#1C3544' : SURFACE)
    .borderWidth(1).borderColor(index === this.resource ? ACCENT : Color.Transparent)
    .onClick(() => { this.resource = index; })
  }

  @Builder private Trends(): void {
    if (this.trends.length === 8) {
      ResourceChart({ trend: this.trends[this.resource], start: this.start })
      Text('每 ' + SAMPLE_LABEL[this.period] + ' 取最后一次库存，点击图表查看记录和相邻采样的净变化。')
        .fontSize(12).lineHeight(18).fontColor(MUTED).width('100%')
      Text('最新库存与区间净变化').fontSize(14).fontColor('#FFFFFF').width('100%')
      Row({ space: 6 }) {
        this.TrendTile(0)
        this.TrendTile(1)
        this.TrendTile(2)
        this.TrendTile(3)
      }.width('100%')
      Row({ space: 6 }) {
        this.TrendTile(4)
        this.TrendTile(5)
        this.TrendTile(6)
        this.TrendTile(7)
      }.width('100%')
      Text('选择资源切换图表。区间起点使用此前最后一次已知库存，若无历史则从首条记录开始。')
        .fontSize(12).lineHeight(18).fontColor(MUTED).width('100%')
    } else {
      Text('暂无库存记录，进入母港后刷新即可查看。').fontSize(14).fontColor(MUTED).padding(28)
    }
  }

  build() {
    Column() {
      this.Header()
      if (this.tab !== 'items') {
        this.Filters()
      }
      Scroll(this.scroll) {
        Column({ space: 10 }) {
          if (this.tab === 'items') {
            ResourceItems()
          } else if (this.error) {
            Text(this.error).fontSize(14).fontColor('#FFAD95').padding(24)
          } else if (this.loading) {
            LoadingProgress().width(32).height(32).color(ACCENT)
          } else if (this.tab === 'trends') {
            this.Trends()
          } else {
            this.Sorties()
          }
        }.width('100%').padding({ left: 12, right: 12, top: 8, bottom: 18 })
      }.layoutWeight(1).width('100%').align(Alignment.TopStart)
      Text('右滑返回').fontSize(11).fontColor('#788598').width('100%').height(24)
        .textAlign(TextAlign.Center).backgroundColor('#0F1118')
    }
    .width('100%').height('100%').backgroundColor('#1A1D27')
    .gesture(PanGesture({ direction: PanDirection.Right, distance: 60 }).onActionEnd(() => this.onClose?.()))
    .onClick(() => {})
  }
}
