import { RouteFleet } from '../fleet';
import { Decision, first, go, scout, split, unknown } from '../decision';

export function southwest(key: string, f: RouteFleet, stage: number): Decision | undefined {
  const d = f.escorts;
  const big = f.capital;
  const large = f.battleships + f.CV;
  switch (key) {
    case '7-1/1':
      if (f.SS) return f.size >= 5 ? unknown('含潜艇，至少 5 艘', 'B', 'D') : unknown('含潜艇，至多 4 艘', 'B', 'D', 'F');
      if (f.size === 6 || big) return go('B', '满编或含大型舰');
      return go(f.size === 5 || f.AO ? 'D' : 'F', '按舰数与补给舰判断');
    case '7-1/B':
      if (large || f.CVL >= 2 || f.heavy >= 3) return go('A', '重型编成');
      return d >= 2 ? go('C', '驱逐与海防至少 2 艘') : unknown('护卫不足 2 艘', 'A', 'C');
    case '7-1/D':
      if (d === 5 || (d === 4 && ((f.CL === 1 && f.DD === 4) || f.CT || f.AO || f.DE === 3))) return go('E', '护卫编成达标');
      if (d === 4 && f.AV) return unknown('水母搭配 4 艘护卫', 'C', 'E');
      return go(f.AO && f.DE === 3 ? 'E' : 'C', '按补给与海防数量判断');
    case '7-1/H':
      if ((f.CL === 1 && f.DD >= 4) || (f.DD && f.DE >= 3)) return go('K', '反潜护卫编成');
      return big >= 3 ? go('J', '大型舰至少 3 艘') : unknown('倾向 K，比例未明', 'I', 'J', 'K');

    case '7-2/1':
      if (f.SS || d <= 1) return go('A', '含潜艇或护卫不足');
      if (f.size === 6) return go(f.CV >= 2 || large >= 4 || f.CL + f.CT >= 3 ? 'A' : 'B', '满编，按大型舰与轻巡判断');
      if (f.size === 5) {
        if (f.CV >= 3) return go('A', '正规空母系至少 3 艘');
        return go(large || f.CL + f.CT >= 2 || f.DE <= 2 ? 'B' : 'C', '5 艘舰船，按大型舰与海防判断');
      }
      return go(large || d <= 2 ? 'B' : 'C', '小编成，按大型舰与护卫判断');
    case '7-2/C':
      if (f.AO || f.SS || large >= 2 || (f.size === 6 && large)) return go('D', '含补给舰、潜艇或超过大型舰上限');
      if (f.size === 6) return go(d >= 4 ? 'E' : 'D', '满编，护卫 ' + d + ' 艘');
      if (f.size === 5) return go(d >= 4 || f.DE >= 3 ? 'E' : 'D', '5 艘舰船，按护卫与海防数量判断');
      return go(d >= 3 || f.DE >= 2 ? 'E' : 'D', '小编成，按护卫与海防数量判断');
    case '7-2/D':
      if (f.plus) return go('I', '高速+ 以上');
      if (big >= 4 || (big === 3 && !f.fast)) return go('H', '大型舰与航速限制');
      return big === 2 && !f.fast ? split('H', 35, 'I', '低速与双大型舰') : go('I', '其余编成');
    case '7-2/E':
      if (f.size <= 5 || d >= 5 || f.DE === 3) return go('G', '满足舰数或护卫条件');
      return scout(f.scores, 4, 47, 47, 'F', 'G');
    case '7-2/I':
      if (f.AO || (f.AV && d >= 3)) return go('J', '补给舰或水母护卫带路');
      return scout(f.scores, 4, 63, 69, 'L', 'M');

    case '7-3/A': {
      if (f.size === 1) return go('C', '单舰');
      if (f.carriers || !d || (stage === 1 && f.size >= 5) || (!f.has('羽黒') && f.battleships)) {
        return go('B', '舰种或阶段限制');
      }
      if (f.has('羽黒') && f.has('神風')) return go('C', '羽黑与神风带路');
      if (f.AO && d >= 3) return go('C', '补给舰与至少 3 护卫');
      if (!f.CA) return go('B', '无重巡');
      if (f.size <= 3) return go(f.CA + f.CL + d === f.size ? 'C' : 'B', '小编成舰种判定');
      if (!f.has('羽黒') && !f.fast) return go('B', '无羽黑且含低速舰');
      return go(d >= 3 || (f.size === 4 && f.CL === 1 && d === 2) ? 'C' : 'B', '按舰数与护卫组合判断');
    }
    case '7-3/C': {
      if (big || !d) return go('D', '含大型舰或无护卫');
      const pair = f.has('羽黒') && f.has('神風');
      if (f.size >= 5) {
        if (stage === 1 || d <= 1) return go('D', '第一阶段或护卫不足');
        if (f.fastest) return go('I', '全队最速');
        if (f.size === 6) return go(f.plus && f.heavy + f.CLT + f.AV < 3 ? 'I' : 'D', '满编，按航速和巡洋舰数判断');
        if (pair) return go(f.has('足柄') || f.plus || f.CL ? 'I' : 'D', '羽黑与神风带路');
        if ((f.DD >= 4 || (f.CL === 1 && f.DD === 3)) && f.plus) return go('I', '高速+ 轻型护卫队');
        return go(f.CA === 1 && f.CL === 1 && f.DD === 3 && f.fast ? 'I' : 'D', '高速重巡、轻巡与 3 驱逐判定');
      }
      if (f.size === 4) {
        if (pair) {
          if (stage >= 2 && f.fastest) return go('I', '第二阶段最速史实编成');
          return go(f.heavy < 3 && (f.has('足柄') || f.has('妙高') || d >= 2) ? 'E' : 'D', '羽黑与神风带路');
        }
        return go((f.has('神風') && d === 4) || (f.has('羽黒') && d === 3) ? 'E' : 'D', '史实舰与护卫判定');
      }
      return go(f.size <= 2 || (f.CA + d === 3 && (f.heavy <= 1 || pair)) ? 'E' : 'D', '小编成舰种判定');
    }
    case '7-3/D':
      if (stage === 1) return go(big || f.heavy >= 4 || f.CAV >= 2 || f.size === 6 ? 'F' : 'E', '第一阶段编成判断');
      return go(f.battleships >= 3 || f.carriers >= 3 || f.CAV >= 3 ? 'F' : 'G', '第二阶段编成判断');
    case '7-3/G':
      if ((f.AO || f.AV >= 2) && d >= 2 && !f.CA) return go('H', '辅助舰护卫带路');
      if (f.SS) return go('I', '含潜艇');
      if (big) return go('J', '含大型舰');
      if (f.has('神風') && f.has('羽黒')) {
        if (f.size <= 4) return go('P', '小编成，含神风与羽黑');
        if (f.DD <= 2 || !f.fast) return go('J', '驱逐不足或低速');
        if (f.plus) return go('P', '高速+ 史实舰队');
        if (f.heavy >= 3) {
          const count = ['足柄', '妙高', '高雄'].filter(name => f.has(name)).length;
          return go(count === 2 ? 'K' : 'J', '史实重巡 ' + count + ' 艘');
        }
        return go(f.has('足柄') ? 'P' : 'K', '按是否含足柄判断');
      }
      return go(!f.fast || f.DD <= 2 || f.heavy >= 3 ? 'J' : 'I', '按航速、驱逐与重巡系数量判断');
    case '7-3/I':
      if (f.SS || big || f.heavy >= 3 || !d) return go('J', '不满足轻型护卫限制');
      if (f.has('羽黒') && f.has('神風')) {
        if (d >= 3) return go(f.plus ? 'J' : 'M', '羽黑与神风，护卫至少 3 艘');
        return go(d === 2 && f.fastest ? 'M' : 'L', '羽黑与神风，按航速判断');
      }
      if (f.DD >= 3 && f.fastest) return go('J', '最速且驱逐至少 3 艘');
      return go(d >= 3 && f.has('足柄') && (f.has('羽黒') || f.has('神風')) ? 'M' : 'L', '按史实舰与护卫判定');
    case '7-3/J': {
      if (big || !f.fast || f.DD <= 1) return go('M', '含大型舰、低速舰或驱逐不足');
      const names = ['神風', '羽黒', '足柄'].filter(name => f.has(name)).length;
      if (f.DD === 2) return go(names === 3 && (f.heavy < 4 || f.has('妙高') && f.has('高雄')) ? 'P' : 'M', '双驱逐与史实舰判定');
      return go(names >= 2 || f.heavy < 3 ? 'P' : 'M', '按史实舰与重巡系数量判断');
    }
    case '7-3/M':
      if (f.CV) return go('N', '含正规空母系');
      if (f.has('羽黒') && f.has('足柄') && f.has('神風') && !(f.BB + f.FBB + f.CVL)) return go('P', '史实舰带路');
      if (big >= 2 || f.SS >= 4) return go('N', '双大型舰或至少 4 潜艇');
      return go(f.BB === 1 || f.AO || f.AV >= 2 ? 'O' : 'P', '按战舰与辅助舰判断');

    case '7-4/1':
    case '7-4/C':
    case '7-4/E':
    case '7-4/J':
    case '7-4/M': {
      const taiyo = f.ships.filter(s => ['春日丸', '大鷹', '八幡丸', '雲鷹', '神鷹'].some(name => s.name.startsWith(name))).length;
      const training = f.size === 5 && f.CT === 1 && f.DE >= 3 && taiyo + f.CT + d === 5;
      const carriers = f.CVL + (f.has('あきつ丸') ? 1 : 0);
      const heavy = f.SS + f.BB + f.FBB + f.CV;
      const assault = f.LHA && d >= 3 && f.DE >= 2;
      const light = f.BBV + carriers < 3 && f.heavy < 2 && f.light < 2 && (d >= 3 || f.DE >= 2);
      const escort = f.BBV < 3 && carriers < 3 &&
        (d >= 4 || (d >= 3 && f.CT) || f.DE >= 3 || (f.DD >= 2 && f.plus));
      if (key === '7-4/1') return go(!heavy && (assault || light) ? 'A' : 'C', '按主力舰和反潜护卫编成判断');
      if (key === '7-4/C') return go(!heavy && escort ? 'E' : 'D', '按航速与反潜护卫编成判断');
      if (key === '7-4/E') {
        return go(f.AO + f.LHA && f.DE >= 4 && taiyo + f.AO + f.LHA + d === 6 ? 'G' : 'J', '按补给舰、扬陆舰与海防编成判断');
      }
      if (key === '7-4/J') {
        const to = training ? 'P' : !heavy && (assault || escort || light) ? 'L' : 'K';
        return to === 'K' ? go('K', '不满足护卫编成条件') : scout(f.adjusted, 4, 33, 37, 'K', to);
      }
      if (training) return go('P', '练巡与海防编成（待验证）');
      if (f.adjusted[3] < 45) return go('N', '索敌 ×4 不足 45');
      const diversion = f.BB + f.CV || f.FBB >= 2 || f.BBV >= 2 || carriers >= 2 || d <= 1;
      const rest = diversion ? go('O', '主力舰或护卫限制') : f.adjusted[3] >= 57 ?
        go('P', '索敌 ×4 达到参考值 57') : unknown('索敌 ×4 未达参考值 57，门槛待验证', 'O', 'P');
      return f.adjusted[3] < 47 ? first('N', null, rest, '索敌 ×4 在 45 至不足 47') : rest;
    }
    case '7-4/G': return unknown('索敌门槛未确定', 'I', 'L');
    case '7-4/K': return go('M', '目前仅观测到前往 M');

    case '7-5/B':
      if (f.plus) return go('D', '高速+ 以上');
      if (f.CV >= 2 || f.BB >= 2 || !f.CL || d <= 1) return go('C', '重型舰或护卫限制');
      if (d >= 3) return go('D', '驱逐与海防至少 3 艘');
      return go(f.CV || f.CVL >= 2 || f.battleships >= 3 || f.heavy >= 3 ? 'C' : 'D', '按大型舰与重巡系判断');
    case '7-5/D':
      if (f.fastest) return go('F', '全队最速');
      if (f.CV >= 2 || f.CVL >= 3 || large + f.heavy >= 3 || !f.CL && !f.DD) return go('E', '超出轻型编成上限');
      if (f.plus || d >= 3) return go('F', '高速+ 或至少 3 艘护卫');
      return go(d <= 1 || f.battleships + f.CVL >= 3 ? 'E' : 'F', '按护卫与大型舰数量判断');
    case '7-5/I': return scout(f.scores, 4, 53, 59, 'L', 'M');
    case '7-5/J':
      if (f.plus || (f.CVL === 1 && f.heavy === 2 && f.CL === 1 && d === 2)) return go('O', '高速+ 或指定轻母编成');
      if (f.CV || f.CVL >= 3 || f.BB >= 2 || f.battleships + f.heavy >= 3 || d <= 1) return go('N', '主力舰或护卫限制');
      return go(d >= 3 || f.fast ? 'O' : 'N', '按护卫与航速判断');
    case '7-5/P': {
      const viaR = !f.fastest && (f.CV || big >= 2 || f.battleships + f.heavy >= 3 || !f.CL);
      return scout(f.scores, 4, 56, 62, 'S', viaR ? 'R' : 'T');
    }
  }
  return undefined;
}
