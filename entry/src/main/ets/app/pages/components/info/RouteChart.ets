import image from '@ohos.multimedia.image';
import { mapBackground } from '../../../../features/routePrediction/background';
import { ChartLine, ChartNode, chartLayout, nearestNode } from '../../../../features/routePrediction/chart';
import { nodeIcon } from '../../../../features/routePrediction/display';
import { Prediction, RouteMap } from '../../../../features/routePrediction/model';

const AQUA = '#68F1D3';
const GOLD = '#FFD37A';
const UNKNOWN = '#D5B8FF';
const INK = '#081E30';

interface MarkerIcon {
  pixels: image.PixelMap;
  aspect: number;
}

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
  private icons: Map<string, MarkerIcon | undefined> = new Map();
  private ready: boolean = false;

  aboutToAppear(): void {
    this.loadMap();
  }

  aboutToDisappear(): void {
    this.request++;
    this.ready = false;
    for (const icon of this.icons.values()) void icon?.pixels.release();
    this.icons = new Map();
    void this.backdrop?.release();
    this.backdrop = undefined;
  }

  private async loadIcon(file: string): Promise<void> {
    const icons = this.icons;
    icons.set(file, undefined);
    let source: image.ImageSource | undefined;
    try {
      const manager = this.getUIContext().getHostContext()?.resourceManager;
      if (!manager) return;
      const bytes = await manager.getRawFileContent(file);
      if (icons !== this.icons) return;
      source = image.createImageSource(bytes.buffer);
      const size = source.getImageInfoSync().size;
      const pixels = await source.createPixelMap();
      if (icons === this.icons) icons.set(file, { pixels, aspect: size.width / size.height });
      else void pixels.release();
    } catch (_e) {
      // Keep the marker and ID visible if a bundled icon cannot be decoded.
    } finally {
      void source?.release();
    }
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

  private marker(n: ChartNode, hasRoute: boolean): void {
    const c = this.ctx;
    const chosen = this.selected === n.id;
    const p = n.model.probability;
    const manual = n.model.type === 91;
    const active = p !== 0;
    const color = manual ? GOLD : !active ? '#7095A8' : p === null ? UNKNOWN : p >= 0.999999 ? AQUA : GOLD;
    const icon = this.icons.get(n.icon);
    c.beginPath();
    if (manual) {
      const r = n.radius + 1;
      c.moveTo(n.x, n.y - r);
      c.lineTo(n.x + r, n.y);
      c.lineTo(n.x, n.y + r);
      c.lineTo(n.x - r, n.y);
      c.closePath();
    } else {
      c.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
    }
    c.fillStyle = INK;
    c.fill();
    c.lineWidth = active || manual ? 1.8 : 1;
    c.strokeStyle = color;
    c.stroke();
    if (icon) {
      const size = manual ? n.radius * 1.25 : (n.radius - 1) * 2;
      const w = size * Math.min(1, icon.aspect);
      const h = size / Math.max(1, icon.aspect);
      c.globalAlpha = hasRoute && !active && !chosen ? 0.55 : 1;
      c.drawImage(icon.pixels, n.x - w / 2, n.y - h / 2, w, h);
      c.globalAlpha = 1;
    }
    if (chosen) {
      c.strokeStyle = '#FFFFFF';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(n.x, n.y, n.radius + 3, 0, Math.PI * 2);
      c.stroke();
    }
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
    const pending: Promise<void>[] = [];
    for (const node of view.nodes) {
      if (!this.icons.has(node.icon)) pending.push(this.loadIcon(node.icon));
      this.marker(node, this.prediction.paths.length > 0);
    }
    if (pending.length > 0) void Promise.all(pending).then(() => this.draw());
    c.save();
    c.lineWidth = 3;
    c.lineJoin = 'round';
    c.strokeStyle = INK;
    for (const n of view.nodes) {
      c.fillStyle = this.selected === n.id || n.model.probability !== 0 ? '#FFFFFF' : '#C3D9E6';
      c.font = n.id.length > 1 ? 'bold 10px sans-serif' : 'bold 12px sans-serif';
      c.strokeText(n.id, n.idX, n.idY);
      c.fillText(n.id, n.idX, n.idY);
    }
    c.restore();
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
        Text('○ 必经').fontSize(11).fontColor(AQUA)
        Text('◇ 可选').fontSize(11).fontColor(GOLD)
        Row({ space: 3 }) {
          Image($rawfile(nodeIcon(5))).width(14).height(14).objectFit(ImageFit.Contain)
          Text('首领').fontSize(11).fontColor('#FF907B')
        }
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
