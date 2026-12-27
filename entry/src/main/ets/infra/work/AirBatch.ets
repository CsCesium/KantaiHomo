import taskpool from '@ohos.taskpool';
import { Plan } from '../../features/airSimulation/model';
import { batch, Pair } from '../../features/airSimulation/runner';

@Concurrent
function runAirBatch(plan: Plan, current: Pair, count: number): Pair {
  return batch(plan, current, count);
}

export async function submitAirBatch(plan: Plan, current: Pair, count: number): Promise<Pair> {
  return taskpool.execute(runAirBatch, plan, current, count) as Promise<Pair>;
}
