import { common } from '@kit.AbilityKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { getSortieContext } from '../../../../domain/service/sortie';
import { buildDeckExport, DeckChoice, deckExportChoices, DeckExportTarget } from '../../../../features/panel/deckBuilder';
import { getGameState, subscribeGameState } from '../../../../features/state';
import { areaName } from './sortieLogModel';

const ACCENT = '#62E1E8';
const MUTED = '#A5B9CD';
const FLEET_TYPES = ['', '空母机动部队', '水上打击部队', '输送护卫部队'];

@ComponentV2
export default struct DeckExportPage {
  @Event onClose: () => void;
  @Local private target: DeckExportTarget = 'noro6';
  @Local private fleets: DeckChoice[] = [];
  @Local private selected: number[] = [];
  @Local private areas: number[] = [];
  @Local private area: number = 0;
  @Local private combined: string = '';
  @Local private busy: boolean = false;
  @Local private error: string = '';
  private unsubscribe: (() => void) | null = null;

  aboutToAppear(): void {
    this.reload();
    this.unsubscribe = subscribeGameState((change) => {
      if (change === 'decks' || change === 'ships' || change === 'lbas' || change === 'all') {
        this.reload();
      }
    });
  }

  aboutToDisappear(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private reload(): void {
    const state = getGameState().getState();
    const choices = deckExportChoices(state);
    this.selected = this.fleets.length === 0 ? choices.defaults :
      this.selected.filter((id: number) => choices.fleets.some((fleet: DeckChoice) => fleet.id === id));
    this.fleets = choices.fleets;
    this.areas = choices.areas;
    if (!this.areas.includes(this.area)) this.area = 0;
    this.combined = FLEET_TYPES[state.combinedFleetType] || '';
    this.error = '';
  }

  private toggle(id: number): void {
    this.selected = this.selected.includes(id) ? this.selected.filter((n: number) => n !== id) : [...this.selected, id];
    this.error = '';
  }

  private async send(action: 'open' | 'link' | 'json'): Promise<void> {
    if (this.busy || !this.selected.length) return;
    this.error = '';
    this.busy = true;
    const target = this.target;
    let content: string;
    try {
      const data = buildDeckExport(getGameState().getState(), this.selected, this.area,
        getSortieContext()?.usedDamageControlUids, target);
      content = action === 'json' ? data.json : data.url;
    } catch (e) {
      this.error = (e as Error).message;
      this.busy = false;
      return;
    }
    try {
      if (action === 'open') {
        const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
        await context.openLink(content);
      } else {
        const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, content);
        await pasteboard.getSystemPasteboard().setData(data);
        this.getUIContext().getPromptAction().showToast({
          message: action === 'json' ? '已复制 DeckBuilder JSON' : '已复制 ' + target + ' 链接',
        });
      }
    } catch (_e) {
      this.error = action === 'open' ? '无法打开浏览器，可复制链接或 JSON 手动导入。' : '复制失败，请重试。';
    } finally {
      this.busy = false;
    }
  }

  @Builder private TargetButton(target: DeckExportTarget): void {
    Text(target).height(34).layoutWeight(1).textAlign(TextAlign.Center).fontSize(14)
      .fontColor(this.target === target ? ACCENT : MUTED)
      .fontWeight(this.target === target ? FontWeight.Medium : FontWeight.Normal)
      .backgroundColor(this.target === target ? '#234455' : Color.Transparent).borderRadius(8)
      .accessibilityText(target + (this.target === target ? '，已选中' : '，未选中'))
      .onClick(() => { this.target = target; this.error = ''; })
  }

