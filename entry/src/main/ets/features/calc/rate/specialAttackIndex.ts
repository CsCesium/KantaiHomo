import { SPECIAL_ATTACK_TYPES, SpecialAttackTable, SpecialAttackType, validateSpecialAttacks } from './specialAttackRules';

interface PartnerSpec {
  fleetIndex: number;
  validMasterIds: ReadonlySet<number> | null;
}

class SpecialAttackIndex {
  readonly flagships = {} as Record<SpecialAttackType, ReadonlySet<number>>;
  readonly partners = {} as Record<SpecialAttackType, PartnerSpec[]>;
  readonly battleships = new Set<number>();
  readonly yamatoPartners: Set<number>;
  readonly kongouExtras = new Map<number, Set<number>>();

  constructor(data?: SpecialAttackTable) {
    this.yamatoPartners = new Set(data?.yamatoPartners);
    for (const type of SPECIAL_ATTACK_TYPES) {
      const flags = new Set(data?.flagships[type]);
      this.flagships[type] = flags;
      this.partners[type] = (data?.partners[type] ?? []).map((spec): PartnerSpec => {
        const ids = spec.validMasterIds;
        return { fleetIndex: spec.fleetIndex, validMasterIds: ids === 'flagships' ? flags : ids ? new Set(ids) : null };
      });
      if (type !== SpecialAttackType.SubmarineFleetAttack) flags.forEach(id => this.battleships.add(id));
    }
    if (!data) return;
    for (const id of data.extraBattleships) this.battleships.add(id);
    for (const row of data.kongouExtras) this.kongouExtras.set(row.flagshipId, new Set(row.partnerIds));
  }
}

// Publish only a complete, detached index. The public tables keep their existing lookup shape.
export let specialAttackIndex = new SpecialAttackIndex();
export let SPECIAL_ATTACK_FLAGSHIP_IDS = specialAttackIndex.flagships;
export let SPECIAL_ATTACK_PARTNER_SPECS = specialAttackIndex.partners;

export function installSpecialAttacks(data: SpecialAttackTable): void {
  const next = new SpecialAttackIndex(validateSpecialAttacks(data));
  specialAttackIndex = next;
  SPECIAL_ATTACK_FLAGSHIP_IDS = next.flagships;
  SPECIAL_ATTACK_PARTNER_SPECS = next.partners;
}

export function specialAttacksReady(): boolean {
  return specialAttackIndex.battleships.size > 0;
}
