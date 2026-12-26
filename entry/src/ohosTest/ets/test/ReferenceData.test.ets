import { describe, expect, it } from '@ohos/hypium';
import { abilityDelegatorRegistry } from '@kit.TestKit';
import fs from '@ohos.file.fs';
import { setAppContext } from '../../../main/ets/infra/appContext';
import { encode, replaceBytes, utf8 } from '../../../main/ets/infra/referenceData';
import { parseRemodel } from '../../../main/ets/domain/models/remodel';
import { bundledEquipment, bundledExpeditions, bundledQuests } from '../../../main/ets/features/referenceData';
import { evaluateExpedition, expeditionConditionLines } from '../../../main/ets/features/expedition/expeditionCheck';
import { ExpeditionTable, validateExpeditions } from '../../../main/ets/features/expedition/expeditionRules';
import { expeditionFleet } from './expeditionFixture';
import { EquipmentIndex } from '../../../main/ets/features/panel/equipmentClassification';
import type { EquipmentRules } from '../../../main/ets/features/panel/equipmentRules';
import { validateQuestTables } from '../../../main/ets/features/quests/tables';
import { QuestCounter } from '../../../main/ets/features/quests/counter';
import { authenticate, checkCandidate, parseRouteAtlas, readChannel } from '../../../main/ets/features/referenceData/manifest';
import { RemodelStore, RouteConfigStore } from '../../../main/ets/features/referenceData/store';
import { SIGNED_BETA_V1 } from './betaFixture';

