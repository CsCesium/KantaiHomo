import { getSortieContext } from '../../../../domain/service/sortie';
import { getGameState, subscribeGameState } from '../../../../features/state';
import { equippedText, filterItems, itemInventory, ItemInventory, ResourceItem } from '../../../../features/resources/items';

const ACCENT = '#55DAF3';
const MUTED = '#A0B1C4';
const SURFACE = '#141923';

@ComponentV2
export default struct ResourceItems {
  @Local private inventory: ItemInventory | null = null;
  @Local private query: string = '';
  @Local private wide: boolean = false;
  private unsubscribe: (() => void) | null = null;

  aboutToAppear(): void {
    this.reload();
    this.unsubscribe = subscribeGameState((change) => {
      if (change === 'materials' || change === 'ships' || change === 'all' || change === 'battle') {
        this.reload();
      }
    });
  }

  aboutToDisappear(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private reload(): void {
    this.inventory = itemInventory(getGameState().getState(), getSortieContext()?.usedDamageControlUids);
  }

  @Computed
  get owned(): ResourceItem[] {
    return filterItems(this.inventory?.owned ?? [], this.query);
  }

  @Computed
  get rows(): ResourceItem[] {
    return this.query.trim() ? this.owned : this.owned.filter((item: ResourceItem) => !item.highlight);
  }

  @Computed
  get purchased(): ResourceItem[] {
    return filterItems(this.inventory?.purchased ?? [], this.query);
  }

  @Builder private Featured(item: ResourceItem): void {
    Column({ space: 7 }) {
      Row({ space: 4 }) {
        Text(item.highlight ?? item.name).fontSize(14).fontColor('#DFE8F4').layoutWeight(1)
        Text(item.count === null ? '—' : String(item.count)).fontSize(21)
          .fontWeight(FontWeight.Bold).fontColor(item.count ? ACCENT : MUTED)
      }.width('100%')
      Text(equippedText(item) || item.name).fontSize(12).fontColor(MUTED)
        .width('100%').maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
    }.padding(11).layoutWeight(1).borderRadius(10).backgroundColor(SURFACE)
  }

  @Builder private Highlights(inventory: ItemInventory): void {
    Row({ space: 8 }) {
      this.Featured(inventory.team)
      this.Featured(inventory.goddess)
      if (this.wide) {
        this.Featured(inventory.ring)
        this.Featured(inventory.medal)
      }
    }.width('100%')
    if (!this.wide) {
      Row({ space: 8 }) {
        this.Featured(inventory.ring)
        this.Featured(inventory.medal)
      }.width('100%')
    }
  }

  @Builder private ItemRow(item: ResourceItem): void {
    Row({ space: 8 }) {
      Column({ space: 3 }) {
        Text(item.highlight ? item.highlight + ' · ' + item.name : item.name)
          .fontSize(14).fontColor('#DFE8F4').width('100%')
        if (item.equipped !== undefined) {
          Text(equippedText(item)).fontSize(12).fontColor(MUTED).width('100%')
        }
      }.layoutWeight(1)
      Text(String(item.count)).fontSize(16).fontColor('#FFFFFF').fontWeight(FontWeight.Medium)
    }.width('100%').padding({ left: 12, right: 12, top: 10, bottom: 10 })
      .borderRadius(8).backgroundColor(SURFACE)
  }

  @Builder private ItemGrid(items: ResourceItem[]): void {
    Flex({ wrap: FlexWrap.Wrap }) {
      ForEach(items, (item: ResourceItem) => {
        Column() {
          this.ItemRow(item)
        }.width(this.wide ? '50%' : '100%').padding({ left: 3, right: 3, bottom: 6 })
      }, (item: ResourceItem) => item.key + '/' + item.count + '/' + item.equipped + '/' + item.name)
    }.width('100%')
  }

  build() {
    Column({ space: 9 }) {
      if (this.inventory) {
        Row({ space: 12 }) {
          Text('持有道具 · ' + this.owned.length + ' 种').fontSize(14).fontColor('#FFFFFF')
          TextInput({ text: this.query, placeholder: '搜索全部道具' })
            .fontSize(13).height(34).fontColor('#FFFFFF').backgroundColor(SURFACE)
            .placeholderColor(MUTED).layoutWeight(1).onChange((value: string) => { this.query = value; })
            .cancelButton({ style: CancelButtonStyle.INPUT })
        }.width('100%')
        if (!this.inventory.synced) {
          Text('部分库存尚未同步。请先进入母港，“—” 表示数量未知。')
            .fontSize(12).fontColor('#FFD37A').lineHeight(18).width('100%')
        }
        if (!this.query.trim()) {
          this.Highlights(this.inventory)
        }
        if (this.rows.length > 0) {
          this.ItemGrid(this.rows)
        } else if (this.query.trim() && this.owned.length === 0 && this.purchased.length === 0) {
          Text('已同步的道具中没有匹配项。').fontSize(14).fontColor(MUTED).padding(16)
        }
        if (this.inventory.purchased === null) {
          Text('在游戏中打开「アイテム一覧」后，可查看已购待领取的道具。')
            .fontSize(12).fontColor(MUTED).lineHeight(18).width('100%')
        } else if (this.purchased.length > 0) {
          Text('已购待领取 · ' + this.purchased.length + ' 种').fontSize(14).fontColor('#FFFFFF').width('100%')
          this.ItemGrid(this.purchased)
        } else if (!this.query.trim()) {
          Text('暂无已购待领取的道具。').fontSize(12).fontColor(MUTED).width('100%')
        }
      }
    }.width('100%')
    .onAreaChange((_old: Area, current: Area) => { this.wide = Number(current.width) >= 620; })
  }
}
