import { RouteFleet } from '../fleet';
import { Decision, branchScore, first, go, scout, split, three, unknown } from '../decision';

export function islands(key: string, f: RouteFleet): Decision | undefined {
  const d = f.escorts;
  const big = f.capital;
  const fleetCarriers = f.battleships + f.CV;
  const cl = f.CL + f.CT;
  switch (key) {
    case '2-1/C':
    case '2-2/C':
      if (f.carriers >= 3 || f.BBV >= 2 || (f.AO && !f.SS)) return go('B', '空母、航战或补给舰带路');
      if (f.BBV) return split('B', 70, f.AV + f.AS ? 'E' : 'D', '航战 1 艘');
      return f.AV + f.AS ? go('E', '含水母或潜水母舰') : split('D', 50, 'E', '其余编成');
    case '2-1/E':
      if (big >= 5) return go('F', '战舰系与空母系至少 5 艘');
      if (f.size === 6 && big) return go('D', '满编且含战舰系或空母系');
      if (d === f.size && d >= 5) return go('H', '全驱逐与海防，至少 5 艘');
      if (f.CL === 1 && (d === f.size - 1 || (f.fast && f.DD === f.size - 2)) && f.size >= 5) {
        return go('H', '轻巡 1 艘搭配驱逐护卫');
      }
      return f.size === 6 ? go('D', '满编') : split('D', 60, 'F', '不足 6 艘');
    case '2-1/F':
      if (big >= 5) return go('G', '战舰系与空母系至少 5 艘');
      if (f.DD >= 3 || (f.CL && f.DD >= 2)) return go('H', '满足驱逐带路');
      return split('G', 40, 'H', '其余编成');

    case '2-2/E':
      if (big >= 4) return go('G', '战舰系与空母系至少 4 艘');
      if (f.DE >= 2) return go('F', '至少 2 艘海防');
      if (big) return split('G', 10 + 20 * big, 'K', '战舰系与空母系共 ' + big + ' 艘');
      if (d >= 3 && f.AS) return go('F', '潜水母舰与至少 3 艘护卫');
      if (d >= 2 && f.CL && f.fast) return go('K', '高速轻巡护卫队');
      return d >= 2 ? split('F', 30, 'K', '驱逐与海防至少 2 艘') : split('G', 50, 'K', '护卫不足');
    case '2-2/G':
      if (f.carriers || !f.DD) return go('H', '含空母系或无驱逐');
      return split('H', f.battleships >= 3 ? 70 : 30, 'K', '按战舰系数量估算');
    case '2-2/H':
      if (big >= 4) return split('I', 60, 'K', '战舰系与空母系至少 4 艘');
      if (f.carriers + f.AV + f.CAV) return go('K', '含空母系、水母或航巡');
      if (f.SS) return split('I', 70, 'K', '含潜水系');
      if (!d) return unknown('无驱逐与海防', 'I', 'K');
      return d === 1 ? unknown('护卫 1 艘', 'I', 'J', 'K') : unknown('护卫至少 2 艘', 'J', 'K');

    case '2-3/1':
      return f.SS + f.AS === f.size ? go('C', '仅潜水系与潜水母舰') : split('A', 50, 'B', '随机出发');
    case '2-3/C': return split('D', 60, 'F', '随机分歧');
    case '2-3/D':
      if (((f.AV || f.AO) && d >= 2) || (f.AS && f.SS >= 2)) return go('G', '符合辅助舰带路');
      if (f.SS === f.size) return split('F', 35, 'G', '全潜艇');
      return split('F', d <= 1 ? 65 : d >= 4 ? 20 : d === 2 ? 50 : 35, 'G', '驱逐与海防共 ' + d + ' 艘');
    case '2-3/F':
      if (f.carriers + f.AV) return split('J', 89.5, 'G', '含空母系或水母');
      if (f.AS && f.SS >= 2) return split('J', f.CL ? 57.5 : 15, 'G', '潜水母舰与至少 2 艘潜艇');
      return f.CL ? split('J', 82.5, 'G', '含轻巡') : three('H', 35, 'J', 42.25, 'G', '无轻巡');
    case '2-3/G':
      if (f.SS + f.AS === f.size) return split('I', 55, 'K', '仅潜水系与潜水母舰');
      if (f.AS && f.SS >= 2) return split('I', 60, 'K', '潜水母舰与至少 2 艘潜艇');
      if ((f.AV || f.AO) && d >= 2) return split('I', 65, 'K', '水母或补给舰搭配护卫');
      if (f.CL + d <= 1 || d === 0) return go('K', '轻型护卫不足');
      return split('I', d >= 3 ? 45 : 35, 'K', '驱逐与海防共 ' + d + ' 艘');
    case '2-3/J': {
      if (f.SS === f.size) return split('M', 10, 'N', '全潜艇');
      if (big === 6) return go('L', '全战舰与空母');
      if (f.CL && (f.CA === 5 || d >= 4)) return go('N', '轻巡搭配重巡或至少 4 艘护卫');
      let result = f.SS ? split('M', 35, 'L', '潜艇') : go('L', '余量');
      if (f.CL) result = first('N', 50, result, '轻巡');
      if (f.carriers) result = first('N', 65, result, '空母');
      if (f.AV) result = first('N', 65, result, '水母');
      if (f.CAV) result = first('N', 65, result, '航巡');
      if (f.heavy >= 4) result = first('N', 65, result, '重巡系至少 4 艘');
      if (d >= 3) result = first('N', 85, result, '护卫至少 3 艘');
      return big === 5 ? first('L', 85, result, '战舰系与空母系共 5 艘') : result;
    }

    case '2-4/B': {
      if ((f.AO === 1 && f.heavy === 1 && cl === 1 && d === 3) ||
        (cl === 1 && d >= 4 && d + cl + f.heavy === 6) || f.DD === 6) return go('G', '满足轻型编成带路');
      const p = fleetCarriers >= 3 || f.carriers >= 3 ? 100 : f.CV || f.battleships >= 2 ? 70 : f.SS ? 60 : 40;
      return split('C', d === 3 ? p * 0.4 : p, 'G', '按护卫、大型舰和潜艇依次判定');
    }
    case '2-4/C': return f.AO || f.AS ? go('G', '含补给舰或潜水母舰') : split('F', 50, 'G', '其余编成');
    case '2-4/F':
      return split('A', (f.CVL ? 25 : 100) * (f.DD >= 2 ? 0.25 : 1), 'J', '轻母与双驱逐分别判定');
    case '2-4/H':
      return go(f.heavy + cl + f.DD === 6 && f.heavy <= 1 && cl && f.DD >= 4 ? 'L' : 'I', '按巡洋舰与驱逐组成判断');
    case '2-4/I': {
      const p = 60 * (f.CVL ? 0.3 : 1) * (f.CL ? 0.4 : 1);
      return split('E', f.DE >= 2 ? 50 + p * 0.5 : p, 'K', '按海防、轻母及轻巡依次判定');
    }
    case '2-4/J':
      if (big >= 4 || (big <= 2 && !f.CV)) return go('L', '大型舰编成带路');
      return big === 3 || f.CV === 2 ? go('M', '大型舰编成带路') : split('L', 35, 'M', '正规空母系 1 艘');
    case '2-4/K': {
      const support = f.AV + f.AO + f.AS;
      if (f.AO + f.AS >= 2 || (support && f.DE >= 2)) return go('N', '辅助舰带路（部分条件待验证）');
      if (f.DE >= 2) return unknown('海防至少 2 艘', 'N', 'L');
      const p = (d ? 65 : 35) * (big >= 4 ? 0.5 : 1);
      const rest = d >= 2 ? go('L', '双护卫') : split('L', p, 'O', '护卫与大型舰');
      return support ? first('N', 40, rest, '辅助舰') : rest;
    }
    case '2-4/L':
      if (big === 4) return go('M', '战舰系与空母系共 4 艘');
      if (fleetCarriers <= 2 || (f.CL === 1 && f.DD === 2)) return go('P', '符合大型舰上限或轻巡双驱逐');
      return split('M', 60, 'P', '其余编成');

    case '2-5/1':
      if (f.SS >= 4) return go('B', '至少 4 艘潜艇');
      if (f.SS) return unknown('含潜水系', 'B', 'C');
      if (f.size <= 2 || f.carriers || f.AV >= 2) return go('C', '小编成或含空母系、双水母');
      if (f.drums >= 2 || d >= 4 || (f.CL && d >= 3)) return go('B', '运输桶或护卫带路');
      if (!f.equipmentReady) return unknown('航线装备资料不可用', 'B', 'C');
      if (f.battleships) return go('C', '含战舰系');
      if (d === 2 && f.heavy <= 3 && !f.CL) return go('C', '双护卫且无轻巡');
      if (d === 1 && f.CL >= 3) return go('B', '单护卫与至少 3 艘轻巡');
      if (d === 1 && (!f.CL || f.heavy === 2)) return go('C', '单护卫与巡洋舰组合');
      if (!d && f.light - f.CT + f.AV && f.heavy >= 2) return go('C', '无护卫且含巡洋舰或水母');
      return split('B', d ? 80 : 15, 'C', '按护卫数量判定');
    case '2-5/B': return go(f.SS >= 3 ? 'A' : 'F', '潜艇 ' + f.SS + ' 艘');
    case '2-5/C':
      if (f.battleships >= 3 || f.carriers >= 3) return go('D', '战舰系或空母系至少 3 艘');
      if (f.DD >= 2 && (f.CL || f.CAV >= 2)) return go('E', '双驱逐搭配轻巡或双航巡');
      return split('D', 30, 'E', '其余编成');
    case '2-5/E':
      if (f.battleships) return go('G', '含战舰系');
      if (f.CL && f.DD >= 4) return go('I', '轻巡搭配至少 4 驱逐');
      if (f.CV + f.heavy >= 2) return go('G', '正规空母系与重巡系合计至少 2 艘');
      return f.fast && f.CL && f.DD >= 3 ? go('I', '高速轻巡与至少 3 驱逐') : go('G', '其余编成');
    case '2-5/F':
      if (!f.fast) return go('J', '含低速舰');
      if (f.DD >= 3 || (f.CL && f.DD >= 2)) return go('E', '高速驱逐护卫队');
      if (f.battleships >= 3) return go('J', '战舰系至少 3 艘');
      return split('E', f.DD === 2 ? 50 : 35, 'J', '驱逐 ' + f.DD + ' 艘');
    case '2-5/G':
      if ((f.DD >= 4 && big <= 1) || (f.DD === 3 && f.CL && !big)) return go('I', '轻型驱逐护卫队');
      return scout(f.scores, 1, 35, 41, 'K', 'L');
    case '2-5/I': {
      const result = branchScore(key, f);
      if (!result || result.rule.splitAt === undefined) return unknown('索敌分歧资料不可用', 'H', 'O');
      const rule = result.rule;
      const score = result.score;
      if (score < rule.low || score >= rule.high) return scout(result.scores, rule.coefficient, rule.low, rule.high, 'H', 'O');
      return split('O', score < result.rule.splitAt ? 35 : 65, 'H', '索敌 ×' + rule.coefficient + ' 为 ' +
        score.toFixed(2) + '，' + rule.low + ' 至不足 ' + rule.high + ' 随机');
    }
    case '2-5/J': {
      if (f.scores[0] < 42) return go('H', '索敌 ×1 不足 42');
      const rest = f.SS || (f.DE < 3 && f.battleships > 3) ? unknown('潜艇或大型舰编成', 'M', 'O') :
        f.DE >= 3 ? go('M', '海防至少 3 艘（待验证）') : go('O', '编成满足条件');
      return f.scores[0] >= 49 ? rest : first('H', null, rest, '索敌 ×1 在 42 至不足 49');
    }
    case '2-5/L':
      if (f.CL && f.DD >= 2) return go('O', '轻巡与至少 2 驱逐');
      return split('N', big ? 60 : 40, 'O', '按有无战舰系或空母系判定');
  }
  return undefined;
}
