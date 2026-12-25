import type { EquipmentDisplayTable } from './equipmentDisplayRules';

// Each page keeps its own view. Special icon variants affect individual items only.
export class EquipmentGroups {
  private labels: Map<string, string> = new Map();
  private order: string[] = [];
  private icons: Set<number> = new Set();

  constructor(table?: EquipmentDisplayTable, bundled: EquipmentDisplayTable | null = table ?? null) {
    for (const row of table?.groups ?? []) {
      const key = 'i-' + row.icon;
      this.order.push(key);
      this.labels.set(key, row.label);
    }
    this.order.push('other');
    for (const row of bundled?.groups ?? []) this.icons.add(row.icon);
  }

  inventoryKey(icon: number): string {
    const key = 'i-' + icon;
    return this.labels.has(key) ? key : 'other';
  }

  remodelKey(icon: number): string {
    return icon > 0 ? 'i-' + icon : 'other';
  }

  private id(key: string): number {
    return key.startsWith('i-') ? Math.floor(Number(key.substring(2))) : 0;
  }

  label(key: string): string {
    if (key === 'all') return '全部';
    const id = this.id(key);
    return this.labels.get(key) ?? (id > 0 ? '图标' + id : '其他');
  }

  // A newly added group can be used as a text filter before its SVG ships.
  chipIcon(key: string): number {
    const id = this.id(key);
    return this.icons.has(id) ? id : 0;
  }

  visible(keys: Set<string>): string[] {
    const ordered = this.order.filter(key => keys.has(key));
    const extra: string[] = [];
    keys.forEach((key: string) => {
      if (key !== 'other' && !this.labels.has(key)) extra.push(key);
    });
    return ordered.concat(extra.sort((a, b) => this.id(a) - this.id(b)));
  }
}
