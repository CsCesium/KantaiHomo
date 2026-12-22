import type { Prediction, PredictedNode } from './model';
import { nodeIcon, probabilityText } from './display';

export interface ChartNode {
  id: string;
  icon: string;
  x: number;
  y: number;
  radius: number;
  idX: number;
  idY: number;
  model: PredictedNode;
}

export interface ChartLine {
  from: ChartNode;
  to: ChartNode;
  probability: number | null;
}

export interface ChartLabel {
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  text: string;
  width: number;
  unknown: boolean;
}

export interface RouteChartLayout {
  nodes: ChartNode[];
  lines: ChartLine[];
  labels: ChartLabel[];
}

function idHalfWidth(id: string): number {
  return id.length > 1 ? 8 : 5;
}

export function nearestNode(nodes: ChartNode[], x: number, y: number): string {
  let nearest = '';
  let distance = 24;
  for (const node of nodes) {
    if (Math.abs(node.idX - x) < idHalfWidth(node.id) && Math.abs(node.idY - y) < 7) return node.id;
    const delta = Math.hypot(node.x - x, node.y - y);
    if (delta < distance) {
      nearest = node.id;
      distance = delta;
    }
  }
  return nearest;
}

// Place IDs beside the artwork, keeping the existing node centres for hit testing.
function placeIds(nodes: ChartNode[], labels: ChartLabel[], lines: ChartLine[], width: number): void {
  const placed: ChartNode[] = [];
  for (const n of nodes) {
    const half = idHalfWidth(n.id);
    // Try the four corners and sides first, then the gaps between them.
    for (const angle of [-2, -6, 2, 6, -4, 4, 0, 8, -3, -5, 3, 5, -1, -7, 1, 7]) {
      const x = n.x + Math.cos(angle * Math.PI / 8) * (n.radius + half);
      const y = n.y + Math.sin(angle * Math.PI / 8) * (n.radius + 6);
      if (x < half + 1 || x > width - half - 1 || y < 7 || y > width * 0.6 - 7) continue;
      if (nodes.some(o => o !== n && Math.hypot(Math.max(0, Math.abs(o.x - x) - half),
        Math.max(0, Math.abs(o.y - y) - 6)) < o.radius)) continue;
      if (labels.some(l => Math.abs(l.x - x) < l.width / 2 + half + 1 && Math.abs(l.y - y) < 16)) continue;
      if (placed.some(o => Math.abs(o.idX - x) < half + idHalfWidth(o.id) + 2 && Math.abs(o.idY - y) < 14)) continue;
      // Prefer a clear side, but allow text over a line on crowded maps.
      n.idX = x;
      n.idY = y;
      if (!lines.some(l => {
        const dx = l.to.x - l.from.x;
        const dy = l.to.y - l.from.y;
        const t = ((x - l.from.x) * dx + (y - l.from.y) * dy) / (dx * dx + dy * dy);
        return t > 0 && t < 1 && Math.hypot(x - l.from.x - t * dx, y - l.from.y - t * dy) < half + 2;
      })) break;
    }
    placed.push(n);
  }
}

// Map coordinates are in the game's 1200 × 720 space. Draw and hit-test
// using the same projection, including on narrow portrait screens.
export function chartLayout(result: Prediction, width: number): RouteChartLayout {
  const nodes: ChartNode[] = result.nodes.map(model => {
    const x = model.x * width / 1200;
    const y = model.y * width / 1200;
    return { id: model.id, model, icon: nodeIcon(model.type, model.id), x, y, idX: x, idY: y,
      radius: Math.min(14, Math.max(9, width / 38)) };
  });
  const lines: ChartLine[] = [];
  const labels: ChartLabel[] = [];
  for (const n of nodes) {
    for (const other of nodes) {
      if (n !== other) n.radius = Math.min(n.radius, Math.hypot(n.x - other.x, n.y - other.y) / 2 - 0.5);
    }
    for (const edge of result.edges) {
      if (edge.from !== n.id) continue;
      const to = nodes.find(item => item.id === edge.to);
      if (to) lines.push({ from: n, to, probability: edge.probability });
    }
  }

  // Only annotate actual forks. Keep the label on the line if it fits,
  // otherwise fan out around the midpoint and draw a short leader to it.
  for (const line of lines) {
    if (line.probability === 0 || !lines.some(l => l !== line && l.from === line.from && l.probability !== 0)) continue;
    const text = line.probability === null ? '?' : probabilityText(line.probability);
    const w = text.length * 6 + 8;
    const dx = line.to.x - line.from.x;
    const dy = line.to.y - line.from.y;
    const angle = Math.atan2(dy, dx);
    const anchorX = (line.from.x + line.to.x) / 2;
    const anchorY = (line.from.y + line.to.y) / 2;
    let backup: ChartLabel | undefined;
    search: for (let r = 0; r < width; r += 9) {
      // Prefer the normal to the segment. If the line is very short, either
      // side can be full of other nodes (notably 2-4), so allow diagonal shifts.
      const steps = r === 0 ? 1 : 16;
      for (let step = 0; step < steps; step++) {
        const theta = angle + Math.PI / 2 + (step % 2) * Math.PI + Math.floor(step / 2) * Math.PI / 8;
        const x = anchorX + r * Math.cos(theta);
        const y = anchorY + r * Math.sin(theta);
        if (x < w / 2 + 1 || x > width - w / 2 - 1 || y < 9 || y > width * 0.6 - 9) continue;
        if (nodes.some(n => Math.abs(n.x - x) <= n.radius + w / 2 + 2 && Math.abs(n.y - y) <= n.radius + 10)) continue;
        if (labels.some(l => Math.abs(l.x - x) <= (l.width + w) / 2 + 2 && Math.abs(l.y - y) <= 19)) continue;
        const candidate: ChartLabel = { x, y, anchorX, anchorY, width: w, text, unknown: line.probability === null };
        if (!backup) backup = candidate;
        // Do not draw a leader through another point if a nearby clear side exists.
        if (r > 0 && nodes.some(n => {
          const t = ((n.x - anchorX) * (x - anchorX) + (n.y - anchorY) * (y - anchorY)) / (r * r);
          return t > 0 && t < 1 && Math.hypot(n.x - anchorX - t * (x - anchorX),
            n.y - anchorY - t * (y - anchorY)) < n.radius;
        })) continue;
        backup = candidate;
        break search;
      }
      if (backup && r >= 54) break;
    }
    if (backup) labels.push(backup);
  }
  placeIds(nodes, labels, lines, width);
  return { nodes, lines, labels };
}
