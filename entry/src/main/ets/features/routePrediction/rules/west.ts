import { RouteFleet } from '../fleet';
import { Decision, first, go, scout, split, three, unknown } from '../decision';

export function west(key: string, f: RouteFleet, path: string[]): Decision | undefined {
  const d = f.escorts;
  const big = f.capital;
  switch (key) {
    case '4-1/1':
    case '4-5/1': return split('A', 50, 'C', '起点等概率分岔');
    case '4-1/C':
      if (big >= 5) return go('E', '大型舰至少 5 艘');
      if (big <= 2) return go('F', '大型舰不超过 2 艘');
      return split('E', big === 4 ? 70 : 50, 'F', '大型舰 ' + big + ' 艘');
    case '4-1/D':
      if (big >= 5) return go('H', '大型舰至少 5 艘');
      if (f.SS) return split('G', 30, 'H', '含潜水系');
      if (big === 4) return go('G', '大型舰 4 艘');
      if (!big) return go(d >= 2 ? 'H' : 'G', '无大型舰，护卫 ' + d + ' 艘');
      if (d >= 4) return go('H', '至少 4 艘护卫');
      if (d !== 2 || !f.CL) return go('G', '未满足双护卫与轻巡条件');
      if (f.heavy && f.heavy + f.CL + f.CT === 3) return go('H', '双护卫与 3 艘巡洋舰');
      return split('G', 50, 'H', '双护卫与轻巡');
    case '4-1/F':
      return go(!big && (d === 6 || (f.CL && d >= 4)) ? 'H' : 'D', '按大型舰、轻巡与护卫判断');
    case '4-1/H':
      if (f.SS || big >= 5) return go('I', '含潜水系或大型舰至少 5 艘');
      if (d >= 2 && big <= 1) return go('J', '双护卫且大型舰不超过 1 艘');
      return unknown('其余编成，比例未明', 'I', 'J');

    case '4-2/1':
      return split('A', [9.96, 17.2, 57.72, 71.69, 86.06, 91.44, 91.14][d], 'B', '驱逐与海防共 ' + d + ' 艘');
    case '4-2/A':
      if (d <= 1) return go('E', '护卫不足 2 艘');
      if (f.SS) return unknown('含潜水系', 'C', 'E');
      if (d >= 4 || (f.CL && d >= 3)) return go('C', '满足护卫条件');
      return split('C', f.CL ? 85 : 60, 'E', f.CL ? '含轻巡' : '无轻巡');
    case '4-2/C':
      if (d <= 1 || big >= 4) return go('G', '护卫不足或大型舰至少 4 艘');
      if (big === 3) return split('G', f.CL ? 65 : 85, 'L', '大型舰 3 艘');
      return f.CL || d >= 4 ? go('L', '含轻巡或护卫至少 4 艘') : split('G', 65, 'L', '其余编成');
    case '4-2/D':
      if (f.CL + d >= 4 || (big <= 2 && d >= 2)) return go('C', '满足轻型护卫条件');
      if (big === 6) return go('H', '全大型舰');
      return split('C', big <= 2 ? 40 : d >= 2 ? 50 : 15, 'H', '按大型舰和护卫数量判定');
    case '4-2/G':
      if (d >= 3 || (d === 2 && (f.CL + f.CAV + f.AV || f.battleships === 4))) return go('L', '满足护卫条件');
      if (d === 2) return split('L', 65, 'F', '双护卫');
      if (big >= 5) return unknown('大型舰至少 5 艘，倾向 I', 'L', 'I');
      return first('L', big >= 3 ? null : big === 2 ? 60 : null,
        f.SS ? split('F', 80, 'I', '潜艇') : go('F', '余量'), '护卫不足，按大型舰数判定');
    case '4-2/H':
      if (f.DD >= 2) return go('G', '驱逐至少 2 艘');
      return split('G', d >= 2 ? 80 : big >= 5 ? 20 : 50, 'K', '按护卫与大型舰数量判定');

    case '4-3/1':
      if (f.CV) return go('C', '含正规空母系');
      if ((d >= 4 && (f.fast || !big)) || (d >= 3 && f.CL)) return go('D', '满足护卫带路条件');
      if ((d === 2 && f.CL) || (d >= 2 && f.AO)) return go('A', '护卫搭配轻巡或补给舰');
      return split('A', 35, 'C', '其余编成');
    case '4-3/A':
      if (f.AV + f.AO + f.BBV) return go('B', '含水母、补给舰或航战');
      if (d >= 2 && f.CA >= 2) return go('D', '双护卫与双重巡');
      return f.CVL ? go('B', '含轻母') : unknown('其余编成', 'B', 'D');
    case '4-3/B':
      if (big >= 3 || d <= 1) return go('E', '大型舰过多或护卫不足');
      return f.fast ? go('G', '全队高速以上') : split('E', 65, 'G', '含低速舰');
    case '4-3/C':
      if (big >= 4 || f.SS === f.size) return go('F', '大型舰至少 4 艘或全潜艇');
      if (d >= 2 && f.CL === 1 && !f.SS) return go('D', '轻巡 1 艘、双护卫且无潜艇');
      return split('D', d <= 1 ? 5 : f.CL >= 2 ? 35 : 17.5, 'F', '按护卫和轻巡数量判定');
    case '4-3/F':
      if (f.SS || !f.DD || !f.carriers) return go('K', '含潜艇、无驱逐或无空母系');
      return split('H', (big >= 3 ? 50 : 100) * (d <= 1 ? 0.35 : 1) * (f.fast ? 1 : 0.35), 'K',
        '按大型舰、护卫与航速依次判定');
    case '4-3/G': return f.CVL ? split('H', 65, 'I', '含轻母') : go('J', '无轻母');
    case '4-3/H':
      return split('I', (f.carriers === 2 ? 30 : 100) * (d >= 2 ? 0.3 : 1), 'N', '双空母和双护卫分别判定');
    case '4-3/K':
      if (d <= 1 || f.carriers >= 3 || !f.carriers || f.SS) return go('L', '不满足护卫与空母带路条件');
      return split('L', 60, 'N', '其余编成');
    case '4-3/L':
      if (!f.CL && !d || big >= 5 || !f.carriers) return go('M', '轻型护卫或空母条件不满足');
      if (f.SS) return unknown('含潜艇', 'M', 'N');
      if (f.CA >= 2 || big <= 2) return go('N', '双重巡或大型舰不超过 2 艘');
      return split('M', big === 3 ? 35 : 50, 'N', '大型舰 ' + big + ' 艘');

    case '4-4/1': return d >= 2 ? go('A', '驱逐与海防至少 2 艘') : split('A', 50, 'B', '护卫不足 2 艘');
    case '4-4/B': return big >= 4 ? go('A', '大型舰至少 4 艘') : unknown('倾向 D，比例未明', 'D', 'F');
    case '4-4/E':
      if (f.battleships + f.CV >= 4) return go('G', '战舰系与正规空母系至少 4 艘');
      if (d >= 2) {
        if (f.CL + f.heavy) return go('I', '双护卫搭配轻巡或重巡系');
        if (f.DE >= 3 || (f.DE === 2 && f.AO + f.AS)) return go('C', '海防舰带路');
        return split('G', big >= 4 ? 80 : 35, 'I', '按大型舰数量判定');
      }
      return f.SS >= 5 ? go('G', '潜艇至少 5 艘') : unknown('护卫不足 2 艘', 'I', 'G');
    case '4-4/F': return go(big >= 3 ? 'H' : 'I', '按大型舰数量推测，待验证');
    case '4-4/G': return three('C', 25, 'I', 50, 'J', '随机分歧');
    case '4-4/I':
      if (d >= 2 && (f.CV === 2 || f.heavy === 2 || (!f.CV && f.CL))) return go('K', '满足双护卫带路条件');
      return split('H', d >= 2 ? 25 : 50, 'K', '按护卫数量判定');

    case '4-5/E':
      return go(f.plus || f.AO || big >= 3 || (f.CL && d >= 2) ? 'M' : 'K', '按航速与舰队组成判断');
    case '4-5/G':
      if (f.plus) return go('H', '高速+ 以上');
      if (big >= 4) return go('D', '大型舰至少 4 艘');
      return d >= 2 ? go('H', '护卫至少 2 艘') : unknown('其余编成', 'D', 'H');
    case '4-5/H':
      if (f.plus && big <= 4) return go('T', '高速+ 以上且大型舰不超过 4 艘');
      if (f.CL && d >= 3) return go('T', '轻巡与至少 3 艘护卫');
      if (f.CL && d === 2) return path.includes('F') ? go('T', '双护卫且经过 F，去 T') : go('K', '双护卫未经过 F，去 K');
      return go('K', '不满足直达条件');
    case '4-5/K': {
      if (f.battleships + f.CV >= 4 || big >= 5) return go('M', '大型舰过多');
      if (path.includes('E') && d <= 1) return go('M', '经过 E 且护卫不足');
      const check = scout(f.adjusted, 2, 60, 70, 'L', 'T');
      return path.includes('E') || f.SS ? first('M', null, check, '经过 E 或含潜水系') : check;
    }
    case '4-5/M':
      if (f.fastest) return go('N', '全队最速');
      if (f.DD <= 1 || !f.fast) return go('R', '驱逐不足或含低速舰');
      return go(f.plus || f.battleships + f.CV <= 1 ? 'N' : 'R', '按航速和大型舰数量判定');
    case '4-5/O':
      return !f.fast && f.CAV <= 1 ? go('N', '低速且航巡不超过 1 艘') : unknown('重型编成倾向 N', 'N', 'T');
    case '4-5/Q': return scout(f.adjusted, 2, 50, 60, 'P', big >= 5 || !f.DD ? 'O' : 'N');
    case '4-5/R':
      return go(f.plus || (f.fast && f.DD >= 2 && f.CAV + f.CL + f.AV) ? 'N' : 'S', '按航速、驱逐与辅助舰判断');
  }
  return undefined;
}
