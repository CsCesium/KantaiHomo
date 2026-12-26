import { describe, it, expect } from '@ohos/hypium';
import {
  calcCombinedFleetTP, calcCombinedLoSScore, calcEquipLoSInfo, calcFleetLoS, calcFleetTP,
  calcLoSScore, calcShipLoS, calcShipTP, calcTPForVictory, calcTPNeededToOneClear,
  getBranchCoefficient, getTPBreakdown, LoSFleetType, VictoryRank,
} from '../main/ets/features/calc';

import config from '../main/resources/rawfile/data/route_config.json';
import { installRouteConfig } from '../main/ets/features/routePrediction/configIndex';
import { RouteConfigTable } from '../main/ets/features/routePrediction/configRules';
import { nodeIcon, nodeType } from '../main/ets/features/routePrediction/display';
import { RouteFleet } from '../main/ets/features/routePrediction/fleet';
import transport from '../main/resources/rawfile/data/transport_points.json';
import { installTransportPoints } from '../main/ets/features/calc/transport/transportIndex';
import { TransportTable } from '../main/ets/features/calc/transport/transportRules';
import branches from '../main/resources/rawfile/data/los_branches.json';
import { installLoSBranches } from '../main/ets/features/calc/los/branchIndex';
import { LoSBranchTable } from '../main/ets/features/calc/los/branchRules';

export default function fleetFormulaTest(): void {
  describe('fleetFormulas', () => {
    it('loads route equipment and node styles independently of TP', 0, () => {
      installRouteConfig(JSON.parse(JSON.stringify(config)) as RouteConfigTable);
      const fleet = new RouteFleet([{ type: 2, speed: 10, name: 'DD',
        equipment: [{ id: 68, type: 24 }, { id: 167, type: 46 }, { id: 75, type: 30 }, { id: 42, type: 12 }] }],
        [0, 0, 0, 0]);
      expect(fleet.landing).assertEqual(1);
      expect(fleet.drums).assertEqual(1);
      expect(fleet.radar).assertEqual(1);
      expect(nodeIcon(0, '2')).assertEqual('icons/node/start_2.png');
      expect(nodeType(91)).assertEqual('能动分歧');
    });

    it('uses equipment type and counts patrol improvements even at zero base LoS', 0, () => {
      // CC_jabberwock observed a contribution between 0.84814358 and 0.84933079.
      const hayabusa = calcEquipLoSInfo(491, 26, 0, 2);
      expect(hayabusa.rawContribution > 0.84814358 && hayabusa.rawContribution < 0.84933079).assertTrue();
      expect(calcEquipLoSInfo(254, 6, 2, 0).rawContribution).assertEqual(1.2);
      expect(calcEquipLoSInfo(257, 8, 4, 0).rawContribution).assertEqual(3.2);
      expect(calcEquipLoSInfo(138, 41, 12, 4).improvementCoefficient).assertEqual(1.2);
      expect(calcEquipLoSInfo(101, 33, 0, 4).rawContribution).assertEqual(0);
    });

    it('reads the same node coefficients as the bundled route table', 0, () => {
      installLoSBranches(JSON.parse(JSON.stringify(branches)) as LoSBranchTable);
      expect(getBranchCoefficient('5-2', 'F')).assertEqual(2);
      expect(getBranchCoefficient('6-2', 'I')).assertEqual(3);
    });

    it('scores striking forces against six slots and combined fleets per deck', 0, () => {
      const ship = calcShipLoS(1, 1, 25, 0, []);
      const escaped = calcShipLoS(7, 1, 25, 0, [], true);
      const seven = calcFleetLoS(3, [ship, ship, ship, ship, ship, ship, ship], LoSFleetType.StrikingForce);
      expect(seven.sizeAdjustment).assertEqual(-2);
      const main = calcFleetLoS(1, [ship, escaped]);
      const escort = calcFleetLoS(2, [ship, ship]);
      const combined = calcCombinedLoSScore(main, escort, 1, 113);
      expect(combined.hqLevelPenalty).assertEqual(92);
      expect(combined.losScore).assertEqual(calcLoSScore(main, 1, 113).losScore + calcLoSScore(escort, 1, 113).losScore);
    });

    it('uses live transport equipment classes and counts embedded landing craft once', 0, () => {
      installTransportPoints(JSON.parse(JSON.stringify(transport)) as TransportTable);
      const types = new Map<number, number>([[9999, 24]]);
      const kinu = calcShipTP(1, 487, 3, [9999], false, false, 'Kinu', types);
      const tender = calcShipTP(2, 1, 20, [408, 525]);
      const submarine = calcShipTP(3, 2, 14, []);
      const escaped = calcShipTP(4, 487, 3, [68], false, true);
      const damaged = calcShipTP(5, 487, 3, [68], true);
      const main = calcFleetTP(1, [kinu, tender, submarine, escaped, damaged]);
      expect(kinu.totalTP).assertEqual(18);
      expect(tender.totalTP).assertEqual(17);
      expect(main.baseTP).assertEqual(36);
      expect(main.aVictoryTP).assertEqual(25);
      expect(getTPBreakdown(main).daihatsuTP).assertEqual(16);
      expect(calcFleetTP(1, [kinu, kinu]).baseTP).assertEqual(28);
      const combined = calcCombinedFleetTP(main, calcFleetTP(2, [kinu]));
      expect(combined.combinedBaseTP).assertEqual(46);
      expect(combined.combinedAVictoryTP).assertEqual(32);
    });

    it('rounds A victory once after summing and preserves exact multiples', 0, () => {
      installTransportPoints(JSON.parse(JSON.stringify(transport)) as TransportTable);
      expect(calcTPForVictory(90, VictoryRank.A)).assertEqual(63);
      expect(calcTPNeededToOneClear(63, VictoryRank.A)).assertEqual(90);
      expect(calcTPForVictory(90, VictoryRank.B)).assertEqual(0);
      const dd = calcShipTP(1, 1, 2, []);
      const fleet = calcFleetTP(1, [dd]);
      expect(fleet.aVictoryTP).assertEqual(3);
      expect(calcCombinedFleetTP(fleet, fleet).combinedAVictoryTP).assertEqual(7);
    });
  });
}
