import { EquipmentTables, ApiMstShipRaw, ApiMstSlotitemRaw, ApiMstMissionRaw, ApiMstShipgraphRaw, ApiMstUseitemRaw } from '../models/api/start2';
import { PayloadEvent } from './type';

export type ShipMasterCatalogEvent     = PayloadEvent<'SHIP_MASTER_CATALOG',     ApiMstShipRaw[]>
export type SlotItemMasterCatalogEvent = PayloadEvent<'SLOTITEM_MASTER_CATALOG', ApiMstSlotitemRaw[]>
export type MissionMasterCatalogEvent  = PayloadEvent<'MISSION_MASTER_CATALOG',  ApiMstMissionRaw[]>
export type UseItemMasterCatalogEvent  = PayloadEvent<'USEITEM_MASTER_CATALOG',  ApiMstUseitemRaw[]>

export interface ShipGraphCatalogPayload {
  graphs: ApiMstShipgraphRaw[];
  serverBase: string;
}
export type ShipGraphCatalogEvent = PayloadEvent<'SHIP_GRAPH_CATALOG', ShipGraphCatalogPayload>

export type EquipmentTablesEvent = PayloadEvent<'EQUIPMENT_TABLES', EquipmentTables>

export type AnyStart2Evt =
  | EquipmentTablesEvent
  | ShipMasterCatalogEvent
  | SlotItemMasterCatalogEvent
  | MissionMasterCatalogEvent
  | UseItemMasterCatalogEvent
  | ShipGraphCatalogEvent;
