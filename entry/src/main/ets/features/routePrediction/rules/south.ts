import { ShipType } from '../../../domain/models/enums/ship_type';
import { RouteFleet } from '../fleet';
import { Decision, branchScore, scoutBranch, first, go, scout, split, unknown } from '../decision';

export function south(key: string, f: RouteFleet, path: string[], stage: number): Decision | undefined {
  const big = f.capital;
  const large = f.battleships + f.CV;
  const d = f.escorts;
  switch (key) {
    case '5-1/1':
      if (big >= 5) return go('A', '大型舰至少 5 艘');
      if ((f.heavy >= 4 && f.CL) || (f.heavy >= 2 && f.CL === 1) || (f.DD >= 2 && big <= 2)) {
        return go('B', '巡洋舰或驱逐带路');
      }
      if (f.DD >= 2 && f.CL && !f.CV) return split('A', 25, 'B', '轻巡与双驱逐，无正规空母');
      return split('A', big >= 4 ? 90 : 75, 'B', '按大型舰数量判断');
    case '5-1/B':
      if (f.CV || f.CVL >= 2) return go('E', '含正规空母系或双轻母');
      if (f.battleships <= 2) return go('C', '战舰系不超过 2 艘');
      if (f.CL === 1) return go('E', '轻巡 1 艘');
      return f.DD >= 2 ? go('C', '驱逐至少 2 艘') : unknown('其余编成', 'C', 'E');
    case '5-1/F':
      if (f.fastest) return go('J', '全队最速（优先级待验证）');
      if (f.SS === f.size) return go('G', '全潜艇（待验证）');
      if (big >= 4) return go('H', '大型舰至少 4 艘');
      if (big === 3) return unknown('大型舰 3 艘', 'G', 'H', 'J');
      if (f.CL) return go(f.DD >= 2 ? 'J' : 'G', '含轻巡，按驱逐数判定');
      if (f.DD >= 4) return go('J', '驱逐至少 4 艘');
      if (f.DD >= 2) return split('G', f.DD === 3 ? 5 : 40, 'J', '驱逐 ' + f.DD + ' 艘');
      return go(f.DD ? 'G' : 'H', '驱逐不足 2 艘（待验证）');
    case '5-1/G':
      if (big >= 5) return go('I', '大型舰至少 5 艘');
      if ((f.heavy >= 2 && f.plus) || (f.heavy >= 4 && f.heavy + f.CL + f.DD === 6)) return go('J', '重巡系带路');
      if (f.heavy >= 4) return split('J', 75, 'I', '重巡系至少 4 艘');
      if (f.CV) return split('J', 35, 'I', '含正规空母系');
      if (f.heavy >= 2 && f.DD >= 2) return go('J', '双重巡系与双驱逐');
      if (f.heavy >= 2) return split('J', f.heavy === 3 ? 35 : 85, 'I', '重巡系 ' + f.heavy + ' 艘');
      if (f.DD >= 2 && (big <= 2 || (!f.CVL && f.CL))) return go('J', '满足驱逐带路');
      return split('J', f.CL === 1 && f.DD <= 1 ? 85 : 35, 'I', '按轻巡和驱逐数量判定');

    case '5-2/1': {
      let rest = f.battleships >= 4 ? unknown('战舰系至少 4 艘', 'A', 'B') : go('B', '余量');
      if (f.CV >= 3) rest = first('A', 50, rest, '正规空母系');
      if (big >= 5) rest = first('A', big === 6 ? 80 : 65, rest, '大型舰');
      if (f.SS) rest = first('A', f.SS <= 2 ? 35 : f.SS === 3 ? 55 : 70, rest, '潜艇');
      return rest;
    }
    case '5-2/C':
      if (f.has('翔鶴') && f.has('瑞鶴')) {
        return go(f.DD >= 2 && (f.heavy >= 2 || f.fast) ? 'D' : 'E', '翔鹤与瑞鹤带路');
      }
      if (f.battleships + f.CLT) return go('E', '含战舰系或雷巡');
      if (f.DD >= 2) {
        if (!f.carriers) return go('E', '无空母系');
        if (f.heavy >= 2) return go('D', '双驱逐与双重巡系');
        if (f.CV || f.CVL >= 3) return go('E', '含正规空母系或至少 3 轻母');
        if (f.fast && (f.heavy || f.CVL === 2)) return go('D', '高速双驱逐与重巡系或双轻母');
      } else if (f.CV || f.CVL >= 4) return go('E', '驱逐不足且含正规空母系或至少 4 轻母');
      if (f.has('夕張') && f.DD + f.heavy + f.AO + f.CVL === 5) return go('D', '夕张特殊编成');
      if (f.has('祥鳳') && f.DD + f.heavy + f.AO + f.CL + f.CT === 5) return go('D', '祥凤特殊编成');
      return go('E', '其余编成');
    case '5-2/D': {
      const shouhou = f.has('祥鳳');
      const yuubari = f.has('夕張');
      if (shouhou && yuubari) return go(f.DD === 2 && (f.CA === 2 || f.AO === 2) ? 'G' : 'F', '祥凤与夕张');
      if (shouhou && f.DD === 3 && ((f.CA === 1 && f.CL + f.AO === 1) || f.AO === 2)) return go('G', '祥凤与 3 驱逐');
      if (yuubari && (f.DD + f.AO === 5 && f.DD >= 3 || (f.DD === 2 && f.AO && f.CA && f.AO + f.CA === 3))) {
        return go('G', '夕张特殊编成');
      }
      return go('F', '不满足特殊编成');
    }
    case '5-2/F': {
      const result = branchScore(key, f);
      if (!result) return unknown('索敌分歧资料不可用', 'H', 'I', 'O');
      const rule = result.rule;
      const label = '索敌 ×' + rule.coefficient;
      if (result.score < rule.low) return go('H', label + ' 不足 ' + rule.low);
      const rest = f.battleships <= 2 && f.carriers <= 2 ? go('O', '大型舰数量达标') :
        large >= 5 ? go('I', '战舰系与正规空母系至少 5 艘') : split('I', 75, 'O', '其余编成');
      return result.score >= rule.high ? rest : first('H', null, rest, label + ' 在 ' + rule.low + ' 至不足 ' + rule.high);
    }
    case '5-2/G': return unknown('随机分歧，比例未明', 'J', 'L');
    case '5-2/L': return f.plus ? go('K', '高速+ 以上（待验证）') : scout(f.scores, 2, 60, 62, 'M', 'K');

    case '5-3/1':
      if (f.plus) return go('D', '高速+ 以上');
      if (big >= 3 || (big === 2 && !f.fast)) return go('C', '重型编成');
      return f.SS ? split('C', 40, 'D', '含潜水系') : go('D', '其余编成');
    case '5-3/B': return split('A', 65, 'F', '随机分歧（比例待验证）');
    case '5-3/E':
      if (f.SS || (big && f.DD <= 1)) return unknown('含潜艇或大型舰且驱逐不足', 'B', 'Q');
      if (f.CL || f.heavy >= 4 || f.DD >= 4) return go('Q', '轻巡、重巡系或驱逐带路');
      return unknown('其余编成', 'Q', 'B');
    case '5-3/G':
      if (f.SS || f.BBV || f.CV) return go('J', '含潜艇、航战或正规空母系');
      if (!f.DD || f.CVL >= 2) return go('I', '无驱逐或双轻母');
      if (f.CVL) return go('J', '轻母 1 艘');
      return go(f.DD >= 2 && f.ships.filter(s => s.type === ShipType.BB && s.speed < 10).length >= 2 ? 'J' : 'I',
        '按驱逐及低速战舰数量判断');
    case '5-3/I':
      if (f.CVL || f.battleships >= 3) return go('J', '含轻母或至少 3 艘战舰系');
      if (f.DD >= 3 || (f.DD === 2 && (f.CL + f.CT || f.battleships < 2))) return go('O', '驱逐护卫带路');
      if (f.DD === 2) return go('J', '双驱逐与双战舰系');
      if (f.CL + f.CT) {
        if (f.heavy >= 4 && f.DD + f.CL + f.CT + f.heavy === 6) return go('O', '重巡系与轻巡护卫');
        return split('J', 65, 'O', '含轻巡或练巡');
      }
      return f.battleships ? go('J', '含战舰系') : unknown('其余编成，资料存在分歧', 'J', 'O');
    case '5-3/J':
      if (f.SS) return unknown('含潜水系', 'L', 'M', 'N');
      if (f.CV || f.CVL >= 2 || big >= 4) return go('M', '空母或大型舰限制');
      if (f.CVL && f.BB >= 2) return go('N', '轻母与双战舰');
      if (!f.CVL || f.BBV || f.DD <= 1) return unknown('无轻母、含航战或驱逐不足', 'L', 'N');
      return go(f.DD >= 3 || f.CL || f.heavy >= 3 ? 'L' : 'N', '按驱逐及巡洋舰编成判断');
    case '5-3/K':
      if (f.DD >= 4 || (f.DD >= 3 && f.CL)) return go('H', '驱逐护卫带路');
      if (f.DD >= 2 && (f.BBV || f.AO || f.AS || f.plus || f.drums >= 2 || f.landing >= 2)) {
        return go('H', '双驱逐与辅助舰、航速或运输装备条件达标');
      }
      if (!f.equipmentReady && f.DD >= 2) return unknown('航线装备资料不可用', 'E', 'H');
      return go('E', '未满足绕行条件');

    case '5-4/1':
      if (f.carriers) return go('B', '含空母系');
      if (f.battleships >= 3 || f.heavy >= 5) return go('A', '大型舰或重巡系过多');
      if (!f.equipmentReady && !(f.DD >= 4 || (f.DD === 3 && f.CL === 1))) {
        return unknown('航线装备资料不可用', 'A', 'B');
      }
      if (f.drums + f.landing >= 5) return go('B', '运输桶与大发搭载舰数合计至少 5');
      return go(f.DD >= 4 || (f.DD === 3 && f.CL === 1) ? 'B' : 'A', '按驱逐和轻巡数量判断');
    case '5-4/A':
      return go(f.SS || f.DD >= 2 || f.heavy >= 3 || f.battleships >= 5 ? 'D' : 'F', '按潜艇及主力舰编成判断');
    case '5-4/B':
      if (f.carriers || f.SS) return go('C', '含空母系或潜艇');
      if ((f.battleships && !f.fast) || f.BB + f.BBV >= 2) return go('D', '低速战舰编成或战舰与航战至少 2 艘');
      if (f.plus || f.DD >= 3) return go('E', '高速+ 以上或驱逐至少 3 艘');
      return f.DD ? unknown('驱逐 1 至 2 艘', 'D', 'E') : go('D', '无驱逐');
    case '5-4/D':
      return go(f.SS || f.BB >= 2 || f.battleships >= 3 || f.DD <= 1 ? 'F' : 'E', '按潜艇、战舰与驱逐数判断');
    case '5-4/G':
      if (f.SS || f.battleships >= 4) return go('K', '含潜艇或至少 4 艘战舰系（待验证）');
      return f.CV <= 2 ? go('L', '正规空母系不超过 2 艘') : split('K', 65, 'L', '正规空母系至少 3 艘');
    case '5-4/L': {
      const rest = f.plus ? go('P', '高速+ 以上') : scout(f.scores, 2, 56, 60, 'N', 'P');
      return large >= 5 ? first('N', null, rest, '战舰系与正规空母系至少 5 艘') : rest;
    }
    case '5-4/M': {
      const rest = f.plus ? go('P', '高速+ 以上') : scout(f.scores, 2, 41, 45, 'O', 'P');
      return f.SS ? first('O', null, rest, '含潜艇') : rest;
    }

    case '5-5/1':
      if (!f.equipmentReady && f.DD < 4) return unknown('航线装备资料不可用', 'A', 'B');
      return go(f.DD >= 4 || f.drums >= 4 || f.landing >= 4 ? 'A' : 'B', '按驱逐及运输装备搭载舰数判断');
    case '5-5/B':
      return go(f.CV >= 3 || f.battleships + f.CLT >= 4 || f.DD <= 1 ? 'K' : 'F', '按大型舰、雷巡和驱逐数量判断');
    case '5-5/E': return go(f.fastest || (f.DD >= 2 && f.plus) ? 'H' : 'G', '按航速与驱逐数量判断');
    case '5-5/H':
      if (f.fastest) return go('N', '全队最速');
      if (big >= 4) return go('P', '大型舰至少 4 艘');
      return go(f.plus || f.DD >= 2 ? 'N' : 'L', '按航速与驱逐数量判断');
    case '5-5/I': return go(big === 3 && f.DD >= 2 ? 'L' : 'M', '按大型舰与驱逐数量判断');
    case '5-5/M':
      if (path.includes('N')) return go('O', '已通过 N');
      return go(big >= 4 || f.DD <= 1 ? 'L' : 'O', '按大型舰与驱逐数量判断');
    case '5-5/N':
      if (path.includes('M')) return go('O', '已通过 M');
      if (f.plus || f.AO) return go('O', '高速+ 以上或含补给舰');
      return go(f.CV || big >= 3 || f.DD <= 1 ? 'M' : 'O', '按大型舰与驱逐数量判断');
    case '5-5/O': {
      if (f.plus) return go('S', '高速+ 以上');
      const rest = scoutBranch(key, f, 'R', 'S');
      return f.SS ? first('R', 35, rest, '含潜艇') : rest;
    }
    case '5-5/P': {
      if (f.fastest || (f.plus && big <= 5)) return go('S', '高速带路条件达标');
      let rest = scoutBranch(key, f, 'Q', 'S');
      if (f.SS) rest = first('Q', 35, rest, '含潜艇');
      return big >= 5 ? first('Q', 35, rest, '大型舰至少 5 艘') : rest;
    }

    // 5-6 has a separate unlock step between the transport and combat gauges.
    case '5-6/':
      return go(f.AV + f.LHA || f.DE >= 2 || (f.battleships >= 2 && !f.fast) ? '1' : '2', '按辅助舰、海防与战舰航速选起点');
    case '5-6/1':
      if (f.CV || d <= 1 || (f.battleships >= 2 && d === 2)) return go('A1', '正规空母系或护卫不足');
      return go(f.AV + f.LHA >= 2 || f.DE >= 3 || d >= 4 ? 'A' : 'A2', '按水母、扬陆舰和护卫数量判断');
    case '5-6/A':
      return go(f.battleships + f.CVL || f.has('あきつ丸') || (f.heavy && !f.fast) ? 'B' : 'C2', '按大型舰、秋津丸与航速判断');
    case '5-6/A2':
      if (!f.fast || f.CV || f.heavy >= 2 || d <= 1) return go('B', '航速或轻型编成条件不满足');
      return go(f.battleships && big >= 2 && f.CL + d <= 3 ? 'B' : 'C', '按战舰系与轻型护卫数量判断');
    case '5-6/B': {
      if (f.BBV === 2 && d === 4) return go('C2', '双航战与 4 艘护卫');
      if (f.CV) return go('C1', '含正规空母系');
      const n = big + (f.has('あきつ丸') ? 1 : 0);
      if (f.fast) {
        if (n <= 1 || f.AV + f.LHA) return go('C', '高速带路');
        return go(f.CL && d >= 2 || d >= 4 ? 'C1' : 'C', '高速，按轻巡与护卫组合判断');
      }
      return go((!n && d >= 2) || (n === 1 && d === 3) ? 'C' : 'C1', '低速，按大型舰与护卫数量判断');
    }
    case '5-6/C1': return path.includes('A') ? go('C2', '经过 A') : go('C', '未经过 A');
    case '5-6/E': {
      const threshold = f.battleships ? 65 : 58;
      return scout(f.scores, 4, threshold, threshold, 'F', 'G');
    }
    case '5-6/J': return go(f.CV >= 2 && !f.fast || f.DD < 2 ? 'K1' : 'K', '按航速、正规空母与驱逐数量判断');
    case '5-6/K': return go(big <= 2 && f.CL && f.fast ? 'L' : 'K2', '按高速轻巡编成判断');
    case '5-6/L': return scout(f.scores, 4, 80, 80, 'M', 'N');
    case '5-6/Q':
      if (stage < 4) return go('Q2', '后段路线尚未开放');
      if (f.plus || (f.CL && f.DD >= 3 && f.fast)) return go('W', '高速+ 或高速轻巡与 3 驱逐');
      return go(f.CV >= 3 || (f.battleships >= 2 && !f.CL) || f.DD <= 1 ? 'Q2' : 'U', '按大型舰和护卫判断');
    case '5-6/Q1': return unknown('索敌门槛未确定', 'S', f.DD >= 2 ? 'T' : 'Q2');
    case '5-6/Q2': return path.includes('P') ? go('T', '经过 P') : go('V', '经过 Q');
    case '5-6/V': return go(big >= 4 || f.CV >= 3 || f.DD <= 1 ? 'W' : 'X', '按大型舰和驱逐数量判断');
    case '5-6/X': return scout(f.scores, 4, 88, 88, 'Y', 'Z');
  }
  return undefined;
}
