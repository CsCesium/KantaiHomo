import type { RouteMap } from './model';
import type { MapGaugeSnapshot } from '../state/type';

interface NodeStyle {
  name: string;
  icon: string;
}

const TYPES: Record<number, NodeStyle> = {
  0: { name: '起点', icon: 'start_1' },
  1: { name: '无战斗', icon: 'empty' },
  2: { name: '资源点', icon: 'resource' },
  3: { name: '漩涡', icon: 'vortex' },
  4: { name: '战斗点', icon: 'battle' },
  5: { name: '首领战', icon: 'boss' },
  6: { name: '运输点', icon: 'landing' },
  7: { name: '航空战', icon: 'air_battle' },
  8: { name: '终点', icon: 'port' },
  9: { name: '航空资源点', icon: 'resource' },
  10: { name: '空袭战', icon: 'air_strike' },
  11: { name: '夜战', icon: 'night' },
  12: { name: '夜转昼战', icon: 'night_to_day' },
  13: { name: '远程炮击', icon: 'map_main_17' },
  14: { name: '泊地修理', icon: 'empty' },
  15: { name: '潜水空袭', icon: 'map_main_18' },
  90: { name: '无战斗', icon: 'empty' },
  91: { name: '能动分歧', icon: 'empty' },
};

export function nodeType(type: number): string {
  return TYPES[type]?.name ?? '未知节点';
}

export function nodeIcon(type: number, id: string = ''): string {
  const icon = type === 0 && id === '2' ? 'start_2' : TYPES[type]?.icon ?? 'unknown';
  return 'icons/node/' + icon + '.png';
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
