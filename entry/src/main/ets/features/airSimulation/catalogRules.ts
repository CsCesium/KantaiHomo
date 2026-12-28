import type { Catalog } from './model';
import type { RouteAtlas } from '../routePrediction/model';

export function checkCatalog(data: Catalog): void {
  if (
    data.schema !== 1 ||
    typeof data.source !== 'string' ||
    !data.source.trim() ||
    !data.radii ||
    typeof data.radii !== 'object' ||
    Array.isArray(data.radii) ||
    !data.ships ||
    typeof data.ships !== 'object' ||
    Array.isArray(data.ships)
  )
    throw Error('制空数据版本异常');
  const valid = (v: number, max: number) => Number.isInteger(v) && v >= 0 && v <= max;
  for (const key of Object.keys(data.ships)) {
    const s = data.ships[key];
    if (
      !/^[1-9]\d*$/.test(key) ||
      !valid(Number(key), 100000) ||
      !valid(s.weight, 5000) ||
      !valid(s.fleet, 5000) ||
      typeof s.estimated !== 'boolean' ||
      (s.submarine !== undefined && typeof s.submarine !== 'boolean') ||
      !Array.isArray(s.planes) ||
      s.planes.length > 8 ||
      s.planes.some((p) => !valid(p.type, 200) || !valid(p.aa, 200) || !valid(p.count, 999))
    ) {
      throw Error('敌舰参数异常 ' + key);
    }
  }
  for (const id of Object.keys(data.radii)) {
    if (!data.radii[id] || typeof data.radii[id] !== 'object' || Array.isArray(data.radii[id]))
      throw Error('半径表异常');
    for (const d of Object.values(data.radii[id])) {
      if (d !== -1 && (!valid(d, 99) || !d)) throw Error('半径异常 ' + id);
    }
  }
}

// For regular maps only. Event packages carry independent maps and encounter scopes.
export function checkRouteFactors(data: Catalog, atlas: RouteAtlas): void {
  checkCatalog(data);
  if (data.source.length > 160 || /[\u0000-\u001f\u007f]/.test(data.source)) throw Error('制空来源异常');
  for (const map of atlas.maps) {
    for (const node of map.nodes) {
      for (const row of node.enemies) {
        for (const id of row.main.concat(row.escort)) {
          if (!data.ships[String(id)]) throw Error('缺少敌舰参数 #' + id);
        }
      }
    }
  }
  for (const id of Object.keys(data.radii)) {
    const map = atlas.maps.find(m => m.id === id);
    if (!map || Object.keys(data.radii[id]).some(key => !map.nodes.some(n => n.id === key))) {
      throw Error('未知航程节点 ' + id);
    }
  }
}
