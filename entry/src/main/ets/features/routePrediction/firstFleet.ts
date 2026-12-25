import { getAdmiral, getDeck, getDeckShips, getGameState } from '../state';
import { calcFleetLoSMultiCoeff, calcHQLevelPenalty, HQLevelCoefficient } from '../calc/los';
import { REDUCED_HQ_OFFSET } from '../calc/los/branchIndex';
import { RouteEquipment, RouteFleet, RouteShip } from './fleet';

// Sortie preview always uses deck 1 before departure. An in-progress sortie's
// retreat list must not remove ships from a new hypothetical departure.
export async function firstFleet(): Promise<RouteFleet | null> {
  const deck = getDeck(1);
  const ships = getDeckShips(1);
  const level = getAdmiral()?.level;
  if (!deck || !level || !ships.length || ships.length !== deck.shipUids.filter(uid => uid > 0).length) return null;
  const state = getGameState().getState();
  const members: RouteShip[] = [];
  for (const ship of ships) {
    const type = state.shipMasterStype.get(ship.masterId);
    if (!type || !ship.speed) return null;
    const equipment: RouteEquipment[] = [];
    for (const uid of [...ship.slots.slice(0, ship.slotCount), ship.exSlot]) {
      if (!(uid > 0)) continue;
      const id = state.slotItemIndex.get(uid);
      const category = id && state.slotItemEquipTypes.get(id);
      if (!id || !category) return null;
      equipment.push({ id, type: category });
    }
    members.push({ type, name: state.shipMasterNames.get(ship.masterId) || ship.name, speed: ship.speed, equipment });
  }
  const coefficients = [1, 2, 3, 4];
  const scores = await calcFleetLoSMultiCoeff(1, coefficients, level, HQLevelCoefficient.Standard, new Set<number>());
  if (!scores) return null;

  // Community gates are listed on the HQ120 / 0.4 scale. A gate using 0.35
  // is six points higher on that scale at level 120 (e.g. 1-6 M: 36 vs 30).
  const correction = calcHQLevelPenalty(level) - calcHQLevelPenalty(level, HQLevelCoefficient.Reduced) - REDUCED_HQ_OFFSET;
  return new RouteFleet(members, coefficients.map(c => scores.get(c) as number), correction);
}
