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
import { AaciParameterStore, AaciShipStore, DamageScenarioStore, EquipmentDisplayStore, EquipmentStore,
  ExpeditionStore, LoSBranchStore, OpeningAswStore, QuestStore, refreshAll, RemodelStore, RouteConfigStore,
  RouteStore, SpecialAttackStore, TransportStore } from '../../../main/ets/features/referenceData/store';

// Read through the same stores as startup, but never write to the user's filesDir.
class StableStores {
  readonly remodel: RemodelStore;
  readonly quests: QuestStore;
  readonly equipment: EquipmentStore;
  readonly display: EquipmentDisplayStore;
  readonly opening: OpeningAswStore;
  readonly ships: AaciShipStore;
  readonly parameters: AaciParameterStore;
  readonly special: SpecialAttackStore;
  readonly los: LoSBranchStore;
  readonly transport: TransportStore;
  readonly damage: DamageScenarioStore;
  readonly config: RouteConfigStore;
  readonly expeditions: ExpeditionStore;
  readonly routes: RouteStore;

  constructor(root: string) {
    const version = BuildProfile.VERSION_CODE;
    this.remodel = new RemodelStore(root, version);
    this.quests = new QuestStore(root, version);
    this.equipment = new EquipmentStore(root, version);
    this.display = new EquipmentDisplayStore(root, version);
    this.opening = new OpeningAswStore(root, version);
    this.ships = new AaciShipStore(root, version);
    this.parameters = new AaciParameterStore(root, version);
    this.special = new SpecialAttackStore(root, version);
    this.los = new LoSBranchStore(root, version);
    this.transport = new TransportStore(root, version);
    this.damage = new DamageScenarioStore(root, version);
    this.config = new RouteConfigStore(root, version);
    this.expeditions = new ExpeditionStore(root, version);
    this.routes = new RouteStore(root, version);
  }

  async update(): Promise<void> {
    await refreshAll([this.remodel, this.quests, this.equipment, this.display, this.opening, this.ships,
      this.parameters, this.special, this.los, this.transport, this.damage, this.config, this.expeditions, this.routes]);
  }

  async verify(digest: string): Promise<void> {
    expect((await this.remodel.snapshot())?.manifest.digest).assertEqual(digest);
    expect((await this.quests.snapshot())?.manifest.digest).assertEqual(digest);
    expect((await this.equipment.snapshot())?.manifest.digest).assertEqual(digest);
    expect((await this.display.snapshot())?.manifest.digest).assertEqual(digest);
    expect((await this.opening.snapshot())?.manifest.digest).assertEqual(digest);
    expect((await this.ships.snapshot())?.manifest.digest).assertEqual(digest);
    expect((await this.parameters.snapshot())?.manifest.digest).assertEqual(digest);
    expect((await this.special.snapshot())?.manifest.digest).assertEqual(digest);
    expect((await this.los.snapshot())?.manifest.digest).assertEqual(digest);
    expect((await this.transport.snapshot())?.manifest.digest).assertEqual(digest);
    expect((await this.damage.snapshot())?.manifest.digest).assertEqual(digest);
    expect((await this.config.snapshot())?.manifest.digest).assertEqual(digest);
    expect((await this.expeditions.snapshot())?.manifest.digest).assertEqual(digest);
    expect((await this.routes.snapshot())?.manifest.digest).assertEqual(digest);
  }
}

async function verifyStableCache(root: string): Promise<void> {
  expect(referenceChannel().name).assertEqual('stable');
  const initial = new StableStores(root);
  expect((await initial.remodel.snapshot()) === null).assertTrue();
  await initial.update();
  const active = (await initial.remodel.snapshot())!;
  const revision = active.manifest.revision;
  const digest = active.manifest.digest;
  expect(revision > 0).assertTrue();
  const groups = Object.keys(active.manifest.groups).filter(name => name !== 'avatars');
  expect(groups.length).assertEqual(14);
  await initial.verify(digest);

  // Reopen from disk before making any more network requests.
  const cold = new StableStores(root);
  await cold.verify(digest);
  expect(cold.remodel.due()).assertFalse();
  const hash = (await cold.routes.snapshot())!.manifest.object.sha256;
  const checked = (await cold.remodel.status()).checkedAt;
  expect(checked > 0).assertTrue();
  await cold.update();
  expect((await cold.remodel.status()).checkedAt).assertEqual(checked);
  const retained = root + referenceChannel().cachePrefix + 'objects/' + active.manifest.object.sha256;
  const before = await fs.stat(retained);
  await cold.quests.rollback(revision, 0);
  const held = new QuestStore(root, BuildProfile.VERSION_CODE);
  expect((await held.snapshot()) === null).assertTrue();
  expect((await held.status()).skippedRevision).assertEqual(revision);
  expect((await cold.routes.snapshot())?.manifest.digest).assertEqual(digest);
  await held.resume(revision);
  expect((await new QuestStore(root, BuildProfile.VERSION_CODE).snapshot())?.manifest.digest).assertEqual(digest);

  await replaceBytes(root + referenceChannel().cachePrefix + 'routes/objects/' + hash, encode('truncated'));
  const damaged = new StableStores(root);
  expect((await damaged.routes.snapshot()) === null).assertTrue();
  expect((await damaged.routes.status()).pendingRevision).assertEqual(revision);
  await damaged.update();
  await new StableStores(root).verify(digest);
  const after = await fs.stat(retained);
  expect(after.ino).assertEqual(before.ino);
  expect(after.mtime).assertEqual(before.mtime);
}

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
    if (parameters['-s f3Live'] === '1' || parameters['f3Live'] === '1') {
      it('verifies Stable HTTPS for all fourteen groups, restores offline and repairs routes', 0, async () => {
        const context = abilityDelegatorRegistry.getAbilityDelegator().getAppContext();
        const root = await fs.mkdtemp(context.cacheDir + '/stable-live-XXXXXX');
        try {
          await verifyStableCache(root);
        } finally {
          await fs.rmdir(root);
        }
      });
    }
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
