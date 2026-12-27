import type { Plan } from './model';
import { begin, Sample, simulate } from './engine';

export interface Pair {
  history: Sample;
  maximum: Sample;
}
export type Batch = (plan: Plan, current: Pair, count: number) => Promise<Pair>;

/** A worker receives a structured clone. Tests also use this function with serialized snapshots. */
export function batch(plan: Plan, current: Pair, count: number): Pair {
  return { history: simulate(plan, current.history, count), maximum: simulate(plan, current.maximum, count) };
}

/** One owner per real/virtual lane. Cache keys include every simulation input, never live UI state. */
export class Runner {
  private generation = 0;
  private cache = new Map<string, Pair>();
  constructor(
    private execute: Batch,
    private idleMs = 320
  ) {}
  cancel(clear = false): void {
    this.generation++;
    if (clear) this.cache.clear();
  }
  async run(plan: Plan, publish: (stats: Pair) => void, exact = false): Promise<void> {
    const token = ++this.generation;
    if (!plan.battles.length) return;
    const key = JSON.stringify(plan);
    const goal = exact ? 100000 : 10000;
    let current = this.cache.get(key);
    if (current) publish(current);
    else current = { history: begin(plan, 'history'), maximum: begin(plan, 'maximum', 12345) };
    try {
      while (token === this.generation && current.history.trials < goal) {
        const n = current.history.trials;
        const step = Math.min(n < 1000 ? 1000 : 3000, goal - n);
        current = await this.execute(plan, current, step);
        if (token !== this.generation) return;
        if (!this.cache.has(key) && this.cache.size >= 4) this.cache.delete(Array.from(this.cache.keys())[0]);
        this.cache.set(key, current);
        publish(current);
        if (current.history.trials === 1000 && !exact && this.idleMs) {
          await new Promise<void>((resolve) => setTimeout(resolve, this.idleMs));
        }
      }
    } catch (e) {
      if (token === this.generation) throw e;
    }
  }
}
