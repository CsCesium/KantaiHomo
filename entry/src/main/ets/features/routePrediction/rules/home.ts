import { RouteFleet } from '../fleet';
import { Decision, go, scout, split, three, unknown } from '../decision';

export function home(key: string, f: RouteFleet): Decision | undefined {
  const d = f.escorts;
  switch (key) {
    case '1-1/A':
      return split('B', 15 + f.size * 5, 'C', '舰队共 ' + f.size + ' 艘');

    case '1-2/1':
      if (f.size <= 5 && d === 4) return go('A', '不超过 5 艘，驱逐与海防共 4 艘');
      return split('A', 70 - 10 * Math.max(0, f.size - 3), 'B', '舰队共 ' + f.size + ' 艘');
    case '1-2/A':
      if (f.fast) return go('E', '全队高速以上');
      if (d <= 3) return go('D', '含低速舰，驱逐与海防不足 4 艘');
      if (d === 6 || (f.CL + f.CT === 1 && d === 5) || (f.CL === 1 && f.DD === 4)) {
        return go('E', '符合驱逐护卫编成');
      }
      return split('E', 65, 'D', '其余低速编成');

    case '1-3/1':
      if (f.AO || f.AV) return go('A', '含补给舰或水母');
      if (f.carriers) return go('C', '含空母系');
      return split('A', 50, 'C', '随机出发');
    case '1-3/A':
      if (f.AO || f.DE >= 4) return go('D', '补给舰或 4 艘以上海防');
      if (f.AV || d >= 4) return split('D', 80, 'E', '水母或驱逐与海防至少 4 艘');
      if (f.SS) return go('E', '含潜水系');
      return split('D', 50, 'E', '其余编成');
    case '1-3/F':
      if (f.CV || f.BB) return go('H', '含正规空母系或战舰');
      if (f.DD >= 4 || (f.CAV && f.DD >= 2) || (f.CL + f.CT && d >= 4)) return go('J', '满足驱逐带路条件');
      if (f.light && f.DD >= 2 && f.light + f.DD === f.size) return split('H', 25, 'J', '仅轻巡系与驱逐');
      if ((!f.CL && d >= 4) || f.SS) return split('H', 75, 'J', '无轻巡的护卫队或含潜水系');
      return split('H', 50, 'J', '其余编成');
    case '1-3/H':
      if (f.AO) return go('G', '含补给舰');
      if (f.AV || f.CAV) return go('J', '含水母或航巡');
      if (f.CL + f.CT) return f.DD >= 2 ? go('J', '轻巡或练巡搭配至少 2 驱逐') : split('I', 65, 'J', '驱逐不足 2 艘');
      if (f.DD <= 1) return split('I', 75, 'J', '无轻巡或练巡，驱逐不足 2 艘');
      return three('G', 40, 'I', 18, 'J', '无轻巡或练巡，驱逐至少 2 艘');

    case '1-4/1': return split('A', 50, 'B', '随机出发');
    case '1-4/B':
      if (f.carriers >= 3 || f.battleships >= 3 || !d) return go('D', '空母系或战舰系至少 3 艘，或无护卫');
      if (d >= 3) return go('C', '驱逐与海防至少 3 艘');
      return split('C', f.CL ? 80 : 60, 'D', f.CL ? '含轻巡' : '无轻巡');
    case '1-4/D':
      if (f.AS) return go('E', '含潜水母舰');
      if (f.AV) return go('G', '含水母');
      return split('E', 50, 'G', '其余编成');
    case '1-4/F':
      if (d <= 1) return split('H', 50, 'I', '驱逐与海防不足 2 艘');
      if (d >= 4 || f.AV || f.AO || f.AS || f.BBV >= 2) return go('E', '满足护卫或辅助舰带路');
      return split('E', d === 3 ? 80 : 60, 'H', '驱逐与海防共 ' + d + ' 艘');
    case '1-4/J':
      if ((f.CL && f.AV && d >= 2) || f.DD >= 4) return go('L', '满足轻巡水母护卫或 4 驱逐条件');
      return split('L', f.DD >= 2 ? 75 : 65, 'K', '驱逐 ' + f.DD + ' 艘');

    case '1-5/C':
      if (f.DE === f.size) return go('J', '全海防舰');
      if (f.size === 1 || f.size >= 5) return go('B', '单舰或至少 5 艘');
      return unknown('2 至 4 艘混编，比例未明', 'B', 'J');
    case '1-5/D':
      if (f.size === 1) return go('E', '单舰');
      if (f.SS) return go('F', '含潜水系');
      if (f.size >= 5) return split('E', 65, 'F', '至少 5 艘');
      return f.AO || f.DE === f.size ? go('E', '含补给舰或全海防舰') : go('F', '2 至 4 艘混编');
    case '1-5/E': return go(f.size <= 4 && f.DE === f.size ? 'J' : 'C', '按舰数及是否全海防舰判断');
    case '1-5/F':
      if (f.BB + f.FBB + f.CV + f.SS || f.CVL >= 2 || f.CL >= 3) return go('I', '超过反潜编成限制');
      return go('G', '符合反潜编成');
    case '1-5/G': return go(f.size <= 4 ? 'J' : 'H', '舰队共 ' + f.size + ' 艘');

    case '1-6/1':
      if (f.BBV + f.CVL + f.CA || f.CAV >= 2 || d <= 3) return go('C', '含大型舰或驱逐与海防不足 4 艘');
      return go('A', '轻型护卫编成');
    case '1-6/G':
      if (f.CL === 1 && d === 5) return go('F', '轻巡 1 艘，驱逐与海防共 5 艘');
      return split('F', 75, 'K', '其余编成');
    case '1-6/M':
      if (f.BBV + f.CA + Math.max(f.CVL, f.CAV) >= 3 || d <= 2) return go('L', '大型舰过多或护卫不足');
      return scout(f.adjusted, 3, 28, 30, 'L', 'J');
  }
  return undefined;
}
