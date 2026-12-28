import { describe, expect, it } from '@ohos/hypium';
import { abilityDelegatorRegistry, Driver, ON, MatchPattern } from '@kit.TestKit';
import window from '@ohos.window';
import { ComponentContent } from '@kit.ArkUI';
import RoutePredictionPage from '../../../main/ets/app/pages/components/info/RoutePredictionPage';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { utf8 } from '../../../main/ets/infra/referenceData';
import { parseRouteAtlas } from '../../../main/ets/features/referenceData/manifest';
import { submitAirBatch } from '../../../main/ets/infra/work/AirBatch';
import { checkRouteFactors } from '../../../main/ets/features/airSimulation/catalogRules';
import { prepare } from '../../../main/ets/features/airSimulation/catalog';
import { Draft, Position, draftKey, effective, move, restore } from '../../../main/ets/features/airSimulation/inventory';
import { Catalog, Force, Journey, Plane } from '../../../main/ets/features/airSimulation/model';
import { Pair, Runner } from '../../../main/ets/features/airSimulation/runner';
import type { GameState } from '../../../main/ets/features/state/type';

class SheetOptions {
  height: string = '85%';
}

@Builder
function routeSheet(options: SheetOptions) {
  RoutePredictionPage().width('100%').height(options.height)
}

export default function airSimulationTest() {
  describe('AirSimulation', () => {
    it('isolates virtual equipment and persisted drafts by account', 0, () => {
      const state = { admiral: { memberId: 77 }, slotItemIndex: new Map<number, number>([[22, 101]]),
        slotItemEquipTypes: new Map<number, number>([[101, 6]]) } as GameState;
      const slot: Position = { key: 's1/1', label: 'test', equipped: 11, ship: 101,
        type: 11, subclass: 0, extra: false, base: false, capacity: 36 };
      const draft: Draft = restore(77);
      const edited = move(state, [slot], draft, slot.key, 22, { capacities: {}, classes: { '11': { '6': 1 } } });
      expect(effective(slot, edited.edits)).assertEqual(22);
      expect(slot.equipped).assertEqual(11);
      expect(draft.edits.length).assertEqual(0);
      const json = JSON.stringify(edited);
      expect(restore(77, json).edits.length).assertEqual(1);
      expect(restore(78, json).edits.length).assertEqual(0);
      expect(draftKey(77) === draftKey(78)).assertFalse();
    });

    it('runs the 6-5 route offline in taskpool and reuses a completed simulation', 0, async () => {
      const manager = abilityDelegatorRegistry.getAbilityDelegator().getAppContext().resourceManager;
      const atlas = await parseRouteAtlas(utf8(await manager.getRawFileContent('data/routes.json')));
      const factors = JSON.parse(utf8(await manager.getRawFileContent('data/air_factors.json'))) as Catalog;
      checkRouteFactors(factors, atlas);
      const map = atlas.maps.find(m => m.id === '6-5');
      if (!map) throw Error('Missing 6-5');
      const journey: Journey = { map, path: ['1', 'A', 'C', 'D', 'G', 'M'], stage: 1, hq: 120, formations: {} };
      const power: number[] = [];
      for (let n = 0; n <= 36; n++) power.push(Math.floor(Math.sqrt(n) * 12));
      const fighter: Plane = { label: 'test', owner: '1', type: 6, count: 36, power };
      const force: Force = { planes: [fighter], guns: [{ weight: 50, fleet: 8 }], cuts: [],
        bases: [], combined: false, warnings: [] };
      const plan = prepare(journey, force, factors);
      expect(plan.blocked).assertEqual('');
      expect(plan.battles.length).assertEqual(5);
      const runner = new Runner(submitAirBatch, 0);
      let preview = -1;
      let history = 0;
      let maximum = 0;
      const start = Date.now();
      await runner.run(plan, (pair: Pair) => {
        history = pair.history.trials;
        maximum = pair.maximum.trials;
        if (history === 1000) preview = Date.now() - start;
      });
      const elapsed = Date.now() - start;
      expect(preview >= 0).assertTrue();
      expect(history).assertEqual(10000);
      expect(maximum).assertEqual(10000);
      let hits = 0;
      await runner.run(plan, (pair: Pair) => {
        expect(pair.history.trials).assertEqual(10000);
        hits++;
      });
      expect(hits).assertEqual(1);
      hilog.info(0x1357, 'AirAcceptance', '6-5 previewMs=%{public}d totalMs=%{public}d', preview, elapsed);
      runner.cancel(true);
    });

    // Exercise the production component above the launcher without opening the game WebView.
    const parameters = abilityDelegatorRegistry.getArguments().parameters;
    if (parameters['-s airUi'] === '1' || parameters['airUi'] === '1') {
      it('opens air simulation from the route sheet and returns without a game session', 0, async () => {
        const delegator = abilityDelegatorRegistry.getAbilityDelegator();
        await delegator.startAbility({ bundleName: 'io.github.cesium.kchomo', abilityName: 'EntryAbility' });
        const driver = Driver.create();
        await driver.delayMs(1400);
        const ability = await delegator.getCurrentTopAbility();
        const main = await window.getLastWindow(ability.context);
        const prompt = main.getUIContext().getPromptAction();
        const sheet = new ComponentContent<SheetOptions>(main.getUIContext(), wrapBuilder(routeSheet), new SheetOptions());
        await prompt.openCustomDialog(sheet, { autoCancel: false });
        try {
          const open = await driver.waitForComponent(ON.text('制空模拟'), 10000);
          await open.click();
          const back = await driver.waitForComponent(ON.text('返回 ', MatchPattern.STARTS_WITH), 5000);
          await driver.assertComponentExist(ON.text('请先同步母港', MatchPattern.CONTAINS));
          await back.click();
          await driver.waitForComponent(ON.text('制空模拟'), 5000);
          await driver.assertComponentExist(ON.text('航线预测'));
        } finally {
          await prompt.closeCustomDialog(sheet);
          sheet.dispose();
        }
      });
    }
  });
}
