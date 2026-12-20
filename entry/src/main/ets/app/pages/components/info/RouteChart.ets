import image from '@ohos.multimedia.image';
import { mapBackground } from '../../../../features/routePrediction/background';
import { ChartLine, ChartNode, chartLayout, nearestNode } from '../../../../features/routePrediction/chart';
import { Prediction, RouteMap } from '../../../../features/routePrediction/model';

const AQUA = '#68F1D3';
const GOLD = '#FFD37A';
const UNKNOWN = '#D5B8FF';
const INK = '#081E30';

@ComponentV2
export default struct RouteChart {
  @Param map: RouteMap | null = null;
  @Param server: string | null = null;
  @Param prediction: Prediction = { nodes: [], edges: [], paths: [] };
  @Param selected: string = '';
  @Event onSelect: (id: string) => void;

  @Local private backdrop: image.PixelMap | undefined = undefined;
  @Local private showImage: boolean = true;
  private request: number = 0;
  private ctx: CanvasRenderingContext2D = new CanvasRenderingContext2D(new RenderingContextSettings(true));
  private points: ChartNode[] = [];
  private ready: boolean = false;

  aboutToAppear(): void {
    this.loadMap();
  }

  aboutToDisappear(): void {
    this.request++;
    this.ready = false;
    void this.backdrop?.release();
    this.backdrop = undefined;
  }

  @Monitor('map', 'server')
  loadMap(): void {
    const request = ++this.request;
    void this.backdrop?.release();
    this.backdrop = undefined;
    if (!this.map) return;
    mapBackground(this.map, this.server).then((pixels: image.PixelMap | undefined) => {
      if (request === this.request) this.backdrop = pixels;
      else void pixels?.release();
    }).catch(() => { /* The chart works without artwork. */ });
  }

  private arrow(line: ChartLine): void {
    const c = this.ctx;
    const dx = line.to.x - line.from.x;
    const dy = line.to.y - line.from.y;
    const length = Math.hypot(dx, dy);
    const ux = dx / length;
    const uy = dy / length;
    const endX = line.to.x - ux * (line.to.radius + 1);
    const endY = line.to.y - uy * (line.to.radius + 1);
    const active = line.probability !== 0;
    const head = Math.min(active ? 7 : 4, Math.max(0, length - line.from.radius - line.to.radius - 1));
    const color = !active ? '#7095A8' : line.probability === null ? UNKNOWN :
      line.probability >= 0.999999 ? AQUA : GOLD;
    c.strokeStyle = color;
    c.lineWidth = active ? 2.7 : 1;
    c.setLineDash(!active ? [3, 4] : line.probability === null ? [5, 3] : []);
    c.beginPath();
    c.moveTo(line.from.x, line.from.y);
    c.lineTo(endX - ux * head * 0.7, endY - uy * head * 0.7);
    c.stroke();
    c.setLineDash([]);
    c.beginPath();
    c.moveTo(endX, endY);
    c.lineTo(endX - head * (ux - uy / 2), endY - head * (uy + ux / 2));
    c.lineTo(endX - head * (ux + uy / 2), endY - head * (uy - ux / 2));
    c.closePath();
    c.fillStyle = color;
    c.fill();
  }

  private marker(n: ChartNode): void {
    const c = this.ctx;
    const chosen = this.selected === n.id;
    const active = n.model.probability !== 0;
    const color = n.model.type === 5 ? '#FF907B' : n.model.type === 91 ? GOLD :
      n.model.probability === null ? UNKNOWN : AQUA;
    c.beginPath();
    if (n.model.type === 91) {
      const r = n.radius + 1;
      c.moveTo(n.x, n.y - r);
      c.lineTo(n.x + r, n.y);
      c.lineTo(n.x, n.y + r);
      c.lineTo(n.x - r, n.y);
      c.closePath();
    } else {
      c.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
    }
    c.fillStyle = active ? color : INK;
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = active ? INK : n.model.type === 5 || n.model.type === 91 ? color : '#86ABBC';
    c.stroke();
    if (chosen) {
      c.strokeStyle = '#FFFFFF';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(n.x, n.y, n.radius + 3, 0, Math.PI * 2);
      c.stroke();
    }
    c.fillStyle = active ? INK : '#D4E5EB';
    c.font = 'bold ' + Math.min(n.id.length > 1 ? 11 : 14, Math.max(8, n.radius * 1.2)) + 'px sans-serif';
    c.fillText(n.id, n.x, n.y + 0.5);
  }

  @Monitor('prediction', 'selected', 'backdrop', 'showImage')
  draw(): void {
    if (!this.ready || this.ctx.width < 1) return;
    const c = this.ctx;
    const view = chartLayout(this.prediction, c.width);
    this.points = view.nodes;
    c.clearRect(0, 0, c.width, c.height);
    if (this.backdrop && this.showImage) {
      c.drawImage(this.backdrop, 0, 0, c.width, c.height);
      c.fillStyle = 'rgba(5, 23, 41, 0.46)';
      c.fillRect(0, 0, c.width, c.height);
    } else {
      c.fillStyle = '#0B2B40';
      c.fillRect(0, 0, c.width, c.height);
      c.fillStyle = '#12354A';
      for (let x = 0; x < c.width; x += 26) c.fillRect(x, 0, 1, c.height);
      for (let y = 0; y < c.height; y += 26) c.fillRect(0, y, c.width, 1);
    }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const line of view.lines) if (line.probability === 0) this.arrow(line);
    for (const line of view.lines) if (line.probability !== 0) this.arrow(line);
    for (const label of view.labels) {
      const color = label.unknown ? UNKNOWN : GOLD;
      c.strokeStyle = color;
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(label.anchorX, label.anchorY);
      c.lineTo(label.x, label.y);
      c.stroke();
      c.fillStyle = INK;
      c.fillRect(label.x - label.width / 2, label.y - 8, label.width, 16);
      c.strokeRect(label.x - label.width / 2, label.y - 8, label.width, 16);
      c.fillStyle = color;
      c.font = 'bold 10px sans-serif';
      c.fillText(label.text, label.x, label.y + 0.5);
    }
    for (const node of view.nodes) this.marker(node);
  }

  build() {
    Column() {
      Canvas(this.ctx)
        .width('100%').aspectRatio(5 / 3)
        .onReady(() => { this.ready = true; this.draw(); })
        .onAreaChange(() => { this.draw(); })
        .onClick((event: ClickEvent) => {
          const id = nearestNode(this.points, event.x, event.y);
          if (id) this.onSelect(id);
        })
      Row({ space: 10 }) {
        Text('● 必经').fontSize(11).fontColor(AQUA)
        Text('◆ 可选').fontSize(11).fontColor(GOLD)
        Text('● 首领').fontSize(11).fontColor('#FF907B')
        Text('? 未知').fontSize(11).fontColor(UNKNOWN)
        Blank()
        if (this.backdrop) {
          Text(this.showImage ? '隐藏底图' : '显示底图').fontColor('#9EE9FF').fontSize(12)
            .height(32).onClick(() => { this.showImage = !this.showImage; })
        } else {
          Text('示意图').fontColor('#ADC7D5').fontSize(11)
        }
      }.width('100%').height(34).padding({ left: 10, right: 10 }).backgroundColor('#0B2436')
    }.width('100%').borderRadius(12).clip(true)
  }
}
