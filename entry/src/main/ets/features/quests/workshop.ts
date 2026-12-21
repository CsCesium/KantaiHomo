import type { GameState, QuestSnapshot } from '../state/type';
import { indexOwners } from '../panel/equipInventory';
import type { QuestGoal, QuestProgressView } from './types';

interface Need {
  count: number;
  ids?: number[];
  types?: number[];
}

function normalized(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, '');
}

// Some workshop quests also require spare items for turn-in. Only recognize explicit
// equipment names from the master catalog, separate from flagship loadout instructions.
function namedNeeds(detail: string, names: Map<number, string>, hasDisposals: boolean): Need[] {
  const needs: Need[] = [];
  const clauses = normalized(detail).split(/(?:。|!|;|を装備|を搭載|を配備)/);
  for (const clause of clauses) {
    const parts = clause.split(/(廃棄|破棄|準備|用意|納入|調達)/);
    for (let i = 1; i < parts.length; i += 2) {
      if (hasDisposals && /廃棄|破棄/.test(parts[i])) continue;
      const pattern = /[「『]([^」』]+?)(?:[xX×*](\d+))?[」』](?:[xX×*]?(\d+))?|([^、,「」『』]+?)[xX×*](\d+)/g;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(parts[i - 1])) !== null) {
        const name = match[1] ?? match[4];
        const ids: number[] = [];
        let longest = 0;
        names.forEach((itemName, id) => {
          const model = normalized(itemName);
          if (!model || (match?.[1] ? name !== model : !name.endsWith(model))) return;
          if (model.length > longest) { ids.length = 0; longest = model.length; }
          if (model.length === longest) ids.push(id);
        });
        if (ids.length) needs.push({ ids, count: Number(match[2] ?? match[3] ?? match[5] ?? 1) });
      }
    }
  }
  return needs;
}

export function satisfiesWorkshop(quest: QuestSnapshot, goals: readonly QuestGoal[],
  progress: QuestProgressView | null, state: Readonly<GameState>): boolean {
  if (quest.category !== 6 || quest.state !== 2 || !state.slotItemLocks.size) return false;
  const disposals = goals.filter(goal => goal.event === 'destory_item');
  const needs = namedNeeds(quest.detail, state.slotItemNames, disposals.length > 0);
  for (const goal of disposals) {
    const done = progress?.items.find(item => item.key === goal.key)?.count ?? 0;
    if (goal.required > done) {
      needs.push({ count: goal.required - done, ids: goal.slotitemId, types: goal.slotitemType2 });
    }
  }
  if (!needs.length) return false;
  const owners = indexOwners(state);
  const candidates = needs.map((): number[] => []);
  state.slotItemIndex.forEach((mid, uid) => {
    if (uid <= 0 || mid <= 0 || state.slotItemLocks.get(uid) !== false || owners.has(uid)) return;
    const type = state.slotItemEquipTypes.get(mid) ?? 0;
    needs.forEach((need, index) => {
      if ((!need.ids || need.ids.includes(mid)) && (!need.types || need.types.includes(type))) {
        candidates[index].push(uid);
      }
    });
  });

  // Match individual instances so a specific model and a broader category cannot
  // both claim the same spare. Reassign earlier matches when alternatives exist.
  const assigned = new Map<number, number>();
  function allocate(index: number, visited: Set<number>): boolean {
    if (visited.has(index)) return false;
    visited.add(index);
    for (const uid of candidates[index]) {
      const prior = assigned.get(uid);
      if (prior === undefined || allocate(prior, visited)) {
        assigned.set(uid, index);
        return true;
      }
    }
    return false;
  }
  return needs.every((need, index) => {
    if (need.count <= 0 || candidates[index].length < need.count) return false;
    for (let i = 0; i < need.count; i++) {
      if (!allocate(index, new Set<number>())) return false;
    }
    return true;
  });
}