  @Builder private FleetRow(fleet: DeckChoice): void {
    Row({ space: 10 }) {
      Text(String(fleet.id)).width(30).height(30).textAlign(TextAlign.Center)
        .fontSize(16).fontWeight(FontWeight.Bold).borderRadius(8)
        .fontColor(this.selected.includes(fleet.id) ? '#10212C' : MUTED)
        .backgroundColor(this.selected.includes(fleet.id) ? ACCENT : '#273144')
      Column({ space: 3 }) {
        Text(fleet.name).fontSize(14).fontWeight(FontWeight.Medium).fontColor('#F1F6FC')
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(fleet.ships.join(' · ')).fontSize(12).fontColor(MUTED)
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Text(fleet.ships.length + ' 艘').fontSize(12).fontColor(MUTED)
      Text(this.selected.includes(fleet.id) ? '✓' : '').fontColor(ACCENT).fontWeight(FontWeight.Bold)
        .width(20).height(20).textAlign(TextAlign.Center).borderRadius(6)
        .border({ width: 1, color: this.selected.includes(fleet.id) ? ACCENT : '#526375' })
    }
    .width('100%').padding(11).borderRadius(10)
    .backgroundColor(this.selected.includes(fleet.id) ? '#193644' : '#151E2C')
    .accessibilityText('第' + fleet.id + '舰队，' + fleet.name + (this.selected.includes(fleet.id) ? '，已选中' : '，未选中'))
    .onClick(() => this.toggle(fleet.id))
  }

  @Builder private Options(): void {
    Column({ space: 8 }) {
      if (!this.fleets.length) {
        Text('暂无可导出的舰队，请进入母港同步编成。').fontSize(14).fontColor(MUTED).padding(22)
      } else {
        Row() {
          Text('选择舰队').fontSize(13).fontColor(MUTED).layoutWeight(1)
          if (this.combined && this.selected.includes(1) && this.selected.includes(2)) {
            Text(this.combined).fontSize(12).fontColor('#FFD37A').margin({ right: 12 })
          }
          Text(this.selected.length === this.fleets.length ? '清空' : '全选').height(30)
            .fontSize(13).fontColor(ACCENT).onClick(() => {
              this.selected = this.selected.length === this.fleets.length ? [] : this.fleets.map((f: DeckChoice) => f.id);
              this.error = '';
            })
        }.width('100%')
        ForEach(this.fleets, (fleet: DeckChoice) => {
          this.FleetRow(fleet)
        }, (fleet: DeckChoice) => JSON.stringify(fleet))
        if (this.areas.length) {
          Text('随附基地航空队').fontSize(13).fontColor(MUTED).width('100%').margin({ top: 6 })
          Flex({ wrap: FlexWrap.Wrap }) {
            ForEach([0, ...this.areas], (id: number) => {
              Text(id ? areaName(id) : '不附带').fontSize(13).height(33)
                .padding({ left: 10, right: 10 }).margin({ right: 7, bottom: 6 }).borderRadius(8)
                .fontColor(this.area === id ? ACCENT : MUTED)
                .backgroundColor(this.area === id ? '#193644' : '#151E2C')
                .onClick(() => { this.area = id; this.error = ''; })
            }, (id: number) => String(id))
          }.width('100%')
        }
      }
    }.width('100%').padding({ bottom: 8 })
  }

  build() {
    Stack() {
      Column().width('100%').height('100%').backgroundColor('#B3000000').onClick(() => this.onClose?.())
      Column() {
        Row({ space: 10 }) {
          Text('导出编成').fontSize(18).fontWeight(FontWeight.Medium).fontColor('#FFF')
          Text('DeckBuilder v4').fontSize(12).fontColor(MUTED).layoutWeight(1)
          Button('×').width(36).height(36).fontSize(22).fontColor(MUTED).backgroundColor(Color.Transparent)
            .accessibilityText('关闭').onClick(() => this.onClose?.())
        }.height(46).width('100%')
        Row({ space: 4 }) {
          this.TargetButton('noro6')
          this.TargetButton('Jervis')
        }.width('100%').padding(3).borderRadius(10).backgroundColor('#101824').enabled(!this.busy)
        Scroll() {
          this.Options()
        }.width('100%').layoutWeight(1).align(Alignment.TopStart)
        if (this.error) {
          Text(this.error).width('100%').fontSize(13).fontColor('#FFAD95').padding({ bottom: 6 })
        } else if (this.target === 'Jervis' && this.selected.length > 0 && !this.selected.includes(1)) {
          Text('已保留舰队编号，请在 Jervis 切换到 F' + this.selected.join('、F') + ' 查看。')
            .width('100%').fontSize(12).fontColor(MUTED).padding({ top: 4, bottom: 4 })
        }
        Row({ space: 8 }) {
          Button('复制 JSON').fontSize(13).layoutWeight(1).fontColor(ACCENT).backgroundColor('#223A4A')
            .onClick(() => { void this.send('json'); })
          Button('复制链接').fontSize(13).layoutWeight(1).fontColor(ACCENT).backgroundColor('#223A4A')
            .onClick(() => { void this.send('link'); })
          Button('打开 ' + this.target).fontSize(14).layoutWeight(1.25).fontColor('#10212C').backgroundColor(ACCENT)
            .onClick(() => { void this.send('open'); })
        }.width('100%').padding({ top: 6 }).enabled(this.selected.length > 0 && !this.busy)
      }
      .width('94%').height('92%').constraintSize({ maxWidth: 520, maxHeight: 526 })
      .padding({ left: 16, right: 16, top: 4, bottom: 14 }).borderRadius(18)
      .backgroundColor('#1A2130').onClick(() => {})
    }.width('100%').height('100%')
    .gesture(PanGesture({ direction: PanDirection.Right, distance: 60 }).onActionEnd(() => this.onClose?.()))
  }
}
