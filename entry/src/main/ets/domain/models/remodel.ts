// 改修组 remodel.v1。装备名称、分类与图标仍按 master id 在应用内解析。
export interface ConsumedItem {
  id: number;
  count: number;
  use: boolean;   // true=道具(useitem)，false=装备(slotitem)
}

export interface ReqGroup {
  days: boolean[];   // 长度 7，日月火水木金土
  ships: number[];   // 秘书舰 master id
}

export interface Stage {
  dev: number;       // 开发资材（普通）
  devGS: number;     // 开发资材（确保）
  screw: number;     // 改修资材（普通）
  screwGS: number;   // 改修资材（确保）
  consumed: ConsumedItem[];
}

export interface ImprovementEntry {
  id: number;
  base: number[];               // [燃,弹,钢,铝]
  stages: (Stage | null)[];     // [★0-5, ★6-9, MAX]
  convertTo: number;            // MAX 改修更新先 master id（0=无）
  reqs: ReqGroup[];
  days: boolean[];
  secretaryCount: number;
}

export interface ImprovementFile {
  fetchedAt: string;
  count: number;
  equipment: ImprovementEntry[];
}

export function natural(n: number): boolean {
  return Number.isSafeInteger(n) && n >= 0;
}

export function positive(n: number): boolean {
  return natural(n) && n > 0;
}

function week(days: boolean[]): boolean {
  return Array.isArray(days) && days.length === 7 && days.every(day => typeof day === 'boolean');
}

function validStage(stage: Stage | null): boolean {
  return stage === null || (natural(stage.dev) && natural(stage.devGS) &&
    natural(stage.screw) && natural(stage.screwGS) && Array.isArray(stage.consumed) &&
    stage.consumed.every(item => positive(item.id) && positive(item.count) && typeof item.use === 'boolean'));
}

function validEntry(item: ImprovementEntry): boolean {
  if (!positive(item.id) || !natural(item.convertTo) ||
    !Array.isArray(item.base) || item.base.length !== 4 || !item.base.every(natural) ||
    !Array.isArray(item.stages) || item.stages.length !== 3 ||
    !item.stages.some(stage => stage !== null) || !item.stages.every(validStage) ||
    !Array.isArray(item.reqs) || !week(item.days)) return false;
  let count = 0;
  const days: boolean[] = [false, false, false, false, false, false, false];
  for (const req of item.reqs) {
    if (!week(req.days) || !Array.isArray(req.ships) || !req.ships.every(positive)) return false;
    count += req.ships.length;
    for (let i = 0; i < 7; i++) days[i] = days[i] || req.days[i];
  }
  // 上游未指定星期表示每日可用。
  if (!days.includes(true)) days.fill(true);
  return count === item.secretaryCount && days.every((day, i) => day === item.days[i]);
}

export function parseRemodel(text: string): ImprovementFile {
  const file = JSON.parse(text) as ImprovementFile;
  if (!Array.isArray(file.equipment) || !positive(file.count) || file.count !== file.equipment.length ||
    typeof file.fetchedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(file.fetchedAt) ||
    new Date(file.fetchedAt).toISOString().slice(0, 10) !== file.fetchedAt) {
    throw new Error('Invalid remodel table');
  }
  const ids = new Set<number>();
  for (const item of file.equipment) {
    if (!validEntry(item) || ids.has(item.id)) throw new Error('Invalid remodel entry');
    ids.add(item.id);
  }
  return file;
}