export default function referenceDataTest() {
  describe('ReferenceData', () => {
    it('accepts new local encounter counts and rejects a modified route graph', 0, async () => {
      const context = abilityDelegatorRegistry.getAbilityDelegator().getAppContext();
      const bytes = await context.resourceManager.getRawFileContent('data/routes.json');
      const atlas = await parseRouteAtlas(utf8(bytes));
      expect(atlas.maps.length).assertEqual(37);
      const sample = atlas.maps[0].nodes[1].enemies[0];
      sample.count++;
      const updated = await parseRouteAtlas(JSON.stringify(atlas));
      expect(updated.maps[0].nodes[1].enemies[0].count).assertEqual(sample.count);
      atlas.maps[0].nodes[1].x++;
      let rejected = false;
      try { await parseRouteAtlas(JSON.stringify(atlas)); } catch (_) { rejected = true; }
      expect(rejected).assertTrue();
    });

    it('checks and displays expedition alternatives with a local synthetic fleet', 0, async () => {
      setAppContext(abilityDelegatorRegistry.getAbilityDelegator().getAppContext());
      const table = await bundledExpeditions();
      expect(table.missions.length).assertEqual(65);
      const copy = JSON.parse(JSON.stringify(table)) as ExpeditionTable;
      const req = copy.missions.find(row => row.id === 4)!;
      const fleet = expeditionFleet();
      expect(evaluateExpedition(req, 2, fleet).ok).assertTrue();
      expect(expeditionConditionLines(req).filter(line => line.startsWith('方案')).length).assertEqual(6);
      req.required_shiptype_schemes = [[{ shiptype: [2], count: 3 }]];
      validateExpeditions(copy);
      expect(evaluateExpedition(req, 2, fleet).ok).assertFalse();
      expect(expeditionConditionLines(req).join(' ').includes('驱逐3')).assertTrue();
      expect(evaluateExpedition(table.missions.find(row => row.id === 4)!, 2, fleet).ok).assertTrue();
    });

    it('builds isolated equipment indexes and rejects conflicting resistance tiers', 0, async () => {
      setAppContext(abilityDelegatorRegistry.getAbilityDelegator().getAppContext());
      const rules = await bundledEquipment();
      const baseline = new EquipmentIndex(rules);
      expect(baseline.depthCharge(226)).assertTrue();
      expect(baseline.depthCharge(44)).assertFalse();
      expect(baseline.landAttack(319, 0, 0, '')).assertTrue();
      expect(baseline.resistanceType(319, 0, 0, '')).assertEqual(1);
      expect(baseline.resistanceType(561, 0, 0, '')).assertEqual(5);
      const alternative = JSON.parse(JSON.stringify(rules)) as EquipmentRules;
      alternative.equipmentGroups.depthCharge.includeMasterIds.push(9999);
      const changed = new EquipmentIndex(alternative);
      expect(changed.depthCharge(9999)).assertTrue();
      expect(baseline.depthCharge(9999)).assertFalse();
      alternative.equipmentGroups.antiAirResistanceType2.includeMasterIds.push(561);
      let rejected = false;
      try { new EquipmentIndex(alternative); } catch (_) { rejected = true; }
      expect(rejected).assertTrue();
      expect(changed.resistanceType(561, 0, 0, '')).assertEqual(5);
    });

    it('loads all bundled quest tables and rejects an incomplete group', 0, async () => {
      setAppContext(abilityDelegatorRegistry.getAbilityDelegator().getAppContext());
      const tables = await bundledQuests();
      expect(tables.goals.quests.length).assertEqual(425);
      expect(tables.formations.length).assertEqual(348);
      expect(Object.keys(tables.nations).length).assertEqual(5);
      expect(new QuestCounter(tables.goals.quests).goals(503).length).assertEqual(1);
      let rejected = false;
      try {
        validateQuestTables({ goals: tables.goals, formations: tables.formations, nations: {}, license: tables.license });
      } catch (_) { rejected = true; }
      expect(rejected).assertTrue();
    });

    it('accepts the Windows CNG signature with HarmonyOS cryptoFramework', 0, async () => {
      const verified = await authenticate(SIGNED_BETA_V1, 1000011);
      expect(verified.revision).assertEqual(1);
      expect(verified.object.bytes).assertEqual(191731);
      expect(verified.digest).assertEqual('0053c276d8769f1d4e5418e71fd6063841f5942944a1a8dbec7521dc0ca6f7a6');
      checkCandidate(verified, null, verified.expiresAt - 1);
    });

    it('rejects a changed signed payload', 0, async () => {
      let rejected = false;
      try {
        // Change only revision 1 to 2, leaving schema and channel valid.
        await authenticate(SIGNED_BETA_V1.replace('cmV2aXNpb24iOjEs', 'cmV2aXNpb24iOjIs'), 1000011);
      } catch (_) {
        rejected = true;
      }
      expect(rejected).assertTrue();
    });

    it('keeps optional groups local on r1 and rejects r1 on older clients', 0, async () => {
      const context = abilityDelegatorRegistry.getAbilityDelegator().getAppContext();
      const root = await fs.mkdtemp(context.cacheDir + '/reference-compat-XXXXXX');
      try {
        const signed = await readChannel(SIGNED_BETA_V1);
        const optional = new RouteConfigStore(root, 1000011);
        await optional.refresh(false, Promise.resolve(signed));
        expect((await optional.snapshot()) === null).assertTrue();
        expect((await optional.trusted()) === null).assertTrue();

        const old = new RemodelStore(root, 1000010);
        let rejected = false;
        try { await old.refresh(false, Promise.resolve(signed)); } catch (_) { rejected = true; }
        expect(rejected).assertTrue();
        expect((await old.trusted()) === null).assertTrue();
        expect(old.due()).assertFalse();
      } finally {
        await fs.rmdir(root);
      }
    });

    it('restores a verified snapshot offline and rejects corrupt cache files', 0, async () => {
      // The test ability runs separately from EntryAbility. Only use its own fresh temp directory.
      const context = abilityDelegatorRegistry.getAbilityDelegator().getAppContext();
      // The installed app may already have selected a newer Beta table.
      const bundled = parseRemodel(utf8(await context.resourceManager.getRawFileContent('data/improvement.json')));
      expect(bundled.count).assertEqual(372);
      const manifest = await authenticate(SIGNED_BETA_V1, 1000011);
      const root = await fs.mkdtemp(context.cacheDir + '/a4-cache-XXXXXX');
      const dir = root + '/reference-data/beta/v1/';
      const object = dir + 'objects/' + manifest.object.sha256;
      const index = encode(JSON.stringify({ envelope: SIGNED_BETA_V1, checkedAt: 0 }));
      try {
        // Beta r1 was signed over the compact form of the original bundled fallback.
        await replaceBytes(object, encode(JSON.stringify(bundled)));
        await replaceBytes(dir + 'active.json', index);
        const store = new RemodelStore(root, 1000011);
        const cold = await store.snapshot();
        expect(cold?.data.count).assertEqual(372);
        expect(cold?.previous).assertFalse();
        expect(store.due()).assertTrue();

        let failed = false;
        try { await store.refresh(false, readChannel('{')); } catch (_) { failed = true; }
        expect(failed).assertTrue();
        expect(store.due()).assertFalse();
        expect((await store.snapshot())?.manifest.digest).assertEqual(manifest.digest);
        expect((await store.status()).checkedAt).assertEqual(0);

        await store.rollback(1, 0);
        const held = new RemodelStore(root, 1000011);
        expect((await held.snapshot()) === null).assertTrue();
        const status = await held.status();
        expect(status.skippedRevision).assertEqual(1);
        expect(status.canResume).assertEqual(manifest.expiresAt > Date.now());
        if (status.canResume) {
          await held.resume(1);
          expect((await new RemodelStore(root, 1000011).snapshot())?.manifest.revision).assertEqual(1);
        }

        await replaceBytes(dir + 'previous.json', index);
        await replaceBytes(dir + 'active.json', encode('{'));
        const backup = await new RemodelStore(root, 1000011).snapshot();
        expect(backup?.previous).assertTrue();
        expect(backup?.manifest.revision).assertEqual(1);

        await replaceBytes(object, encode('truncated'));
        const corrupt = new RemodelStore(root, 1000011);
        expect((await corrupt.snapshot()) === null).assertTrue();
        expect((await corrupt.status()).pendingRevision).assertEqual(1);
        expect(corrupt.due()).assertTrue();
      } finally {
        await fs.rmdir(root);
      }
    });
  });
}
