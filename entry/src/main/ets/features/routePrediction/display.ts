import { routeConfigIndex } from './configIndex';
import type { RouteMap } from './model';
import type { MapGaugeSnapshot } from '../state/type';

export function nodeType(type: number): string {
  return routeConfigIndex?.nodeTypes.get(type)?.name ?? '未知节点';
}

export function nodeIcon(type: number, id: string = ''): string {
  const icon = type === 0 && id === '2' ? routeConfigIndex?.secondStartIcon : routeConfigIndex?.nodeTypes.get(type)?.icon;
  return 'icons/node/' + (icon ?? 'unknown') + '.png';
}

export function probabilityText(p: number | null): string {
  if (p === null) return '未知';
  if (p > 0 && p < 0.00005) return '<0.01%';
  if (p < 1 - 1e-9 && p > 0.99995) return '>99.99%';
  return String(Math.round(p * 10000) / 100) + '%';
}

export function fleetNames(ships: number[], names: Record<string, string>): string {
  const labels: string[] = [];
  for (let i = 0; i < ships.length;) {
    const id = ships[i];
    let count = 1;
    while (ships[i + count] === id) count++;
    const name = names[String(id)] || '#' + id;
    labels.push(count === 1 ? name : name + ' ×' + count);
    i += count;
  }
  return labels.join('、');
}

export function stageFor(map: RouteMap, gauge?: MapGaugeSnapshot): number {
  if (gauge?.cleared) return map.breakpoints.length + 1;
  const phase = Math.max(1, gauge?.gaugeNum ?? 1);
  // 5-6 has an extra map unlock between the first and second gauges.
  return Math.min(map.breakpoints.length + 1, map.id === '5-6' && phase > 1 ? phase + 1 : phase);
}
