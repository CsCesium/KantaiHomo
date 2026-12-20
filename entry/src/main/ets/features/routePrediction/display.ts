import type { RouteMap } from './model';
import type { MapGaugeSnapshot } from '../state/type';

const TYPES: Record<number, string> = {
  0: '起点', 2: '资源点', 3: '漩涡', 4: '战斗点', 5: '首领战', 6: '运输点', 7: '航空战',
  8: '终点', 9: '航空资源点', 10: '空袭战', 11: '夜战', 90: '无战斗', 91: '能动分歧',
};

export function nodeType(type: number): string {
  return TYPES[type] ?? '未知节点';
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
