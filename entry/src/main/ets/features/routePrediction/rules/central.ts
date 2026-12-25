import { RouteFleet } from '../fleet';
import { Decision, branchScore, scoutBranch, first, go, scout, split, unknown } from '../decision';

export function central(key: string, f: RouteFleet): Decision | undefined {
  const big = f.capital;
  const light = f.CL + f.DD;
  const pair = f.has('長門改二') && f.has('陸奥改二');
  switch (key) {
    case '6-1/1':
      if (big + f.heavy >= 3 || f.battleships >= 2) return go('B', '大型舰或重巡系过多');
      if (f.SS >= 3 && (f.SS === f.size || (f.AS === 1 && f.SS + 1 === f.size))) return go('A', '潜艇主力编成');
      if (f.AS === 1 && ((f.SS === 3 && f.DD === 2) || (f.SS === 4 && light === 1))) return go('A', '潜水母舰护卫编成');
      return go(light ? 'C' : 'B', '按有无轻巡与驱逐判断');
    case '6-1/A': return go(f.AS ? 'F' : 'D', f.AS ? '含潜水母舰' : '无潜水母舰');
    case '6-1/G': {
      if (f.SS <= 2 || big + f.heavy >= 2) return go('I', '潜艇不足或重型舰过多');
      const rest = scoutBranch(key, f, 'I', 'H');
      return f.AS ? rest : first('I', 15, rest, '无潜水母舰');
    }
    case '6-1/H': {
      if (f.AS) return scoutBranch(key, f, 'E', 'K');
      const result = branchScore(key, f);
      if (!result || result.rule.withoutTenderHigh === undefined) return unknown('索敌分歧资料不可用', 'E', 'J', 'K');
      const rule = result.rule;
      const label = '索敌 ×' + rule.coefficient;
      if (result.score < rule.low) return go('E', label + ' 不足 ' + rule.low);
      if (result.score < rule.high) {
        return unknown('无潜水母舰，' + label + ' 在 ' + rule.low + ' 至不足 ' + rule.high, 'E', 'J', 'K');
      }
      return scout(result.scores, rule.coefficient, rule.high, result.rule.withoutTenderHigh, 'J', 'K');
    }

    case '6-2/1':
      if (light >= 4) return go('B', '轻巡与驱逐至少 4 艘');
      if (f.BBV + f.CAV + f.AV + f.LHA >= 2) return go('C', '航空舰或扬陆舰带路');
      if (big >= 5) return go('B', '大型舰至少 5 艘');
      return big === 4 ? split('B', 65, 'C', '大型舰 4 艘') : go('C', '大型舰不超过 3 艘');
    case '6-2/B':
      if (light >= 5) return go('D', '轻巡与驱逐至少 5 艘');
      return f.carriers >= 3 || f.battleships ? go('C', '含战舰系或至少 3 艘空母系') : split('C', 70, 'D', '其余编成');
    case '6-2/C':
      if (big >= 5 || big + f.heavy === 6 || big + f.SS === 6) return go('A', '大型舰与重巡系或潜艇过多');
      return go(big >= 3 ? 'D' : 'E', '大型舰 ' + big + ' 艘');
    case '6-2/D':
      return go(big || f.DD <= 2 || light <= 4 ? 'F' : 'H', '按大型舰、驱逐与轻巡判断');
    case '6-2/E':
      if (f.DD <= 1 || f.battleships >= 2 || f.carriers >= 2) return go('F', '驱逐不足或大型舰过多');
      return scout(f.scores, 3, 43, 50, 'I', 'J');
    case '6-2/H': return unknown('索敌 ×3 门槛未确定', 'G', 'K');
    case '6-2/I': return f.SS >= 4 ? go('G', '潜艇至少 4 艘') : scoutBranch(key, f, 'G', 'K');

    case '6-3/E':
      if (f.CL >= 3 || f.AV >= 2) return go('F', '轻巡至少 3 艘或双水母');
      return f.CL <= 1 && f.DD >= 3 ? go('G', '驱逐至少 3 艘且轻巡至多 1 艘') : split('F', 60, 'G', '其余编成');
    case '6-3/H': return scoutBranch(key, f, 'I', 'J');

    case '6-4/':
      if (f.LHA || f.carriers || f.CAV >= 3 || f.DD <= 1 || (f.battleships >= 2 && !pair)) {
        return go('2', '右侧出发');
      }
      return go('1', '左侧出发');
    case '6-4/1':
      return go(f.fast && ((f.flagshipCL && f.DD >= 3) || f.DD >= 4) ? 'B' : 'A', '按航速、旗舰与驱逐数量判断');
    case '6-4/A':
      if (f.has('秋津洲')) return go(f.CAV === 1 || f.CL || f.DD >= 3 ? 'D' : 'E', '秋津洲带路');
      if (f.battleships || !f.fast) return go('E', '含战舰系或低速舰');
      return go(f.flagshipCL || f.DD >= 3 ? 'D' : 'E', '按旗舰和驱逐数量判断');
    case '6-4/E':
      if (f.has('秋津洲') || f.has('如月')) return go('D', '秋津洲或如月带路');
      return go(!f.fast || f.CAV === 2 || f.CA >= 2 || !f.CL ? 'G' : 'D', '按航速和巡洋舰判断');
    case '6-4/J':
      if (!f.CL || f.DD <= 1 || (big >= 3 && !pair)) return go('L', '轻型护卫不足或大型舰过多');
      if (f.LHA) return go('N', '含扬陆舰');
      return go(f.carriers <= 1 || f.fast ? 'I' : 'L', '按空母系与航速判断');
    case '6-4/K':
      return go(f.battleships >= 2 || f.battleships + f.heavy >= 3 || f.DD <= 1 ? 'H' : 'J', '按主力舰与驱逐判断');

    case '6-5/':
      return go(f.carriers || f.CLT || f.battleships >= 4 || !f.CL ? '1' : '2', '按空母系、雷巡、战舰与轻巡选起点');
    case '6-5/B': return go(f.battleships >= 3 || f.DD <= 1 ? 'C' : 'F', '按战舰系与驱逐数量判断');
    case '6-5/C': return go(!f.DD || big >= 4 || big + f.heavy >= 5 || f.CLT >= 2 ? 'E' : 'D', '按大型舰及护卫判断');
    case '6-5/E': return go(f.DD && f.CL && f.carriers ? 'H' : 'I', '按有无驱逐、轻巡与空母系判断');
    case '6-5/G': return scoutBranch(key, f, 'K', 'M');
    case '6-5/I':
      if (!f.CL) return go('H', '无轻巡');
      if (f.DD >= 2) return go('J', '驱逐至少 2 艘');
      return go(f.battleships || f.carriers >= 3 || f.carriers + f.heavy >= 5 ? 'H' : 'J', '按大型舰与重巡系判断');
    case '6-5/J': return scout(f.scores, 3, 35, 35, 'L', 'M');
  }
  return undefined;
}
