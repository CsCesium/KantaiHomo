@Component
export default struct SettingsSection {
  sectionId: string = '';
  title: string = '';
  @Prop summary: string = '';
  @Prop warning: boolean = false;
  compact: boolean = false;
  onCollapse?: () => void;
  @BuilderParam content: () => void;
  @State private expanded: boolean = false;

  private toggle(): void {
    this.expanded = !this.expanded;
    if (!this.expanded) this.onCollapse?.();
  }

  build() {
    Column() {
      Button({ type: ButtonType.Normal }) {
        Row({ space: 8 }) {
          Text(this.title)
            .fontSize(this.compact ? 14 : 15)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.expanded ? '#B9D9EA' : '#D3C3AC')
            .constraintSize({ maxWidth: '60%' })
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.summary)
            .fontSize(12)
            .fontColor(this.warning ? '#E0AD7A' : (this.compact ? '#86CAC1' : '#8BA5B6'))
            .layoutWeight(1)
            .textAlign(TextAlign.End)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          SymbolGlyph(this.expanded ? $r('sys.symbol.chevron_down') : $r('sys.symbol.chevron_right'))
            .fontSize(14)
            .fontColor([this.expanded ? '#98CBDD' : '#7697AB'])
        }
        .width('100%')
      }
      .id('settings-' + this.sectionId)
      .accessibilityText(this.title + '，' + this.summary + (this.expanded ? '，已展开' : '，已收起'))
      .onClick(() => this.toggle())
      .width('100%')
      .height(this.compact ? 44 : 50)
      .padding({ left: this.compact ? 0 : 14, right: this.compact ? 0 : 14 })
      .backgroundColor(this.compact ? Color.Transparent : (this.expanded ? '#142C3D' : '#0F1D2B'))
      .borderRadius(this.compact ? 0 : 10)

      if (this.expanded) {
        Column() {
          this.content()
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        .padding({ top: this.compact ? 0 : 6, bottom: this.compact ? 12 : 4 })
      }
    }
    .width('100%')
  }
}
