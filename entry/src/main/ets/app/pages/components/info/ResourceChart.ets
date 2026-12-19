import { ResourceTrend, signed, changeColor } from '../../../../features/resources/log';
import { formatMmDdHhMm } from './sortieLogModel';

const ACCENT = '#55DAF3';
const MUTED = '#9AAFC3';
const LEFT = 58;
const RIGHT = 15;
const TOP = 12;
const BOTTOM = 26;

@ComponentV2
export default struct ResourceChart {
  @Param trend: ResourceTrend = { name: '', points: [], latest: 0, change: null };
  @Param start: number = 0;
  @Local bars: boolean = false;
  @Local selected: number = 0;
  private ctx: CanvasRenderingContext2D = new CanvasRenderingContext2D(new RenderingContextSettings(true));
  private ready: boolean = false;

  aboutToAppear(): void {
    this.selected = Math.max(0, this.trend.points.length - 1);
  }

  @Monitor('trend', 'bars')
  resetSelection(): void {
    this.selected = Math.max(0, this.trend.points.length - 1);
    this.draw();
  }

  private x(i: number): number {
    const points = this.trend.points;
    const first = Math.max(this.start, points[0].time);
    const last = points[points.length - 1].time;
    const width = this.ctx.width - LEFT - RIGHT;
    const fraction = last > first ? (Math.max(first, points[i].time) - first) / (last - first) :
      (points.length < 2 ? 0.5 : i / (points.length - 1));
    return LEFT + fraction * width;
  }

  private selectAt(x: number): void {
    let nearest = this.bars ? 1 : 0;
    for (let i = nearest + 1; i < this.trend.points.length; i++) {
      if (Math.abs(this.x(i) - x) < Math.abs(this.x(nearest) - x)) nearest = i;
    }
    this.selected = nearest;
    this.draw();
  }

  private line(x1: number, y1: number, x2: number, y2: number, color: string): void {
    this.ctx.strokeStyle = color;
    this.ctx.beginPath();
    this.ctx.moveTo(x1, y1);
    this.ctx.lineTo(x2, y2);
    this.ctx.stroke();
  }

  private draw(): void {
    if (!this.ready) return;
    const c = this.ctx;
    const points = this.trend.points;
    const width = c.width;
    const height = c.height;
    c.clearRect(0, 0, width, height);
    if (!points.length || width <= LEFT + RIGHT || height <= TOP + BOTTOM) return;
    const values = points.map(point => this.bars ? point.change ?? 0 : point.balance);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const step = Math.max(1, Math.ceil((max - min) / 4));
    const low = this.bars ? Math.min(0, min) : Math.max(0, min - Math.floor((4 * step - max + min) / 2));
    const bottom = height - BOTTOM;
    const scale = (bottom - TOP) / (4 * step);
    const base = bottom + low * scale;
    c.lineWidth = 1;
    c.font = '11px sans-serif';
    c.textAlign = 'right';
    c.fillStyle = MUTED;
    for (let i = 0; i <= 4; i++) {
      const y = bottom - i * step * scale;
      this.line(LEFT, y, width - RIGHT, y, '#293344');
      c.fillText(String(low + i * step), LEFT - 7, y + 4);
    }
    c.textAlign = 'left';
    c.fillText(formatMmDdHhMm(Math.max(this.start, points[0].time)), LEFT, height - 5);
    if (points.length > 1) {
      c.textAlign = 'right';
      c.fillText(formatMmDdHhMm(points[points.length - 1].time), width - RIGHT, height - 5);
    }
    if (this.bars) {
      this.line(LEFT, base, width - RIGHT, base, '#647084');
      for (let i = 1; i < values.length; i++) {
        const barWidth = Math.max(1, Math.min(14, (this.x(i) - this.x(i - 1)) * 0.72));
        c.fillStyle = changeColor(values[i]);
        c.fillRect(this.x(i) - barWidth / 2, base, barWidth, -values[i] * scale);
      }
    } else {
      c.lineWidth = 2;
      c.strokeStyle = ACCENT;
      c.beginPath();
      c.moveTo(this.x(0), bottom - (values[0] - low) * scale);
      for (let i = 1; i < points.length; i++) {
        c.lineTo(this.x(i), bottom - (values[i] - low) * scale);
      }
      c.stroke();
    }
    const index = Math.min(this.selected, points.length - 1);
    c.lineWidth = 1;
    this.line(this.x(index), TOP, this.x(index), bottom, '#7595AD');
    c.beginPath();
    c.arc(this.x(index), bottom - (values[index] - low) * scale, 4, 0, Math.PI * 2);
    c.fillStyle = '#FFFFFF';
    c.fill();
  }

  @Builder private Mode(label: string, bars: boolean): void {
    Text(label).fontSize(13).fontColor(this.bars === bars ? ACCENT : MUTED)
      .backgroundColor(this.bars === bars ? '#203C4C' : '#101621')
      .padding({ left: 10, right: 10, top: 6, bottom: 6 }).borderRadius(6)
      .onClick(() => { this.bars = bars; })
  }

  build() {
    Column({ space: 10 }) {
      Row({ space: 4 }) {
        Text(this.trend.name).fontSize(16).fontWeight(FontWeight.Bold).fontColor('#FFFFFF').layoutWeight(1)
        this.Mode('库存', false)
        this.Mode('净变化', true)
      }.width('100%')
      if (this.trend.points.length > 1) {
        Canvas(this.ctx)
          .width('100%').height(174)
          .onReady(() => { this.ready = true; this.draw(); })
          .onAreaChange(() => { this.draw(); })
          .onClick((event: ClickEvent) => { this.selectAt(event.x); })
      } else {
        Text('已有一条库存记录，下次资源变化后显示趋势。')
          .fontSize(13).fontColor(MUTED).padding({ top: 24, bottom: 24 })
      }
      Row({ space: 8 }) {
        Text(formatMmDdHhMm(this.trend.points[this.selected]?.time ?? 0))
          .fontColor(MUTED).fontSize(12).layoutWeight(1)
        Text('库存 ' + (this.trend.points[this.selected]?.balance ?? '—')).fontColor('#FFFFFF').fontSize(13)
        Text(signed(this.trend.points[this.selected]?.change ?? null))
          .fontColor(changeColor(this.trend.points[this.selected]?.change ?? null)).fontSize(13)
      }.width('100%')
    }.width('100%').padding(12).backgroundColor('#141923').borderRadius(12)
  }
}
