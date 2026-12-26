import { RouteFleet } from '../fleet';
import { Decision, scoutBranch, first, go, scout, split, unknown } from '../decision';

export function north(key: string, f: RouteFleet): Decision | undefined {
  const d = f.escorts;
  const big = f.capital;
  const support = f.AV + f.AO + f.AS;
  const raiders = f.CL === 1 && f.DD === 4 && big === 1;
  switch (key) {
    case '3-1/C': {
      if (d <= 1) return go('D', '护卫不足 2 艘');
      const rest = big >= 3 ? go('D', '大型舰') :
        !support || d === 2 ? go('F', '护卫编成') : split('B', 50, 'F', '辅助舰');
      return f.BBV + support + f.CL >= 3 ? first('B', 50, rest, '航战与辅助舰、轻巡') : rest;
    }
    case '3-1/D':
      if (big >= 5 || f.SS === 6) return go('E', '大型舰至少 5 艘或全潜艇 6 艘');
      return f.AS && f.SS === 5 ? go('G', '潜水母舰与 5 潜艇') : go('F', '其余编成');

    case '3-2/1':
      return go(big || f.DD === 6 || (f.CL === 1 && f.DD >= 4) ? 'C' : 'A', '按大型舰及轻巡驱逐编成判断');
    case '3-2/C':
      if (f.DD <= 3 || f.battleships + f.CV >= 2) return go('A', '驱逐不足 4 艘或大型舰过多');
      if (f.SS) return unknown('含潜水系', 'A', 'G');
      if (!f.fast || f.CL + f.DD + f.AO <= 5) return go('G', '低速或轻巡、驱逐与补给舰不足 6 艘');
      if (!f.equipmentReady && (f.plus || f.AO)) return unknown('航线装备资料不可用', 'E', 'G');
      if (!f.radar) return go('G', '无电探（社区规则与部分样本有差异）');
      if (f.fastest && f.radar >= 4) return go('E', '最速且至少 4 艘装备电探');
      if (f.plus) return split('E', 40, 'G', '高速+ 以上且装备电探');
      return f.AO ? split('E', 45, 'G', '含补给舰') : go('G', '高速舰队');
    case '3-2/E': return f.plus ? go('F', '高速+ 以上') : split('D', 17, 'F', '高速或以下');
    case '3-2/G':
      if (f.CV || f.battleships + f.CVL >= 2) return go('J', '含正规空母系或大型舰过多');
      if (f.SS) return unknown('含潜水系', 'H', 'J');
      if (!f.equipmentReady && f.fast && f.DD + f.CL + f.AO > 5) return unknown('航线装备资料不可用', 'H', 'F');
      if (f.DD + f.CL + f.AO <= 5 || !f.fast || !f.radar) return go('H', '编成、航速或电探条件不足');
      if (f.plus) return go('F', '高速+ 以上且装备电探');
      return split('H', f.AO ? 45 : f.CL ? 65 : 55, 'F', '高速且装备电探，按补给舰和轻巡判定');
    case '3-2/H':
      return go(f.DD + f.CL + f.AO <= 5 ? 'I' : 'F', '按驱逐、轻巡和补给舰数量判断');

    case '3-3/A': return go(f.CV || big >= 4 || raiders ? 'C' : 'B', '按正规空母和大型舰编成判断');
    case '3-3/B':
      if (f.SS) return unknown('含潜水系', 'D', 'F');
      if (big <= 1 || (big === 2 && d >= 2)) return go('F', '满足大型舰上限');
      return split('D', 50, 'F', '其余编成');
    case '3-3/C':
      if (d <= 1 || f.CV >= 2 || big >= 3) return go('E', '护卫不足或大型舰过多');
      return go(big === 2 || raiders ? 'G' : 'E', '按大型舰及护卫组合判断');
    case '3-3/F':
      if (f.DD <= 1 || f.battleships >= 3) return go('G', '驱逐不足或战舰系至少 3 艘');
      if (f.SS) return unknown('含潜水系', 'J', 'H');
      return f.CL + f.CAV + f.AV ? go('J', '含轻巡、航巡或水母') : split('J', 50, 'H', '其余编成');
    case '3-3/G':
      if (f.SS) return unknown('含潜水系', 'I', 'M');
      if (big <= 3) return go('M', '战舰系与空母系不超过 3 艘');
      return split('I', big === 4 ? 50 : big === 5 ? 65 : 85, 'M', '战舰系与空母系共 ' + big + ' 艘');
    case '3-3/J':
      return go(f.DD >= 5 || (f.CL === 1 && f.DD === 4) ? 'M' : 'K', '按驱逐和轻巡编成判断');
    case '3-3/K':
      if (big <= 1) return go('M', '大型舰不超过 1 艘');
      if (big >= 4) return unknown('大型舰过多，未见比例', 'L', 'M');
      return split('L', big === 2 ? 25 : 50, 'M', '大型舰 ' + big + ' 艘');

    case '3-4/1':
      if (!f.CL && !d || big >= 3) return go('A', '无轻型护卫或大型舰至少 3 艘');
      if (f.SS || big === 2) return split('A', 35, 'B', '含潜水系或 2 艘大型舰');
      if (big) return go('B', '大型舰 1 艘');
      return f.DD >= 3 ? go('D', '驱逐至少 3 艘') : split('B', 65, 'D', '其余编成');
    case '3-4/C':
      if (!f.CL && !d || f.CV >= 3 || big >= 5) return go('B', '无轻型护卫或大型舰过多');
      if (big === 2) return go('F', '大型舰 2 艘');
      if (f.AV + f.AO) return go('E', '含水母或补给舰');
      return f.AS ? unknown('含潜水母舰', 'E', 'F') : go('F', '其余编成');
    case '3-4/F': {
      if (big + f.heavy >= 5) return go('G', '大型舰与重巡系至少 5 艘');
      let rest = split('G', 15, 'M', '其余编成');
      if (d <= 1) rest = first('G', 35, rest, '护卫不足');
      if (!f.CL) rest = first('G', 35, rest, '无轻巡');
      if (f.battleships + f.CV > 2 || !f.CL || d <= 1) return rest;
      return f.plus ? go('J', '高速+ 轻巡护卫队') : first('J', 47, rest, '轻巡与双护卫');
    }
    case '3-4/H':
      if (f.CV || f.battleships + f.CVL >= 2 || f.DD <= 2 || f.CL + f.DD <= 3) return go('G', '未满足轻型编成');
      if (f.CL + f.DD >= 5) return go('L', '轻巡与驱逐至少 5 艘');
      return f.CL ? split('G', 35, 'L', '含轻巡') : go('G', '无轻巡');
    case '3-4/L':
      if (f.DD + f.CL + f.heavy === 6) return go('J', '驱逐、轻巡与重巡系共 6 艘');
      return big ? unknown('含大型舰', 'N', 'O') : go('N', '无大型舰');
    case '3-4/M':
      return f.CL && f.DD ? go('P', '含轻巡与驱逐') : split('K', 35, 'P', '缺少轻巡或驱逐');

    case '3-5/1':
      if (f.carriers || f.battleships >= 2 || f.battleships + f.heavy >= 3 || f.SS >= 3 || f.CLT) {
        return go('B', '含空母系、雷巡或超过轻型编成上限');
      }
      return f.DD >= 5 ? go('F', '驱逐至少 5 艘') : split('B', f.DD === 4 ? 25 : 50, 'F', '驱逐不足 5 艘');
    case '3-5/B':
      if (big >= 5 || f.carriers >= 4 || f.SS >= 4) return go('A', '大型舰或潜艇过多');
      if (big + f.heavy >= 5 || f.battleships >= 3 || f.carriers >= 2 || f.CLT >= 2) return go('D', '重型编成');
      return go(!f.carriers && f.CL === 1 && f.DD >= 2 ? 'E' : 'C', '按空母及轻巡护卫组合判断');
    case '3-5/F':
      if (big || f.LHA || f.CL + f.CLT >= 4 || f.heavy >= 2) return go('E', '超出轻型编成上限');
      if (f.heavy) return split('E', 25, 'G', '重巡系 1 艘');
      return f.CL <= 2 ? go('G', '轻巡不超过 2 艘') : split('E', 15, 'G', '轻巡 3 艘');
    case '3-5/G': return scoutBranch(key, f, 'I', 'K');
    case '3-5/H':
      if (big >= 4 || (big >= 2 && f.LHA)) return go('J', '大型舰或扬陆舰限制');
      return scout(f.scores, 4, 35, 40, 'J', 'K');
  }
  return undefined;
}
