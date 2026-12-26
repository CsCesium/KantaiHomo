import { describe, expect, it } from '@ohos/hypium';
import { abilityDelegatorRegistry } from '@kit.TestKit';
import fs from '@ohos.file.fs';
import BuildProfile from 'BuildProfile';
import { initializeAvatarResources } from '../../../main/ets/features/game/shipAvatar';
import { setAppContext } from '../../../main/ets/infra/appContext';
import { encode, replaceBytes } from '../../../main/ets/infra/referenceData';
import { aaciDataReady, loadAaciData, loadDamageScenarios, loadEquipmentClassification, loadEquipmentGroups,
  loadExpeditions, loadLoSBranches, loadOpeningAsw, loadQuestTables, loadRemodel, loadRouteConfig, loadRoutes,
  loadSpecialAttacks, loadTransportPoints, referenceStatus, SessionStatus } from '../../../main/ets/features/referenceData';
import { referenceChannel } from '../../../main/ets/features/referenceData/manifest';
import { refreshAll, RemodelStore } from '../../../main/ets/features/referenceData/store';

export default function referenceReadinessTest() {
  describe('ReferenceReadiness', () => {
    it('loads all fourteen groups and resolves the selected data without checking the network', 0, async () => {
      // Preferences requires a native module context, not the test delegator's wrapper.
      const context = abilityDelegatorRegistry.getAbilityDelegator().getAppContext();
      setAppContext(context.createModuleContext('entry'));
      initializeAvatarResources(BuildProfile.BUNDLED_AVATARS);
      const info = await referenceStatus();
      if (!info.avatars.version) {
        expect(info.avatars.source).assertEqual(BuildProfile.BUNDLED_AVATARS ? '随包' : '舰名');
      }
      const groups: SessionStatus[] = [info.quests, info.equipment, info.equipmentDisplay, info.expeditions,
        info.routes, info.openingAsw, info.aaciShips, info.aaciParameters, info.specialAttacks, info.losBranches,
        info.transportPoints, info.damageScenarios, info.routeConfig];
      expect(info.count > 0).assertTrue();
      expect(groups.length).assertEqual(13);
      for (const group of groups) {
        expect(group.count > 0 && group.version.length > 0 && group.source !== '不可用').assertTrue();
      }

      const remodel = await loadRemodel();
      expect(remodel.source).assertEqual(info.source);
      expect(remodel.data.count).assertEqual(info.count);
      const quests = await loadQuestTables();
      expect(quests.goals.quests.length).assertEqual(info.quests.count);
      expect(quests.formations.length).assertEqual(info.quests.formations);
      expect((await loadExpeditions()).missions.length).assertEqual(info.expeditions.count);
      expect((await loadRoutes()).maps.length).assertEqual(info.routes.count);
      const display = await loadEquipmentGroups();
      if (info.equipmentDisplay.source === '随包') expect(display.inventoryKey(1)).assertEqual('i-1');

      await loadEquipmentClassification();
      expect((await loadOpeningAsw()) !== null).assertTrue();
      expect(await loadAaciData()).assertTrue();
      expect(aaciDataReady()).assertTrue();
      expect(await loadSpecialAttacks()).assertTrue();
      expect(await loadLoSBranches()).assertTrue();
      expect(await loadTransportPoints()).assertTrue();
      expect(await loadDamageScenarios()).assertTrue();
      expect(await loadRouteConfig()).assertTrue();
    });

    // No public requests by default. Run only against the published channel, never a private preview.
    const parameters = abilityDelegatorRegistry.getArguments().parameters;
    if (parameters['-s e2Live'] === '1' || parameters['e2Live'] === '1') {
      it('downloads the build channel in isolation and repairs a damaged object after a cold start', 0, async () => {
        const context = abilityDelegatorRegistry.getAbilityDelegator().getAppContext();
        const root = await fs.mkdtemp(context.cacheDir + '/reference-live-XXXXXX');
        try {
          const empty = new RemodelStore(root, BuildProfile.VERSION_CODE);
          expect((await empty.snapshot()) === null).assertTrue();
          await refreshAll([empty]);
          const active = (await empty.snapshot())!;
          expect(active.data.count > 0).assertTrue();
          const revision = active.manifest.revision;
          const checked = (await empty.status()).checkedAt;
          expect(checked > 0).assertTrue();

          const warm = new RemodelStore(root, BuildProfile.VERSION_CODE);
          expect((await warm.snapshot())?.manifest.digest).assertEqual(active.manifest.digest);
          expect(warm.due()).assertFalse();
          await refreshAll([warm]);
          expect((await warm.status()).checkedAt).assertEqual(checked);
          await warm.rollback(revision, 0);
          const held = new RemodelStore(root, BuildProfile.VERSION_CODE);
          expect((await held.snapshot()) === null).assertTrue();
          expect((await held.status()).skippedRevision).assertEqual(revision);
          await held.resume(revision);
          expect((await held.snapshot())?.manifest.digest).assertEqual(active.manifest.digest);

          await replaceBytes(root + referenceChannel().cachePrefix + 'objects/' + active.manifest.object.sha256, encode('bad'));
          const damaged = new RemodelStore(root, BuildProfile.VERSION_CODE);
          expect((await damaged.snapshot()) === null).assertTrue();
          expect((await damaged.status()).pendingRevision).assertEqual(revision);
          expect(damaged.due()).assertTrue();
          await refreshAll([damaged]);
          const fresh = await new RemodelStore(root, BuildProfile.VERSION_CODE).snapshot();
          expect(fresh?.manifest.digest).assertEqual(active.manifest.digest);
          expect(fresh?.data.count).assertEqual(active.data.count);
        } finally {
          await fs.rmdir(root);
        }
      });
    }
  });
}
