// Runs the app's TypeScript against real signatures with HarmonyOS API shims.
// Set KH_VERIFY_LIVE_BETA=1 for the optional anonymous Pages integration test.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { crc32, deflateSync } = require('node:zlib');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');
const main = path.resolve(__dirname, '../entry/src/main');
const source = require('../entry/src/main/resources/rawfile/data/improvement.json');
const version = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../AppScope/app.json5'))).app.versionCode;
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const cache = new Map();

function compile(file, imports = {}, probes = '') {
  if (!cache.has(file)) {
    const text = fs.readFileSync(path.join(main, 'ets', file + '.ts'), 'utf8');
    cache.set(file, ts.transpileModule(text, {
      compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    }).outputText);
  }
  const exports = {};
  vm.runInNewContext(cache.get(file) + '\n' + probes, { exports, ArrayBuffer, Uint8Array, Date,
    require(name) { assert.ok(name in imports, 'Unexpected import ' + name); return imports[name]; },
  }, { filename: file + '.ts' });
  return exports;
}

const model = compile('domain/models/remodel');
const equipmentRules = compile('features/panel/equipmentRules');
const displayRules = compile('features/panel/equipmentDisplayRules');
const displayGroups = compile('features/panel/equipmentGroups');
const displayTable = require('../entry/src/main/resources/rawfile/data/equipment_groups.json');
const aswRules = compile('features/panel/openingAswRules');
const aaciRules = compile('features/calc/aaci/shipRules');
const aaciModule = () => compile('features/calc/aaci/shipIndex', { './shipRules': aaciRules });
const aaciTable = require('../entry/src/main/resources/rawfile/data/aaci_ships.json');
const parameterRules = compile('features/calc/aaci/parameterRules');
const parameterModule = () => compile('features/calc/aaci/aaci_types', { './parameterRules': parameterRules });
const parameterTable = require('../entry/src/main/resources/rawfile/data/aaci_parameters.json');
const specialRules = compile('features/calc/rate/specialAttackRules');
const specialModule = () => compile('features/calc/rate/specialAttackIndex', { './specialAttackRules': specialRules });
const specialTable = require('../entry/src/main/resources/rawfile/data/special_attacks.json');
const tpRules = compile('features/calc/transport/transportRules');
const tpModule = () => compile('features/calc/transport/transportIndex', { './transportRules': tpRules });
const tpTable = require('../entry/src/main/resources/rawfile/data/transport_points.json');
const scenarioRules = compile('features/calc/damage/scenarioRules');
const scenarioModule = () => compile('features/calc/damage/scenarioIndex', { './scenarioRules': scenarioRules });
const scenarioTable = require('../entry/src/main/resources/rawfile/data/damage_scenarios.json');
const configRules = compile('features/routePrediction/configRules');
const configModule = () => compile('features/routePrediction/configIndex', { './configRules': configRules });
const configTable = require('../entry/src/main/resources/rawfile/data/route_config.json');
const losRules = compile('features/calc/los/branchRules');
const losModule = () => compile('features/calc/los/branchIndex', { './branchRules': losRules });
const losTable = require('../entry/src/main/resources/rawfile/data/los_branches.json');
const aswModule = compile('features/panel/openingAswIndex', { './openingAswRules': aswRules });
const aswTable = require('../entry/src/main/resources/rawfile/data/opening_asw.json');
const expeditionRules = compile('features/expedition/expeditionRules');
const routeRules = compile('features/routePrediction/atlasRules');
const avatarRules = compile('features/game/avatarIndex');
const avatarPolicy = compile('features/game/shipAvatar', { './avatarIndex': avatarRules });
avatarPolicy.initializeAvatarResources(true); // Legacy full build used by the comparison tests.
const routeAtlas = require('../entry/src/main/resources/rawfile/data/routes.json');
const expeditionTable = require('../entry/src/main/resources/rawfile/data/expedition_req.json');
const originalEquipment = require('../entry/src/main/resources/rawfile/data/equipment_classification.json');
const panelModule = () => compile('features/panel/equipmentClassification', { './equipmentRules': equipmentRules });
const base = 'https://cscesium.github.io/KantaiHomo-Resources-Pages/';
const manifestUrl = base + 'channels/beta/v1/manifest.json';
const keys = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

function makeRelease(revision, change = 0, edit = () => {}, editTable = () => {}) {
  const table = structuredClone(source);
  table.equipment[0].base[0] += change;
  editTable(table);
  const bytes = Buffer.from(JSON.stringify(table));
  const hash = sha(bytes);
  const payload = {
    channel: 'beta', schema: 1, revision, expiresAt: '2099-01-01T00:00:00.000Z',
    groups: { remodel: { schema: 1, minVersionCode: 1000011, requires: ['remodel.v1'],
      sourceDate: table.fetchedAt, objects: { improvement: { bytes: bytes.length, sha256: hash } } } },
  };
  edit(payload);
  const body = Buffer.from(JSON.stringify(payload));
  const envelope = Buffer.from(JSON.stringify({
    keyId: 'beta-bd64ce495cc35418', payloadBase64: body.toString('base64'),
    signatureBase64: crypto.sign('sha256', body, keys.privateKey).toString('base64'),
  }));
  return { bytes, hash, envelope };
}

function harness(t, bundledAvatars = true, debug = true) {
  const policy = compile('features/game/shipAvatar', { './avatarIndex': avatarRules });
  policy.initializeAvatarResources(bundledAvatars);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kh-client-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'reference-data', debug ? 'beta' : 'stable', 'v1');
  const state = { requests: [], destroyed: 0, failRename: '', installedVersion: version, avatarReads: [] };
  const io = {
    OpenMode: { CREATE: fs.constants.O_CREAT, WRITE_ONLY: fs.constants.O_WRONLY, TRUNC: fs.constants.O_TRUNC, READ_ONLY: 0 },
    access: fs.existsSync, mkdir: p => fs.mkdirSync(p, { recursive: true }),
    open: (p, mode) => ({ fd: fs.openSync(p, mode) }), close: fs.closeSync, stat: fs.fstatSync,
    read: (fd, buf) => fs.readSync(fd, Buffer.from(buf)),
    write: (fd, buf) => fs.writeSync(fd, Buffer.from(buf)), fsync: fs.fsyncSync,
    rename: (a, b) => {
      if (state.failRename && b.endsWith(state.failRename)) throw new Error('Simulated interruption');
      fs.renameSync(a, b);
    },
    listFile: fs.readdirSync, unlink: fs.unlinkSync,
    lstat: fs.lstatSync, utimes: (file, time) => fs.utimesSync(file, new Date(time), new Date(time)),
  };
  const http = {
    HttpDataType: { ARRAY_BUFFER: 3 }, RequestMethod: { GET: 'GET' },
    createHttp: () => ({
      async request(url, options) {
        state.requests.push(url);
        assert.equal(options.maxRedirects, 0);
        assert.equal(options.usingCache, false);
        assert.equal(options.header, undefined);
        assert.equal(options.method, 'GET');
        assert.equal(options.expectDataType, 3);
        if (state.loopback) {
          assert.ok(url.startsWith(base));
          const target = new URL(url.slice(base.length), state.loopback.base);
          assert.equal(target.hostname, '127.0.0.1');
          return new Promise((resolve, reject) => {
            require('node:https').get(target, { ca: state.loopback.ca, agent: false }, res => {
              const chunks = [];
              res.on('data', chunk => chunks.push(chunk));
              res.on('error', reject);
              res.on('end', () => {
                const bytes = Buffer.concat(chunks);
                if (bytes.length > options.maxLimit) return reject(new Error('Response over limit'));
                resolve({ responseCode: res.statusCode, result: Uint8Array.from(bytes).buffer });
              });
            }).on('error', reject);
          });
        }
        if (state.live) {
          const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
          return { responseCode: response.status, result: await response.arrayBuffer() };
        }
        if (state.preview) {
          const contents = state.preview.get(url);
          assert(contents && contents.length <= options.maxLimit, 'Unexpected preview request ' + url);
          return { responseCode: 200, result: Uint8Array.from(contents).buffer };
        }
        if (state.wait) await state.wait;
        if (!state.release) throw new Error('offline');
        const { bytes, hash, envelope } = state.release;
        const manifest = url === (debug ? manifestUrl : base + 'channels/stable/v1/manifest.json');
        const image = state.images?.get(url);
        if (image) {
          assert.equal(options.maxLimit, image.length);
          if (state.onImage) await state.onImage(url);
          return { responseCode: 200, result: Uint8Array.from(state.corruptImage || image).buffer };
        }
        if (state.release.avatarHash && url === base + 'objects/sha256/' + state.release.avatarHash) {
          assert.equal(options.maxLimit, state.release.avatarIndex.length);
          return { responseCode: 200, result: Uint8Array.from(state.release.avatarIndex).buffer };
        }
        if (state.release.airHash && url === base + 'objects/sha256/' + state.release.airHash) {
          assert.equal(options.maxLimit, state.release.air.length);
          return { responseCode: 200, result: Uint8Array.from(state.badAir || state.release.air).buffer };
        }
        if (state.release.routeHash && url === base + 'objects/sha256/' + state.release.routeHash) {
          assert.equal(options.maxLimit, state.release.atlas.length);
          return { responseCode: 200, result: Uint8Array.from(state.badAtlas || state.release.atlas).buffer };
        }
        if (state.release.expeditionHash && url === base + 'objects/sha256/' + state.release.expeditionHash) {
          assert.equal(options.maxLimit, state.release.expeditions.length);
          const data = state.badExpedition || state.release.expeditions;
          return { responseCode: 200, result: Uint8Array.from(data).buffer };
        }
        if (state.release.tpHash && url === base + 'objects/sha256/' + state.release.tpHash) {
          assert.equal(options.maxLimit, state.release.points.length);
          return { responseCode: 200, result: Uint8Array.from(state.badTP || state.release.points).buffer };
        }
        if (state.release.scenarioHash && url === base + 'objects/sha256/' + state.release.scenarioHash) {
          assert.equal(options.maxLimit, state.release.scenarios.length);
          return { responseCode: 200, result: Uint8Array.from(state.badScenarios || state.release.scenarios).buffer };
        }
        if (state.release.configHash && url === base + 'objects/sha256/' + state.release.configHash) {
          assert.equal(options.maxLimit, state.release.config.length);
          return { responseCode: 200, result: Uint8Array.from(state.badConfig || state.release.config).buffer };
        }
        if (state.release.losHash && url === base + 'objects/sha256/' + state.release.losHash) {
          assert.equal(options.maxLimit, state.release.branches.length);
          return { responseCode: 200, result: Uint8Array.from(state.badLoS || state.release.branches).buffer };
        }
        if (state.release.specialHash && url === base + 'objects/sha256/' + state.release.specialHash) {
          assert.equal(options.maxLimit, state.release.eligibility.length);
          return { responseCode: 200, result: Uint8Array.from(state.badSpecial || state.release.eligibility).buffer };
        }
        if (state.release.parameterHash && url === base + 'objects/sha256/' + state.release.parameterHash) {
          assert.equal(options.maxLimit, state.release.parameters.length);
          return { responseCode: 200, result: Uint8Array.from(state.badParameters || state.release.parameters).buffer };
        }
        if (state.release.aaciHash && url === base + 'objects/sha256/' + state.release.aaciHash) {
          assert.equal(options.maxLimit, state.release.aaci.length);
          return { responseCode: 200, result: Uint8Array.from(state.badAaci || state.release.aaci).buffer };
        }
        if (state.release.aswHash && url === base + 'objects/sha256/' + state.release.aswHash) {
          assert.equal(options.maxLimit, state.release.asw.length);
          return { responseCode: 200, result: Uint8Array.from(state.badAsw || state.release.asw).buffer };
        }
        if (state.release.displayHash && url === base + 'objects/sha256/' + state.release.displayHash) {
          assert.equal(options.maxLimit, state.release.display.length);
          return { responseCode: 200, result: Uint8Array.from(state.badDisplay || state.release.display).buffer };
        }
        if (state.release.equipmentHash && url === base + 'objects/sha256/' + state.release.equipmentHash) {
          assert.equal(options.maxLimit, state.release.rules.length);
          const data = state.badEquipment || state.release.rules;
          return { responseCode: 200, result: Uint8Array.from(data).buffer };
        }
        if (state.release.questHash && url === base + 'objects/sha256/' + state.release.questHash) {
          assert.equal(options.maxLimit, state.release.tables.length);
          const data = state.badQuests || state.release.tables;
          return { responseCode: 200, result: Uint8Array.from(data).buffer };
        }
        if (!manifest) assert.equal(url, base + 'objects/sha256/' + hash);
        assert.equal(options.maxLimit, manifest ? 32768 : bytes.length);
        const body = manifest ? envelope : state.badBytes || bytes;
        return { responseCode: state.status || 200, result: Uint8Array.from(body).buffer };
      },
      destroy() { state.destroyed++; },
    }),
  };
  const util = {
    Base64Helper: class {
      decodeSync(s) { return Buffer.from(s, 'base64'); }
      encodeToStringSync(bytes) { return Buffer.from(bytes).toString('base64'); }
    },
    TextDecoder: { create: (...args) => ({ decodeToString: b => new TextDecoder(...args).decode(b) }) },
    TextEncoder: { create: () => ({ encodeInto: text => new TextEncoder().encode(text) }) },
  };
  const framework = {
    createMd(alg) {
      assert.equal(alg, 'SHA256');
      const hash = crypto.createHash('sha256');
      return { update: b => hash.update(b.data), digest: () => ({ data: hash.digest() }) };
    },
    createAsyKeyGenerator(alg) {
      assert.equal(alg, 'ECC256');
      return { convertKey(blob, privateKey) {
        assert.equal(privateKey, null);
        const pinned = crypto.createPublicKey({ key: blob.data, type: 'spki', format: 'der' });
        return { pubKey: state.realKey ? pinned : keys.publicKey };
      } };
    },
    createVerify(alg) {
      assert.equal(alg, 'ECC256|SHA256');
      let pub;
      return { init(key) { pub = key; }, verify: (bytes, signature) => crypto.verify('sha256', bytes.data, pub, signature.data) };
    },
  };
  const platform = compile('infra/referenceData', {
    '@ohos.util': { default: util }, '@ohos.file.fs': { default: io },
    '@ohos.net.http': { default: http }, '@ohos.security.cryptoFramework': { default: framework },
  });
  const deps = { '../../domain/models/remodel': model, '../../infra/referenceData': platform,
    '../expedition/expeditionRules': expeditionRules,
    '../panel/equipmentDisplayRules': displayRules, '../panel/equipmentGroups': displayGroups,
    '../panel/openingAswRules': aswRules, '../panel/openingAswIndex': aswModule,
    '../calc/aaci/shipRules': aaciRules,
    '../calc/aaci/parameterRules': parameterRules,
    '../calc/rate/specialAttackRules': specialRules,
    '../calc/transport/transportRules': tpRules,
    '../calc/damage/scenarioRules': scenarioRules,
    '../routePrediction/configRules': configRules,
    '../calc/los/branchRules': losRules,
    '../routePrediction/atlasRules': routeRules,
    '../airSimulation/catalogRules': compile('features/airSimulation/catalogRules'),
    '../game/avatarIndex': avatarRules,
    '../quests/tables': compile('features/quests/tables'), '../panel/equipmentRules': equipmentRules };
  const manifest = compile('features/referenceData/manifest', deps);
  manifest.initializeReferenceChannel(debug);
  const store = compile('features/referenceData/store', { ...deps, './manifest': manifest });
  const files = compile('infra/avatarFiles', {
    '@ohos.file.fs': { default: io },
    '@ohos.file.fileuri': { default: { getUriFromPath: p => require('node:url').pathToFileURL(p).href } },
  });
  const avatarCache = compile('features/referenceData/avatarCache', { ...deps, './manifest': manifest,
    '../../infra/avatarFiles': files, '../game/shipAvatar': policy });
  const preferences = new Map();
  const openApp = (panel = panelModule(), aaci = aaciModule(), params = parameterModule(),
    special = specialModule(), los = losModule(), tp = tpModule(), damage = scenarioModule(), route = configModule()) =>
    compile('features/referenceData/index', {
    '../calc/damage/scenarioIndex': damage,
    '../routePrediction/configIndex': route,
    '../calc/transport/transportIndex': tp,
    '../calc/los/branchIndex': los,
    '../calc/rate/specialAttackIndex': special,
    '../calc/aaci/shipIndex': aaci,
    '../calc/aaci/aaci_types': params,
    ...deps, './store': store, './manifest': manifest, './avatarCache': avatarCache, '../panel/equipmentClassification': panel,
    '../game/shipAvatar': policy,
    '../../infra/storage/kv': {
      async kvGetBool(key, fallback) { return preferences.get(key) ?? fallback; },
      async kvSet(key, value) {
        if (state.failPreference) throw new Error('Cannot save preference');
        preferences.set(key, value);
      },
    },
    '../../infra/appContext': { getAppContext: () => ({ filesDir: root, resourceManager: {
      getRawFileContent(name) {
        if (state.missingFiles?.has(name)) throw new Error('Missing ' + name);
        if (state.noDisplay && name === 'data/equipment_groups.json') throw new Error('Missing display table');
        if (state.noAsw && name === 'data/opening_asw.json') throw new Error('Missing opening ASW table');
        if (state.noAaci && name === 'data/aaci_ships.json') throw new Error('Missing AACI ship table');
        if (state.noParameters && name === 'data/aaci_parameters.json') throw new Error('Missing AACI parameters');
        if (state.noSpecial && name === 'data/special_attacks.json') throw new Error('Missing special attacks');
        if (state.noTP && name === 'data/transport_points.json') throw new Error('Missing TP table');
        if (state.noScenarios && name === 'data/damage_scenarios.json') throw new Error('Missing damage scenario table');
        if (state.noConfig && name === 'data/route_config.json') throw new Error('Missing route config table');
        if (state.noLoS && name === 'data/los_branches.json') throw new Error('Missing LoS table');
        if (name.startsWith('ship/avatar/')) {
          state.avatarReads.push(name);
          if (!bundledAvatars) throw new Error('No packaged avatars');
          return fixtureAvatar(Number(path.basename(name, '.png')));
        }
        return fs.readFileSync(path.join(main, 'resources/rawfile', name));
      },
    } }) },
    '@kit.AbilityKit': { bundleManager: { BundleFlag: { GET_BUNDLE_INFO_DEFAULT: 0 },
      getBundleInfoForSelfSync() {
        if (state.noBundleInfo) throw new Error('Bundle metadata unavailable');
        return { versionCode: state.installedVersion };
      } } },
    '@kit.PerformanceAnalysisKit': { hilog: { warn() {} } },
  });
  const restart = () => new store.RemodelStore(root, state.installedVersion);
  const due = () => {
    const file = path.join(dir, 'active.json');
    const index = JSON.parse(fs.readFileSync(file));
    index.checkedAt = 0;
    fs.writeFileSync(file, JSON.stringify(index));
    return restart();
  };
  const avatars = () => new store.AvatarIndexStore(root, state.installedVersion);
  const cache = budget => new avatarCache.AvatarCache(root, async id => fixtureAvatar(id), budget);
  return { state, dir, preferences, ui: openApp(), openApp, restart, due, manifest, avatars, cache, policy };
}

const groupFiles = {
  remodel: 'improvement', quests: 'quest_goals', equipment: 'equipment_classification',
  equipmentDisplay: 'equipment_groups', openingAsw: 'opening_asw', aaciShips: 'aaci_ships',
  aaciParameters: 'aaci_parameters', specialAttacks: 'special_attacks', losBranches: 'los_branches',
  transportPoints: 'transport_points', damageScenarios: 'damage_scenarios', routeConfig: 'route_config',
  expeditions: 'expedition_req', routes: 'routes',
};

test('settings isolate missing bundled tables and retry them without a network connection', async t => {
  const { ui, state } = harness(t);
  state.missingFiles = new Set(Object.values(groupFiles).map(file => 'data/' + file + '.json'));
  const missing = await ui.referenceStatus();
  for (const key of Object.keys(groupFiles)) {
    const group = key === 'remodel' ? missing : missing[key];
    assert.equal(group.source, '不可用', key);
    assert.equal(group.count, 0, key);
    assert.equal(group.revision, 0, key);
  }
  state.missingFiles.clear();
  const fixed = await ui.referenceStatus();
  for (const key of Object.keys(groupFiles)) {
    const group = key === 'remodel' ? fixed : fixed[key];
    assert.equal(group.source, '随包', key);
    assert(group.count > 0, key);
  }
  assert.equal(state.requests.length, 0);
});

test('one missing table does not mask successful checks, offline recovery or other settings', async t => {
  const { ui, state, openApp } = harness(t);
  state.missingFiles = new Set(['data/quest_req.json']);
  state.release = questRelease(2);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.match(ui.referenceFeedback(), /任务资料/);
  const info = await ui.referenceStatus();
  assert.equal(info.quests.source, '不可用');
  assert.equal(info.quests.next, 'Beta r2');
  assert.equal(info.routes.count, 37);
  assert.equal(info.source, 'Beta r2');
  state.release = null;
  const cold = openApp();
  assert.equal((await cold.referenceStatus()).quests.source, 'Beta r2');
  await cold.rollbackReference(2, 0, 'quests');
  assert(cold.referenceFailed());
  assert.equal((await cold.referenceStatus()).quests.revision, 2);
  assert.equal(state.requests.length, 3);
});

test('renewing an unchanged table updates its source without prompting to reopen or restart', async t => {
  for (const [name, release] of Object.entries({
    quests: questRelease, equipment: equipmentRelease, expeditions: expeditionRelease, routeConfig: configRelease,
  })) {
    const { ui, state, openApp } = harness(t);
    state.release = release(2);
    await ui.checkReferenceNow();
    const cold = openApp();
    assert.equal((await cold.referenceStatus())[name].source, 'Beta r2');
    const before = state.requests.length;
    state.release = release(3);
    await cold.checkReferenceNow();
    assert.equal(cold.referenceFailed(), false);
    const renewed = (await cold.referenceStatus())[name];
    assert.equal(renewed.next, '', name);
    assert.equal(renewed.source, 'Beta r3', name);
    assert.equal(renewed.revision, 3, name);
    assert.doesNotMatch(cold.referenceFeedback(), /重启|重新启动|重新打开/);
    assert.equal(state.requests.length, before + 1, name);
  }
});

test('a temporary loss of bundle metadata pins local fallback tables for the entire session', async t => {
  const { ui, state, openApp } = harness(t);
  state.release = questRelease(2, 1);
  await ui.checkReferenceNow();
  const next = openApp();
  state.noBundleInfo = true;
  const bundled = await next.loadQuestTables();
  assert((await next.loadExpeditions()).missions.length > 0);
  await next.loadEquipmentClassification();
  assert.equal((await next.loadRemodel()).source, '随包');
  state.noBundleInfo = false;
  const status = await next.referenceStatus();
  assert.equal(status.quests.source, '随包');
  assert.equal(status.quests.next, 'Beta r2');
  assert.equal((await next.loadQuestTables()), bundled);
  assert.equal((await openApp().referenceStatus()).quests.source, 'Beta r2');
});

test('optional capabilities reject unsupported clients without preventing compatible groups or an upgrade', async t => {
  const { ui, openApp, state } = harness(t);
  state.release = configRelease(2, undefined, g => g.minVersionCode = version + 1);
  await ui.checkReferenceNow();
  assert(ui.referenceFailed());
  const info = await ui.referenceStatus();
  assert.equal(info.revision, 2);
  assert.equal(info.losBranches.revision, 2);
  assert.equal(info.routeConfig.source, '随包');
  const objectUrl = base + 'objects/sha256/' + state.release.configHash;
  assert(!state.requests.includes(objectUrl));
  state.installedVersion = version + 1;
  const upgraded = openApp();
  await upgraded.checkReferenceNow();
  assert.equal(upgraded.referenceFailed(), false);
  assert.equal((await upgraded.referenceStatus()).routeConfig.next, 'Beta r2');
  assert.equal((await openApp().referenceStatus()).routeConfig.revision, 2);
  assert.equal(state.requests.filter(url => url === objectUrl).length, 1);
});

const first = JSON.parse(compile('../../ohosTest/ets/test/betaFixture').SIGNED_BETA_V1);

test('the pinned key verifies the published revision 1 signature, independent of the clock', async t => {
  const { manifest, state } = harness(t);
  state.realKey = true;
  const record = await manifest.authenticate(JSON.stringify(first), version);
  assert.equal(record.revision, 1);
  assert.equal(record.object.sha256, 'b27ed9216968ee142b55fab3f2f3888a0a346f58bc0dd66b9012e12779738a0d');
  await assert.rejects(manifest.authenticate(JSON.stringify(first), 1000010), /Incompatible/);
  await assert.rejects(manifest.authenticate(JSON.stringify({ ...first, keyId: 'preview' }), version), /signing key/);
  await assert.rejects(manifest.authenticate(JSON.stringify({ ...first, payloadBase64: 'e30=' }), version), /signature/);
});

test('first launch never waits for the network and the page keeps a snapshot until reopened', { timeout: 5000 }, async t => {
  const { ui, state, restart } = harness(t);
  let unblock;
  state.wait = new Promise(resolve => { unblock = resolve; });
  state.release = makeRelease(1, 5);
  ui.checkReferenceData();
  ui.checkReferenceData();
  const bundled = await ui.loadRemodel();
  assert.equal(bundled.source, '随包');
  assert.equal(bundled.data.count, source.count);
  unblock();
  for (let i = 0; i < 80 && (await ui.loadRemodel()).source === '随包'; i++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  const updated = await ui.loadRemodel();
  assert.equal(updated.source, 'Beta r1');
  assert.equal(updated.data.equipment[0].base[0], bundled.data.equipment[0].base[0] + 5);
  assert.equal(state.requests.length, 2);
  state.release = null;
  const offline = restart();
  assert.equal((await offline.snapshot()).manifest.revision, 1);
  await offline.refresh();
  assert.equal(state.requests.length, 2);
});

test('throttle, same-object renewal, deletion repair and missing network', async t => {
  const { state, restart, due, dir } = harness(t);
  state.release = makeRelease(1);
  const initial = restart();
  assert.equal(initial.refresh(), initial.refresh());
  await initial.refresh();
  await initial.refresh();
  state.release = makeRelease(2);
  const renewed = due();
  await renewed.refresh();
  assert.equal((await renewed.snapshot()).manifest.revision, 2);
  assert.equal(state.requests.length, 3);
  fs.unlinkSync(path.join(dir, 'objects', state.release.hash));
  const broken = restart();
  assert.equal(await broken.snapshot(), null);
  await broken.refresh();
  assert.equal(state.requests.length, 5);
  state.release = null;
  const offline = due();
  await assert.rejects(offline.refresh(), /offline/);
  await offline.refresh();
  assert.equal((await offline.snapshot()).manifest.revision, 2);
  assert.equal(state.requests.length, 6);
  assert.equal(state.destroyed, 6);
});

test('expiry forces a recheck but keeps previously activated data readable offline', async t => {
  const { state, restart, ui } = harness(t);
  const start = Date.now();
  const expiry = start + 60000;
  state.release = makeRelease(1, 0, payload => { payload.expiresAt = new Date(expiry).toISOString(); });
  await restart().refresh();
  t.mock.method(Date, 'now', () => expiry + 1);
  await assert.rejects(restart().refresh(), /Expired/);
  state.release = null;
  ui.checkReferenceData();
  const offline = await ui.loadRemodel();
  assert.equal(offline.source, 'Beta r1 · 已过期');
  assert.equal(offline.data.count, source.count);
});

test('invalid or incompatible manifests cannot cause object downloads', async t => {
  const { state, restart } = harness(t);
  const invalid = [
    p => { p.channel = 'stable'; },
    p => { p.revision = 0; },
    p => { p.expiresAt = '2000-01-01T00:00:00.000Z'; },
    p => { p.groups.remodel.requires = ['remodel.v2']; },
    p => { p.groups.remodel.minVersionCode = version + 1; },
    p => { p.groups.remodel.objects.improvement.sha256 = '../../secret'; },
    p => { p.groups.remodel.objects.improvement.bytes = 4 * 1024 * 1024 + 1; },
  ];
  for (const edit of invalid) {
    state.release = makeRelease(1, 0, edit);
    await assert.rejects(restart().refresh());
  }
  state.status = 302;
  state.release = makeRelease(1);
  await assert.rejects(restart().refresh(), /response/);
  assert.equal(state.requests.length, invalid.length + 1);
  assert(state.requests.every(url => url === manifestUrl));
  assert.equal(state.requests.length, state.destroyed);
});

test('bad digests, truncated files and signed invalid recipes never replace active data', async t => {
  const { state, restart, due } = harness(t);
  state.release = makeRelease(1);
  await restart().refresh();
  state.release = makeRelease(2, 1);
  for (const bad of [Buffer.alloc(state.release.bytes.length), Buffer.alloc(3), Buffer.alloc(state.release.bytes.length + 1)]) {
    state.badBytes = bad;
    await assert.rejects(due().refresh(), /response|object/);
  }
  state.badBytes = null;
  state.release = makeRelease(3, 2, undefined, table => { table.equipment[0].base[0] = -1; });
  await assert.rejects(due().refresh(), /entry/);
  assert.equal((await restart().snapshot()).manifest.revision, 1);
  for (const mutate of [
    data => data.count++,
    data => data.equipment[0].days.pop(),
    data => data.equipment[0].secretaryCount++,
    data => { data.equipment[1].id = data.equipment[0].id; },
    data => { data.equipment[0].stages.find(Boolean).screw = -1; },
  ]) {
    const data = structuredClone(source);
    mutate(data);
    assert.throws(() => model.parseRemodel(JSON.stringify(data)));
  }
});

test('an interrupted index switch preserves the previous snapshot and revision floor across restarts', async t => {
  const { state, restart, due } = harness(t);
  state.release = makeRelease(1);
  await restart().refresh();
  const next = makeRelease(2, 1);
  state.release = next;
  state.failRename = 'active.json';
  await assert.rejects(due().refresh(), /interruption/);
  assert.equal((await restart().snapshot()).manifest.revision, 1);
  state.failRename = '';
  for (const bad of [makeRelease(1), makeRelease(2, 3)]) {
    state.release = bad;
    await assert.rejects(restart().refresh(), /conflicting/);
  }
  state.release = next;
  await restart().refresh();
  assert.equal((await restart().snapshot()).manifest.revision, 2);
});

test('corrupt active data falls back, then repairs itself and keeps only two distinct snapshots', async t => {
  const { state, restart, dir, due } = harness(t);
  for (const rev of [1, 2, 3]) {
    state.release = makeRelease(rev, rev);
    await (rev === 1 ? restart() : due()).refresh();
  }
  assert.equal(fs.readdirSync(path.join(dir, 'objects')).length, 2);
  fs.writeFileSync(path.join(dir, 'objects', state.release.hash), 'bad');
  const fallback = restart();
  assert.equal((await fallback.snapshot()).manifest.revision, 2);
  assert.equal((await fallback.snapshot()).previous, true);
  await fallback.refresh();
  assert.equal((await restart().snapshot()).manifest.revision, 3);
  fs.writeFileSync(path.join(dir, 'active.json'), '{');
  assert.equal((await restart().snapshot()).manifest.revision, 2);
  state.release = makeRelease(2, 2);
  await assert.rejects(restart().refresh(), /conflicting/);
});

async function automaticCheck(app) {
  const done = new Promise(resolve => {
    const unsubscribe = app.observeReferenceData(() => {
      if (app.referenceActivity()) return;
      unsubscribe();
      resolve();
    });
  });
  app.checkReferenceData();
  await done;
}

test('auto-update preference survives restart and manual checks bypass throttling and backoff', { timeout: 5000 }, async t => {
  const { ui, openApp, state, due } = harness(t);
  state.release = makeRelease(1);
  assert.equal((await ui.referenceStatus()).automatic, true);
  await ui.setReferenceAutoUpdate(false);
  const offline = openApp();
  await automaticCheck(offline);
  assert.equal(state.requests.length, 0);
  assert.equal((await offline.referenceStatus()).automatic, false);
  assert.equal((await offline.loadRemodel()).source, '随包');
  await offline.checkReferenceNow();
  assert.equal((await offline.loadRemodel()).source, 'Beta r1');
  const when = (await offline.referenceStatus()).meta.checkedAt;
  assert(when > 0);
  state.release = null;
  await offline.checkReferenceNow();
  assert(offline.referenceFailed());
  assert.equal((await offline.referenceStatus()).meta.checkedAt, when);
  state.release = makeRelease(2, 1);
  await offline.checkReferenceNow();
  assert.equal((await offline.referenceStatus()).revision, 2);
  assert.equal(state.requests.length, 5);
  await due().snapshot();
  const fresh = openApp();
  await automaticCheck(fresh);
  assert.equal(state.requests.length, 5);
  assert.equal((await fresh.loadRemodel()).source, 'Beta r2');
  state.failPreference = true;
  await fresh.setReferenceAutoUpdate(true);
  assert(fresh.referenceFailed());
  assert.equal((await fresh.referenceStatus()).automatic, false);
  state.failPreference = false;
  await fresh.setReferenceAutoUpdate(true);
  await automaticCheck(openApp());
  assert.equal(state.requests.length, 6);
});

test('first revision can use the bundled table, skip reactivation across restarts and resume offline', async t => {
  const { ui, openApp, state } = harness(t);
  state.release = makeRelease(1, 5);
  await ui.checkReferenceNow();
  await ui.rollbackReference(1, 0);
  assert.equal((await ui.loadRemodel()).source, '随包');
  assert.equal((await ui.referenceStatus()).meta.skippedRevision, 1);
  const app = openApp();
  await app.checkReferenceNow();
  const status = await app.referenceStatus();
  assert.equal(status.revision, 0);
  assert.equal(status.meta.canResume, true);
  assert.equal(state.requests.length, 3);
  state.release = null;
  await app.resumeReference(1);
  assert.equal(state.requests.length, 3);
  assert.equal((await app.loadRemodel()).source, 'Beta r1');
  assert.equal((await openApp().referenceStatus()).revision, 1);
  assert.equal((await app.referenceStatus()).meta.checkedAt, status.meta.checkedAt);
});

test('a local rollback does not lower the trusted floor and only newer revisions auto-activate', async t => {
  const { restart, due, state } = harness(t);
  state.release = makeRelease(1);
  const store = restart();
  await store.refresh();
  state.release = makeRelease(2, 1);
  await store.refresh(true);
  assert.equal((await store.status()).previousRevision, 1);
  await store.rollback(2, 1);
  const held = due();
  assert.equal((await held.snapshot()).manifest.revision, 1);
  await held.refresh();
  assert.equal((await restart().status()).skippedRevision, 2);
  for (const invalid of [makeRelease(1), makeRelease(2, 9)]) {
    state.release = invalid;
    await assert.rejects(restart().refresh(true), /conflicting/);
  }
  state.release = makeRelease(3, 2);
  await due().refresh();
  const latest = restart();
  assert.equal((await latest.snapshot()).manifest.revision, 3);
  assert.equal((await latest.status()).skippedRevision, 0);
  assert.equal((await latest.status()).previousRevision, 1);
});

test('expired or corrupt previous objects, stale selections and failed writes do not switch data', async t => {
  const { restart, state, dir } = harness(t);
  const store = restart();
  const start = Date.now();
  const expiry = start + 60_000;
  const first = makeRelease(1, 0, p => { p.expiresAt = new Date(expiry).toISOString(); });
  state.release = first;
  await store.refresh();
  state.release = makeRelease(2, 1);
  await store.refresh(true);
  await assert.rejects(store.rollback(1, 0), /Source changed/);
  state.failRename = 'active.json';
  await assert.rejects(store.rollback(2, 1), /interruption/);
  state.failRename = '';
  assert.equal((await restart().snapshot()).manifest.revision, 2);
  const clock = t.mock.method(Date, 'now', () => expiry + 1);
  assert.equal((await store.status()).previousRevision, 0);
  await assert.rejects(store.rollback(2, 1), /unavailable/);
  clock.mock.restore();
  fs.writeFileSync(path.join(dir, 'objects', first.hash), 'corrupt');
  await assert.rejects(store.rollback(2, 1), /unavailable/);
  assert.equal((await store.snapshot()).manifest.revision, 2);
});

test('pending and busy updates cannot be overridden by old settings actions', async t => {
  const { state, restart } = harness(t);
  const store = restart();
  state.release = makeRelease(1);
  await store.refresh();
  await store.rollback(1, 0);
  state.release = makeRelease(2, 1);
  state.badBytes = Buffer.from('bad');
  const request = store.refresh(true);
  assert.equal(request, store.refresh(true));
  await assert.rejects(store.resume(1), /in progress/);
  await assert.rejects(request, /object/);
  const after = restart();
  assert.equal((await after.status()).pendingRevision, 2);
  assert.equal((await after.status()).canResume, false);
  await assert.rejects(after.resume(1), /conflicting/);
  assert.equal(await after.snapshot(), null);
  state.badBytes = null;
  await after.refresh(true);
  assert.equal((await after.snapshot()).manifest.revision, 2);
  assert.equal((await after.status()).pendingRevision, 0);
});

test('offline importer updates the goal snapshot and license together and rejects malformed input', t => {
  const { execFileSync } = require('node:child_process');
  const pathToData = path.join(main, 'resources/rawfile/data');
  const original = JSON.parse(fs.readFileSync(path.join(pathToData, 'quest_goals.json')));
  const data = Object.fromEntries(original.quests.map(({ id, type, resetInterval, goals }) =>
    [id, { type, resetInterval, ...Object.fromEntries(goals.map(({ key, event, ...rest }) => [key, rest])) }]));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'kh-quest-candidate-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const input = path.join(temp, 'poi.json');
  const run = () => execFileSync(process.execPath,
    [path.resolve(__dirname, 'update-quest-goals.mjs'), input, temp], { stdio: 'pipe', windowsHide: true });
  const version = '2027/01/03/04';
  fs.writeFileSync(input, JSON.stringify({ meta: { version }, data }));
  run();
  const goals = path.join(temp, 'quest_goals.json');
  const license = path.join(temp, 'quest_goals.LICENSE.txt');
  const before = fs.readFileSync(goals, 'utf8');
  assert.deepEqual(JSON.parse(before), { ...original, version });
  assert(fs.readFileSync(license, 'utf8').includes('version ' + version));
  data[original.quests[0].id][original.quests[0].goals[0].key].unknown = 1;
  fs.writeFileSync(input, JSON.stringify({ meta: { version: '2027/01/03/05' }, data }));
  assert.throws(run, /Invalid quest goal/);
  assert.equal(fs.readFileSync(goals, 'utf8'), before);
  assert(fs.readFileSync(license, 'utf8').includes('version ' + version));
});

function questRelease(revision, change = 0, edit = () => {}, changeGroup = () => {}) {
  const read = name => fs.readFileSync(path.join(main, 'resources/rawfile/data/quest_' + name), 'utf8');
  const data = {
    goals: JSON.parse(read('goals.json')), formations: JSON.parse(read('req.json')),
    nations: JSON.parse(read('nations.json')), license: read('goals.LICENSE.txt').replaceAll('\r\n', '\n'),
  };
  data.goals.quests[0].goals[0].required += change;
  edit(data);
  const tables = Buffer.from(JSON.stringify(data));
  const questHash = sha(tables);
  const release = makeRelease(revision, 0, payload => {
    payload.groups.quests = { schema: 1, minVersionCode: version, requires: ['quests.v1'],
      sourceVersion: data.goals.version, objects: { tables: { bytes: tables.length, sha256: questHash } } };
    changeGroup(payload.groups.quests);
  });
  return { ...release, tables, questHash };
}

test('one manifest, separate caches, session pinning and independent quest rollback and resume', async t => {
  const { state, ui, openApp } = harness(t);
  state.release = makeRelease(1);
  await ui.checkReferenceNow();
  const original = await ui.loadQuestTables();
  assert.equal((await ui.referenceStatus()).quests.source, '随包');
  state.release = questRelease(2, 1);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.equal((await ui.referenceStatus()).quests.next, 'Beta r2');
  assert.equal(state.requests.length, 4);
  assert.equal(await ui.loadQuestTables(), original);
  const next = openApp();
  await automaticCheck(next);
  assert.equal(state.requests.length, 4);
  const active = await next.loadQuestTables();
  assert.equal(active.goals.quests[0].goals[0].required, original.goals.quests[0].goals[0].required + 1);
  assert.equal(active.formations.length, original.formations.length);
  assert.equal((await next.referenceStatus()).quests.source, 'Beta r2');
  state.release = questRelease(3, 2);
  await next.checkReferenceNow();
  assert.equal((await next.referenceStatus()).quests.meta.previousRevision, 2);
  await next.rollbackReference(3, 2, 'quests');
  const held = openApp();
  await held.checkReferenceNow();
  assert.equal((await held.referenceStatus()).revision, 3);
  assert.equal((await held.referenceStatus()).quests.meta.skippedRevision, 3);
  assert.equal((await held.referenceStatus()).quests.revision, 2);
  state.release = null;
  await held.resumeReference(3, 'quests');
  assert.equal((await held.referenceStatus()).quests.next, 'Beta r3');
  assert.equal((await openApp().referenceStatus()).quests.revision, 3);
});

test('unusable quest updates leave the whole last good group active without blocking remodel', async t => {
  const { state, ui, openApp, dir } = harness(t);
  state.release = questRelease(2, 1);
  await ui.checkReferenceNow();
  const hash = state.release.questHash;
  for (const bad of [
    questRelease(3, 2, d => d.formations[0].要求 = [{ 国籍: ['?'], 等于: 1 }]),
    questRelease(4, 2, d => d.license = ''),
    questRelease(5, 2, d => d.goals.quests[0].goals[0].unknown = true),
    questRelease(6, 2, undefined, g => g.requires = ['quests.v2']),
    questRelease(7, 2, undefined, g => g.sourceVersion = 'other'),
  ]) {
    state.release = bad;
    await ui.checkReferenceNow();
    assert(ui.referenceFailed());
    assert.equal((await openApp().referenceStatus()).quests.revision, 2);
  }
  assert.equal((await ui.referenceStatus()).revision, 7);
  state.release = questRelease(8, 2);
  state.badQuests = Buffer.from('truncated');
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).quests.meta.pendingRevision, 8);
  state.badQuests = null;
  state.release = questRelease(8, 3);
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).quests.revision, 2);
  state.release = questRelease(8, 2);
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).quests.revision, 8);
  fs.writeFileSync(path.join(dir, 'quests/objects', state.release.questHash), 'broken');
  assert.equal((await openApp().referenceStatus()).quests.revision, 2);
  fs.writeFileSync(path.join(dir, 'quests/objects', hash), 'broken');
  assert.equal((await openApp().referenceStatus()).quests.source, '随包');
});

test('skipping the first quest version persists, and never changes the remodel selection', async t => {
  const { state, ui, openApp } = harness(t);
  state.release = questRelease(2);
  await ui.checkReferenceNow();
  await ui.rollbackReference(2, 0, 'quests');
  const app = openApp();
  await app.checkReferenceNow();
  const info = await app.referenceStatus();
  assert.equal(info.quests.revision, 0);
  assert.equal(info.quests.meta.canResume, true);
  assert.equal(info.revision, 2);
  await app.resumeReference(2, 'quests');
  assert.equal((await openApp().referenceStatus()).quests.source, 'Beta r2');
});

function aaciRelease(revision, edit = () => {}, editGroup = () => {}, extra = () => {}) {
  const data = structuredClone(aaciTable);
  edit(data);
  const aaci = Buffer.from(JSON.stringify(data));
  const aaciHash = sha(aaci);
  const release = makeRelease(revision, 0, payload => {
    const group = { schema: 1, requires: ['aaciShips.v1'], minVersionCode: version,
      sourceVersion: String(data.version), objects: { ships: { bytes: aaci.length, sha256: aaciHash } } };
    editGroup(group);
    payload.groups.aaciShips = group;
    extra(payload.groups);
  });
  return { ...release, aaci, aaciHash, revision };
}

function losRelease(revision, edit = () => {}, editGroup = () => {}, extra = () => {}) {
  const data = structuredClone(losTable);
  edit(data);
  const branches = Buffer.from(JSON.stringify(data));
  const losHash = sha(branches);
  const release = aaciRelease(revision, undefined, undefined, groups => {
    groups.losBranches = { schema: 1, requires: ['losBranches.v1'], minVersionCode: version,
      sourceVersion: String(data.version), objects: { branches: { bytes: branches.length, sha256: losHash } } };
    editGroup(groups.losBranches);
    extra(groups);
  });
  return { ...release, branches, losHash };
}

function transportRelease(revision, edit = () => {}, editGroup = () => {}) {
  const data = structuredClone(tpTable);
  edit(data);
  const points = Buffer.from(JSON.stringify(data));
  const tpHash = sha(points);
  const release = losRelease(revision, undefined, undefined, groups => {
    groups.transportPoints = { schema: 1, requires: ['transportPoints.v1'], minVersionCode: version,
      sourceVersion: String(data.version), objects: { points: { bytes: points.length, sha256: tpHash } } };
    editGroup(groups.transportPoints);
  });
  return { ...release, points, tpHash };
}

function scenarioRelease(revision, edit = () => {}, editGroup = () => {}) {
  const data = structuredClone(scenarioTable);
  edit(data);
  const scenarios = Buffer.from(JSON.stringify(data));
  const scenarioHash = sha(scenarios);
  const release = losRelease(revision, undefined, undefined, groups => {
    groups.damageScenarios = { schema: 1, requires: ['damageScenarios.v1'], minVersionCode: version,
      sourceVersion: String(data.version), objects: { scenarios: { bytes: scenarios.length, sha256: scenarioHash } } };
    editGroup(groups.damageScenarios);
  });
  return { ...release, scenarios, scenarioHash };
}


function configRelease(revision, edit = () => {}, editGroup = () => {}) {
  const data = structuredClone(configTable);
  edit(data);
  const config = Buffer.from(JSON.stringify(data));
  const configHash = sha(config);
  const release = losRelease(revision, undefined, undefined, groups => {
    groups.routeConfig = { schema: 1, requires: ['routeConfig.v1'], minVersionCode: version,
      sourceVersion: String(data.version), objects: { config: { bytes: config.length, sha256: configHash } } };
    editGroup(groups.routeConfig);
  });
  return { ...release, config, configHash };
}

test('route equipment and display switch at startup, reuse cached data and roll back together', async t => {
  const { state, openApp } = harness(t);
  const start = mod => openApp(undefined, undefined, undefined, undefined, undefined, undefined, undefined, mod);
  const old = configModule(), updated = configModule();
  const ui = start(old);
  state.release = makeRelease(1);
  await automaticCheck(ui);
  assert.equal((await ui.referenceStatus()).routeConfig.count, 31);
  const change = d => {
    d.version++;
    d.drumIds.push(990001);
    d.nodeTypes.find(n => n.type === 4).name = '普通战斗';
  };
  state.release = configRelease(2, change);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.match(ui.referenceFeedback(), /航线配置/);
  assert.equal((await ui.referenceStatus()).routeConfig.next, 'Beta r2');
  const first = ui.loadRouteConfig();
  assert.equal(first, ui.loadRouteConfig());
  assert(await first);
  assert(!old.routeConfigIndex.drumIds.has(990001));
  assert.equal(old.routeConfigIndex.nodeTypes.get(4).name, '战斗点');
  const next = start(updated);
  assert(await next.loadRouteConfig());
  assert(updated.routeConfigIndex.drumIds.has(990001));
  assert.equal(updated.routeConfigIndex.nodeTypes.get(4).name, '普通战斗');
  const info = (await next.referenceStatus()).routeConfig;
  assert.equal(info.version, '2');
  assert.equal(info.count, 32);
  const requests = state.requests.length;
  state.release = configRelease(3, change);
  await next.checkReferenceNow();
  assert.equal((await next.referenceStatus()).routeConfig.next, '');
  state.noConfig = true;
  await next.rollbackReference(3, 0, 'routeConfig');
  assert(next.referenceFailed());
  assert.equal((await next.referenceStatus()).routeConfig.revision, 3);
  state.noConfig = false;
  await next.rollbackReference(3, 0, 'routeConfig');
  assert.equal((await next.referenceStatus()).routeConfig.next, '随包');
  assert(updated.routeConfigIndex.drumIds.has(990001));
  const held = openApp();
  assert.equal((await held.referenceStatus()).routeConfig.meta.skippedRevision, 3);
  await held.resumeReference(3, 'routeConfig');
  assert.equal((await held.referenceStatus()).routeConfig.next, 'Beta r3');
  assert.equal((await openApp().referenceStatus()).routeConfig.revision, 3);
  assert.equal(state.requests.length, requests + 1);
  state.release = configRelease(4);
  await held.checkReferenceNow();
  await held.rollbackReference(4, 3, 'routeConfig');
  const rolled = await openApp().referenceStatus();
  assert.equal(rolled.routeConfig.revision, 3);
  assert.equal(rolled.losBranches.revision, 4);
});

test('a missing route config can be retried without blocking the atlas or LoS', async t => {
  const { ui, state } = harness(t);
  state.noConfig = true;
  assert.equal(await ui.loadRouteConfig(), false);
  assert.equal((await ui.referenceStatus()).routeConfig.source, '不可用');
  assert.equal((await ui.loadRoutes()).maps.length, 37);
  assert(await ui.loadLoSBranches());
  state.noConfig = false;
  assert(await ui.loadRouteConfig());
  assert.equal(state.requests.length, 0);
});

test('damage scenarios pin the startup table, reuse unchanged data and support offline rollback and resume', async t => {
  const { state, openApp } = harness(t);
  const start = index => openApp(undefined, undefined, undefined, undefined, undefined, undefined, index);
  const old = scenarioModule(), updated = scenarioModule();
  const ui = start(old);
  state.release = makeRelease(1);
  await automaticCheck(ui);
  assert.equal((await ui.referenceStatus()).damageScenarios.count, 54);
  const change = d => {
    d.version++;
    d.nightCarriers.push(990001);
    d.photoBombers.push(990001);
  };
  state.release = scenarioRelease(2, change);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.match(ui.referenceFeedback(), /战斗场景/);
  assert.equal((await ui.referenceStatus()).damageScenarios.next, 'Beta r2');
  const first = ui.loadDamageScenarios();
  assert.equal(first, ui.loadDamageScenarios());
  assert(await first);
  assert(!old.scenarioIndex.nightCarriers.has(990001));
  const next = start(updated);
  assert(await next.loadDamageScenarios());
  assert(updated.scenarioIndex.nightCarriers.has(990001));
  assert(updated.scenarioIndex.photoBombers.has(990001));
  assert(updated.scenarioIndex.reducedNightPlanes.has(990001));
  const info = (await next.referenceStatus()).damageScenarios;
  assert.equal(info.version, '2');
  assert.equal(info.count, 56);
  const requests = state.requests.length;
  state.release = scenarioRelease(3, change);
  await next.checkReferenceNow();
  assert.equal((await next.referenceStatus()).damageScenarios.next, '');
  state.noScenarios = true;
  await next.rollbackReference(3, 0, 'damageScenarios');
  assert(next.referenceFailed());
  assert.equal((await next.referenceStatus()).damageScenarios.revision, 3);
  state.noScenarios = false;
  await next.rollbackReference(3, 0, 'damageScenarios');
  assert.equal((await next.referenceStatus()).damageScenarios.next, '随包');
  assert(updated.scenarioIndex.nightCarriers.has(990001));
  const held = openApp();
  assert.equal((await held.referenceStatus()).damageScenarios.meta.skippedRevision, 3);
  await held.resumeReference(3, 'damageScenarios');
  assert.equal((await held.referenceStatus()).damageScenarios.next, 'Beta r3');
  assert.equal((await openApp().referenceStatus()).damageScenarios.revision, 3);
  assert.equal(state.requests.length, requests + 1);
  state.release = scenarioRelease(4);
  await held.checkReferenceNow();
  await held.rollbackReference(4, 3, 'damageScenarios');
  const rolled = await openApp().referenceStatus();
  assert.equal(rolled.damageScenarios.revision, 3);
  assert.equal(rolled.losBranches.revision, 4);
});

test('missing scenario data can be retried offline without blocking AACI', async t => {
  const { ui, state } = harness(t);
  state.noScenarios = true;
  assert.equal(await ui.loadDamageScenarios(), false);
  assert.equal((await ui.referenceStatus()).damageScenarios.source, '不可用');
  assert(await ui.loadAaciData());
  state.noScenarios = false;
  assert(await ui.loadDamageScenarios());
  assert.equal(state.requests.length, 0);
});

test('TP uses the startup snapshot and supports independent rollback, offline resume and unchanged objects', async t => {
  const { state, openApp } = harness(t);
  const start = tp => openApp(undefined, undefined, undefined, undefined, undefined, tp);
  const old = tpModule(), current = tpModule();
  const ui = start(old);
  const change = table => {
    table.version++;
    table.equipment.find(g => g.kind === 'drum').tp = 9;
    table.shipBonuses[0].tp = 10;
  };
  state.release = makeRelease(1);
  await automaticCheck(ui);
  assert.equal((await ui.referenceStatus()).transportPoints.count, 37);
  state.release = transportRelease(2, change);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.match(ui.referenceFeedback(), /运输量 TP/);
  assert.equal((await ui.referenceStatus()).transportPoints.next, 'Beta r2');
  const first = ui.loadTransportPoints();
  assert.equal(first, ui.loadTransportPoints());
  assert(await first);
  assert.equal(old.getEquipmentTP(75), 5);
  const next = start(current);
  assert(await next.loadTransportPoints());
  assert.equal(current.getEquipmentTP(75), 9);
  assert.equal(current.getEquipmentTP(9999, 30), 9);
  assert.equal(current.getSpecialShipTP(487), 10);
  assert.equal((await next.referenceStatus()).transportPoints.version, '2');
  const requests = state.requests.length;
  state.release = transportRelease(3, change);
  await next.checkReferenceNow();
  assert.equal((await next.referenceStatus()).transportPoints.next, '');
  state.noTP = true;
  await next.rollbackReference(3, 0, 'transportPoints');
  assert(next.referenceFailed());
  assert.equal((await next.referenceStatus()).transportPoints.revision, 3);
  state.noTP = false;
  await next.rollbackReference(3, 0, 'transportPoints');
  assert.equal((await next.referenceStatus()).transportPoints.next, '随包');
  assert.equal(current.getEquipmentTP(75), 9);
  const held = openApp();
  assert.equal((await held.referenceStatus()).transportPoints.meta.skippedRevision, 3);
  await held.resumeReference(3, 'transportPoints');
  assert.equal((await held.referenceStatus()).transportPoints.next, 'Beta r3');
  assert.equal((await openApp().referenceStatus()).transportPoints.revision, 3);
  assert.equal(state.requests.length, requests + 1);
  state.release = transportRelease(4);
  await held.checkReferenceNow();
  await held.rollbackReference(4, 3, 'transportPoints');
  const rolled = await openApp().referenceStatus();
  assert.equal(rolled.transportPoints.revision, 3);
  assert.equal(rolled.losBranches.revision, 4);
});

test('a missing TP table does not block LoS and can be retried without a network request', async t => {
  const { ui, state } = harness(t);
  state.noTP = true;
  assert.equal(await ui.loadTransportPoints(), false);
  assert.equal((await ui.referenceStatus()).transportPoints.source, '不可用');
  assert(await ui.loadLoSBranches());
  state.noTP = false;
  assert(await ui.loadTransportPoints());
  assert.equal(state.requests.length, 0);
});

test('TP rejects incompatible or malformed data and recovers from damaged cache objects', async t => {
  const { ui, state, dir, openApp } = harness(t);
  state.release = transportRelease(2);
  const first = state.release.tpHash;
  await ui.checkReferenceNow();
  for (const release of [
    transportRelease(3, undefined, g => g.objects.points.bytes = 65537),
    transportRelease(4, undefined, g => g.requires = ['transportPoints.v2']),
    transportRelease(5, undefined, g => g.sourceVersion = '9'),
    transportRelease(6, d => d.equipment.pop()),
    transportRelease(7, d => d.shipTypes[0].tp = 0),
    transportRelease(8, d => d.shipBonuses.push(d.shipBonuses[0])),
    transportRelease(9, d => d.equipment[0].ids.push(75)),
    transportRelease(10, d => d.equipment[0].kind = 'other'),
  ]) {
    state.release = release;
    await ui.checkReferenceNow();
    assert(ui.referenceFailed());
    const status = await openApp().referenceStatus();
    assert.equal(status.transportPoints.revision, 2);
    assert.equal(status.losBranches.revision, release.revision);
  }
  state.release = transportRelease(11, d => d.version++);
  state.badTP = Buffer.alloc(state.release.points.length);
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).transportPoints.meta.pendingRevision, 11);
  state.badTP = null;
  await ui.checkReferenceNow();
  assert.equal((await ui.referenceStatus()).transportPoints.meta.previousRevision, 2);
  const corrupt = hash => fs.writeFileSync(path.join(dir, 'transportPoints/objects', hash), 'bad');
  corrupt(state.release.tpHash);
  assert.equal((await openApp().referenceStatus()).transportPoints.revision, 2);
  corrupt(first);
  assert.equal((await openApp().referenceStatus()).transportPoints.source, '随包');
});

test('damage scenario group rejects incompatible or malformed data and recovers from damaged cache objects', async t => {
  const { ui, state, dir, openApp } = harness(t);
  state.release = scenarioRelease(2);
  const first = state.release.scenarioHash;
  await ui.checkReferenceNow();
  for (const release of [
    scenarioRelease(3, undefined, g => g.objects.scenarios.bytes = 65537),
    scenarioRelease(4, undefined, g => g.requires = ['damageScenarios.v2']),
    scenarioRelease(5, undefined, g => g.sourceVersion = '9'),
    scenarioRelease(6, d => d.nightZuiun = []),
    scenarioRelease(7, d => d.nightCarrierNames.push('')),
    scenarioRelease(8, d => d.depthCharges.push(d.projectors[0])),
    scenarioRelease(9, d => d.photoBombers.push(d.otherReducedPlanes[0])),
    scenarioRelease(10, d => d.mortarFragments.push('投射机')),
  ]) {
    state.release = release;
    await ui.checkReferenceNow();
    assert(ui.referenceFailed());
    const status = await openApp().referenceStatus();
    assert.equal(status.damageScenarios.revision, 2);
    assert.equal(status.losBranches.revision, release.revision);
  }
  state.release = scenarioRelease(11, d => d.version++);
  state.badScenarios = Buffer.alloc(state.release.scenarios.length);
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).damageScenarios.meta.pendingRevision, 11);
  state.badScenarios = null;
  await ui.checkReferenceNow();
  assert.equal((await ui.referenceStatus()).damageScenarios.meta.previousRevision, 2);
  const corrupt = hash => fs.writeFileSync(path.join(dir, 'damageScenarios/objects', hash), 'bad');
  corrupt(state.release.scenarioHash);
  assert.equal((await openApp().referenceStatus()).damageScenarios.revision, 2);
  corrupt(first);
  assert.equal((await openApp().referenceStatus()).damageScenarios.source, '随包');
});

test('route config group rejects incompatible or malformed data and recovers from damaged cache objects', async t => {
  const { ui, state, dir, openApp } = harness(t);
  state.release = configRelease(2);
  const first = state.release.configHash;
  await ui.checkReferenceNow();
  for (const release of [
    configRelease(3, undefined, g => g.objects.config.bytes = 65537),
    configRelease(4, undefined, g => g.requires = ['routeConfig.v2']),
    configRelease(5, undefined, g => g.sourceVersion = '9'),
    configRelease(6, d => d.nodeTypes.pop()),
    configRelease(7, d => d.nodeTypes[0].icon = '../fake'),
    configRelease(8, d => d.landingCraftIds.push(d.drumIds[0])),
    configRelease(9, d => d.radarTypes.push(0)),
    configRelease(10, d => d.nodeTypes[0].type = 91),
  ]) {
    state.release = release;
    await ui.checkReferenceNow();
    assert(ui.referenceFailed());
    const status = await openApp().referenceStatus();
    assert.equal(status.routeConfig.revision, 2);
    assert.equal(status.losBranches.revision, release.revision);
  }
  state.release = configRelease(11, d => d.version++);
  state.badConfig = Buffer.alloc(state.release.config.length);
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).routeConfig.meta.pendingRevision, 11);
  state.badConfig = null;
  await ui.checkReferenceNow();
  assert.equal((await ui.referenceStatus()).routeConfig.meta.previousRevision, 2);
  const corrupt = hash => fs.writeFileSync(path.join(dir, 'routeConfig/objects', hash), 'bad');
  corrupt(state.release.configHash);
  assert.equal((await openApp().referenceStatus()).routeConfig.revision, 2);
  corrupt(first);
  assert.equal((await openApp().referenceStatus()).routeConfig.source, '随包');
});

test('LoS uses the startup snapshot, renews without downloading again and rolls back offline', async t => {
  const { state, openApp } = harness(t);
  const start = los => openApp(undefined, undefined, undefined, undefined, los);
  const old = losModule(), current = losModule();
  const ui = start(old);
  const change = table => {
    table.version++;
    Object.assign(table.branches.find(b => b.mapId === '2-5'), { coefficient: 2, high: 36 });
  };
  state.release = makeRelease(1);
  await automaticCheck(ui);
  assert.equal((await ui.referenceStatus()).losBranches.count, 12);
  state.release = losRelease(2, change);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.match(ui.referenceFeedback(), /索敌分歧/);
  assert.equal((await ui.referenceStatus()).losBranches.next, 'Beta r2');
  const first = ui.loadLoSBranches();
  assert.equal(first, ui.loadLoSBranches());
  assert(await first);
  assert.equal(old.getBranchCoefficient('2-5', 'I'), 1);
  const next = start(current);
  assert(await next.loadLoSBranches());
  assert.equal(current.getBranchCoefficient('2-5', 'I'), 2);
  assert.equal(current.getBranchPointInfo('2-5', 'I').requiredLoS, 36);
  assert.equal((await next.referenceStatus()).losBranches.version, '2');
  const requests = state.requests.length;
  state.release = losRelease(3, change);
  await next.checkReferenceNow();
  assert.equal((await next.referenceStatus()).losBranches.next, '');
  state.noLoS = true;
  await next.rollbackReference(3, 0, 'losBranches');
  assert(next.referenceFailed());
  assert.equal((await next.referenceStatus()).losBranches.revision, 3);
  state.noLoS = false;
  await next.rollbackReference(3, 0, 'losBranches');
  assert.equal((await next.referenceStatus()).losBranches.next, '随包');
  assert.equal(current.getBranchCoefficient('2-5', 'I'), 2);
  const held = openApp();
  assert.equal((await held.referenceStatus()).losBranches.meta.skippedRevision, 3);
  await held.resumeReference(3, 'losBranches');
  assert.equal((await held.referenceStatus()).losBranches.next, 'Beta r3');
  assert.equal((await openApp().referenceStatus()).losBranches.revision, 3);
  assert.equal(state.requests.length, requests + 1);
  state.release = losRelease(4);
  await held.checkReferenceNow();
  await held.rollbackReference(4, 3, 'losBranches');
  const rolled = await openApp().referenceStatus();
  assert.equal(rolled.losBranches.revision, 3);
  assert.equal(rolled.aaciShips.revision, 4);
});

test('a missing LoS table does not block the atlas and can be retried locally', async t => {
  const { ui, state } = harness(t);
  state.noLoS = true;
  assert.equal(await ui.loadLoSBranches(), false);
  assert.equal((await ui.referenceStatus()).losBranches.source, '不可用');
  assert.equal((await ui.loadRoutes()).maps.length, 37);
  state.noLoS = false;
  assert(await ui.loadLoSBranches());
  assert.equal(state.requests.length, 0);
});

test('LoS rejects incompatible, stale or malformed data and recovers from damaged cache objects', async t => {
  const { ui, state, dir, openApp } = harness(t);
  state.release = losRelease(2);
  const first = state.release.losHash;
  await ui.checkReferenceNow();
  for (const release of [
    losRelease(3, undefined, g => g.objects.branches.bytes = 65537),
    losRelease(4, undefined, g => g.requires = ['losBranches.v2']),
    losRelease(5, undefined, g => g.sourceVersion = '9'),
    losRelease(6, d => d.branches.pop()),
    losRelease(7, d => d.branches[0].hqCoefficient = 0.5),
    losRelease(8, d => d.branches[0].coefficient = 5),
    losRelease(9, d => d.branches[0].low = 999),
    losRelease(10, d => d.branches[0].pass = 'Z'),
  ]) {
    state.release = release;
    await ui.checkReferenceNow();
    assert(ui.referenceFailed());
    const status = await openApp().referenceStatus();
    assert.equal(status.losBranches.revision, 2);
    assert.equal(status.aaciShips.revision, release.revision);
  }
  state.release = losRelease(11, d => d.version++);
  state.badLoS = Buffer.alloc(state.release.branches.length);
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).losBranches.meta.pendingRevision, 11);
  state.badLoS = null;
  await ui.checkReferenceNow();
  assert.equal((await ui.referenceStatus()).losBranches.meta.previousRevision, 2);
  const corrupt = hash => fs.writeFileSync(path.join(dir, 'losBranches/objects', hash), 'bad');
  corrupt(state.release.losHash);
  assert.equal((await openApp().referenceStatus()).losBranches.revision, 2);
  corrupt(first);
  assert.equal((await openApp().referenceStatus()).losBranches.source, '随包');
});

function specialRelease(revision, edit = () => {}, editGroup = () => {}) {
  const data = structuredClone(specialTable);
  edit(data);
  const eligibility = Buffer.from(JSON.stringify(data));
  const specialHash = sha(eligibility);
  const release = aaciRelease(revision, undefined, undefined, groups => {
    groups.specialAttacks = { schema: 1, requires: ['specialAttacks.v1'], minVersionCode: version,
      sourceVersion: String(data.version), objects: { eligibility: { bytes: eligibility.length, sha256: specialHash } } };
    editGroup(groups.specialAttacks);
  });
  return { ...release, eligibility, specialHash };
}

test('special attack flagships and partners share a pinned session and roll back independently of AACI', async t => {
  const { state, openApp } = harness(t);
  const old = specialModule();
  const ui = openApp(undefined, undefined, undefined, old);
  const edit = table => {
    table.version++;
    table.flagships.richelieu_touch.push(9001);
    table.partners.richelieu_touch[0].validMasterIds = [9002];
  };
  state.release = makeRelease(1);
  await automaticCheck(ui);
  assert.equal((await ui.referenceStatus()).specialAttacks.count, 10);
  state.release = specialRelease(2, edit);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.match(ui.referenceFeedback(), /特殊攻击编成/);
  assert.equal((await ui.referenceStatus()).specialAttacks.next, 'Beta r2');
  assert(await ui.loadSpecialAttacks());
  assert(!old.SPECIAL_ATTACK_FLAGSHIP_IDS.richelieu_touch.has(9001));
  assert(!old.SPECIAL_ATTACK_PARTNER_SPECS.richelieu_touch[0].validMasterIds.has(9002));
  const updated = specialModule();
  const next = openApp(undefined, undefined, undefined, updated);
  assert(!next.specialAttacksReady());
  const loading = next.loadSpecialAttacks();
  assert.equal(loading, next.loadSpecialAttacks());
  assert(await loading);
  assert(next.specialAttacksReady());
  assert(updated.SPECIAL_ATTACK_FLAGSHIP_IDS.richelieu_touch.has(9001));
  assert(updated.SPECIAL_ATTACK_PARTNER_SPECS.richelieu_touch[0].validMasterIds.has(9002));
  assert.equal((await next.referenceStatus()).specialAttacks.version, '2');
  const requests = state.requests.length;
  state.release = specialRelease(3, edit);
  await next.checkReferenceNow();
  assert.equal((await next.referenceStatus()).specialAttacks.next, '');
  assert.equal(state.requests.length, requests + 1);
  state.noSpecial = true;
  await next.rollbackReference(3, 0, 'specialAttacks');
  assert(next.referenceFailed());
  assert.equal((await next.referenceStatus()).specialAttacks.revision, 3);
  state.noSpecial = false;
  await next.rollbackReference(3, 0, 'specialAttacks');
  assert.equal((await next.referenceStatus()).specialAttacks.next, '随包');
  assert(updated.SPECIAL_ATTACK_FLAGSHIP_IDS.richelieu_touch.has(9001));
  const held = openApp();
  const status = await held.referenceStatus();
  assert.equal(status.specialAttacks.meta.skippedRevision, 3);
  assert.equal(status.aaciShips.revision, 3);
  await held.resumeReference(3, 'specialAttacks');
  assert.equal((await held.referenceStatus()).specialAttacks.next, 'Beta r3');
  assert.equal((await openApp().referenceStatus()).specialAttacks.revision, 3);
  assert.equal(state.requests.length, requests + 1);
  state.release = specialRelease(4);
  await held.checkReferenceNow();
  await held.rollbackReference(4, 3, 'specialAttacks');
  const rolled = await openApp().referenceStatus();
  assert.equal(rolled.specialAttacks.revision, 3);
  assert.equal(rolled.aaciShips.revision, 4);
});

test('missing special attack data retries locally and does not prevent AACI startup', async t => {
  const { ui, state } = harness(t);
  state.noSpecial = true;
  assert.equal(await ui.loadSpecialAttacks(), false);
  assert.equal(ui.specialAttacksReady(), false);
  assert.equal((await ui.referenceStatus()).specialAttacks.source, '不可用');
  assert(await ui.loadAaciData());
  state.noSpecial = false;
  assert(await ui.loadSpecialAttacks());
  assert(ui.specialAttacksReady());
  assert.equal(state.requests.length, 0);
});

test('bad special attack data leaves a verified cache, then falls back to previous or bundled data', async t => {
  const { ui, state, dir, openApp } = harness(t);
  state.release = specialRelease(2);
  const first = state.release.specialHash;
  await ui.checkReferenceNow();
  for (const release of [
    specialRelease(3, undefined, g => g.objects.eligibility.bytes = 65537),
    specialRelease(4, undefined, g => g.requires = ['specialAttacks.v2']),
    specialRelease(5, undefined, g => g.sourceVersion = '9'),
    specialRelease(6, d => d.flagships.yamato_touch_3.push(9001)),
    specialRelease(7, d => d.partners.nelson_touch[1].fleetIndex = 2),
    specialRelease(8, d => d.partners.warspite_touch[0].validMasterIds = null),
    specialRelease(9, d => d.kongouExtras[0].flagshipId = 541),
    specialRelease(10, d => d.formula = 'unknown'),
  ]) {
    state.release = release;
    await ui.checkReferenceNow();
    assert(ui.referenceFailed());
    const status = await openApp().referenceStatus();
    assert.equal(status.specialAttacks.revision, 2);
    assert.equal(status.aaciShips.revision, release.revision);
  }
  state.release = specialRelease(11, d => d.version++);
  state.badSpecial = Buffer.alloc(state.release.eligibility.length);
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).specialAttacks.meta.pendingRevision, 11);
  state.badSpecial = null;
  await ui.checkReferenceNow();
  assert.equal((await ui.referenceStatus()).specialAttacks.meta.previousRevision, 2);
  const corrupt = hash => fs.writeFileSync(path.join(dir, 'specialAttacks/objects', hash), 'bad');
  corrupt(state.release.specialHash);
  assert.equal((await openApp().referenceStatus()).specialAttacks.revision, 2);
  corrupt(first);
  assert.equal((await openApp().referenceStatus()).specialAttacks.source, '随包');
});

function parameterRelease(revision, edit = () => {}, editGroup = () => {}) {
  const data = structuredClone(parameterTable);
  edit(data);
  const parameters = Buffer.from(JSON.stringify(data));
  const parameterHash = sha(parameters);
  const release = aaciRelease(revision, undefined, undefined, groups => {
    groups.aaciParameters = { schema: 1, requires: ['aaciParameters.v1'], minVersionCode: version,
      sourceVersion: String(data.version), objects: { parameters: { bytes: parameters.length, sha256: parameterHash } } };
    editGroup(groups.aaciParameters);
  });
  return { ...release, parameters, parameterHash };
}

test('AACI parameters pin before download, reuse unchanged objects and roll back separately from ships', async t => {
  const { state, openApp } = harness(t);
  const original = parameterModule();
  const ui = openApp(undefined, undefined, original);
  const change = d => { d.version++; d.types[0].description = 'Changed'; };
  const first = parameterTable.types[0];
  state.release = makeRelease(1);
  await automaticCheck(ui);
  assert.equal((await ui.referenceStatus()).aaciParameters.count, 49);
  state.release = parameterRelease(2, change);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.match(ui.referenceFeedback(), /对空 CI 参数/);
  assert(await ui.loadAaciData());
  assert.equal(original.getAaciInfo(first.id).description, first.description);
  assert.equal((await ui.referenceStatus()).aaciParameters.next, 'Beta r2');
  const updated = parameterModule();
  const next = openApp(undefined, undefined, updated);
  assert.equal(next.aaciDataReady(), false);
  assert(await next.loadAaciData());
  assert(next.aaciDataReady());
  assert.equal(updated.getAaciInfo(first.id).description, 'Changed');
  const status = await next.referenceStatus();
  assert.equal(status.aaciParameters.version, '2');
  assert.equal(status.aaciParameters.count, 49);
  const before = state.requests.length;
  state.release = parameterRelease(3, change);
  await next.checkReferenceNow();
  assert.equal((await next.referenceStatus()).aaciParameters.next, '');
  assert.equal(state.requests.length, before + 1);
  state.noParameters = true;
  await next.rollbackReference(3, 0, 'aaciParameters');
  assert.equal(next.referenceFailed(), true);
  assert.equal((await next.referenceStatus()).aaciParameters.revision, 3);
  state.noParameters = false;
  await next.rollbackReference(3, 0, 'aaciParameters');
  assert.equal((await next.referenceStatus()).aaciParameters.next, '随包');
  assert.equal(updated.getAaciInfo(first.id).description, 'Changed');
  const held = openApp();
  const pinned = await held.referenceStatus();
  assert.equal(pinned.aaciParameters.meta.skippedRevision, 3);
  assert.equal(pinned.aaciShips.revision, 3);
  await held.resumeReference(3, 'aaciParameters');
  assert.equal((await held.referenceStatus()).aaciParameters.next, 'Beta r3');
  assert.equal((await openApp().referenceStatus()).aaciParameters.revision, 3);
  assert.equal(state.requests.length, before + 1);
  state.release = parameterRelease(4);
  await held.checkReferenceNow();
  await held.rollbackReference(4, 3, 'aaciParameters');
  const rolled = await openApp().referenceStatus();
  assert.equal(rolled.aaciParameters.revision, 3);
  assert.equal(rolled.aaciShips.revision, 4);
});

test('both AACI sources must be ready, and missing local parameters can be retried offline', async t => {
  const { state, openApp } = harness(t);
  state.noParameters = true;
  const index = aaciModule(), params = parameterModule();
  const app = openApp(undefined, index, params);
  assert.equal(await app.loadAaciData(), false);
  assert.equal(app.aaciDataReady(), false);
  assert(index.aaciShipsReady());
  assert.equal(params.getAaciInfo(1), undefined);
  assert.equal((await app.referenceStatus()).aaciParameters.source, '不可用');
  state.noParameters = false;
  assert(await app.loadAaciData());
  assert(app.aaciDataReady());
  assert.equal(params.getAllAaciTypesSorted().length, 49);
  assert.equal(state.requests.length, 0);
});

test('invalid AACI parameters leave the last good table intact and allow independent list updates', async t => {
  const { state, ui, dir, openApp } = harness(t);
  state.release = parameterRelease(2);
  const first = state.release.parameterHash;
  await ui.checkReferenceNow();
  for (const release of [
    parameterRelease(3, undefined, g => g.objects.parameters.bytes = 65537),
    parameterRelease(4, undefined, g => g.requires = ['aaciParameters.v2']),
    parameterRelease(5, undefined, g => g.sourceVersion = '9'),
    parameterRelease(6, d => d.types[0].id = 129),
    parameterRelease(7, d => d.types[0].baseRate = 1.1),
    parameterRelease(8, d => d.types[0].shipRestriction = 'any'),
    parameterRelease(9, d => d.types[0].id = d.types[1].id),
    parameterRelease(10, d => d.types.pop()),
  ]) {
    state.release = release;
    await ui.checkReferenceNow();
    assert.equal(ui.referenceFailed(), true);
    const status = await openApp().referenceStatus();
    assert.equal(status.aaciParameters.revision, 2);
    assert.equal(status.aaciShips.revision, release.revision);
  }
  state.release = parameterRelease(11, d => d.version++);
  state.badParameters = Buffer.alloc(state.release.parameters.length);
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).aaciParameters.meta.pendingRevision, 11);
  state.badParameters = null;
  await ui.checkReferenceNow();
  assert.equal((await ui.referenceStatus()).aaciParameters.meta.previousRevision, 2);
  const corrupt = hash => fs.writeFileSync(path.join(dir, 'aaciParameters/objects', hash), 'bad');
  corrupt(state.release.parameterHash);
  assert.equal((await openApp().referenceStatus()).aaciParameters.revision, 2);
  corrupt(first);
  assert.equal((await openApp().referenceStatus()).aaciParameters.source, '随包');
});

test('AACI consumers share one startup snapshot, including late opens and independent offline rollback', async t => {
  const { state, openApp } = harness(t);
  const original = aaciModule();
  const ui = openApp(undefined, original);
  state.release = makeRelease(1);
  await automaticCheck(ui);
  assert.equal((await ui.referenceStatus()).aaciShips.count, 70);
  const add = d => { d.version++; d.groups.KITAKAMI_K3.push(9001); };
  state.release = aaciRelease(2, add);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.match(ui.referenceFeedback(), /对空 CI 名单/);
  const ready = ui.loadAaciShips();
  assert.equal(ready, ui.loadAaciShips());
  assert.equal(await ready, true);
  assert.equal(original.inAaciGroup('KITAKAMI_K3', 9001), false);
  assert.equal((await ui.referenceStatus()).aaciShips.next, 'Beta r2');
  assert.equal(state.requests.length, 4);
  const updated = aaciModule();
  const next = openApp(undefined, updated);
  assert.equal(await next.loadAaciShips(), true);
  assert(updated.inAaciGroup('KITAKAMI_K3', 9001));
  const status = await next.referenceStatus();
  assert.equal(status.aaciShips.version, '2');
  assert.equal(status.aaciShips.count, 71);
  assert.equal(status.openingAsw.source, '随包');
  state.release = aaciRelease(3, add);
  await next.checkReferenceNow();
  assert.equal((await next.referenceStatus()).aaciShips.next, '');
  assert.equal(state.requests.length, 5);
  await next.rollbackReference(3, 0, 'aaciShips');
  assert.equal((await next.referenceStatus()).aaciShips.next, '随包');
  assert(updated.inAaciGroup('KITAKAMI_K3', 9001));
  state.release = null;
  const held = openApp();
  assert.equal((await held.referenceStatus()).aaciShips.meta.skippedRevision, 3);
  await held.resumeReference(3, 'aaciShips');
  assert.equal((await held.referenceStatus()).aaciShips.next, 'Beta r3');
  assert.equal((await openApp().referenceStatus()).aaciShips.revision, 3);
  assert.equal(state.requests.length, 5);
  state.release = aaciRelease(4);
  await held.checkReferenceNow();
  await held.rollbackReference(4, 3, 'aaciShips');
  assert.equal((await openApp().referenceStatus()).aaciShips.revision, 3);
  assert.equal((await held.referenceStatus()).revision, 4);
});

test('AACI local load retries a missing file without blocking opening ASW or needing a network', async t => {
  const { state, openApp, ui } = harness(t);
  state.noBundleInfo = true;
  assert(await ui.loadAaciShips());
  state.noBundleInfo = false;
  state.noAaci = true;
  const index = aaciModule();
  const app = openApp(undefined, index);
  assert.equal(await app.loadAaciShips(), false);
  assert.equal(index.aaciShipsReady(), false);
  assert.equal((await app.referenceStatus()).aaciShips.source, '不可用');
  assert((await app.loadOpeningAsw()).unconditional.has(141));
  state.noAaci = false;
  assert(await app.loadAaciShips());
  assert(index.inAaciGroup('AKIZUKI_CLASS', 963));
  assert.equal(state.requests.length, 0);
});

test('AACI capability, size, integrity and membership failures keep the last good table', async t => {
  const { ui, state, dir, openApp } = harness(t);
  state.release = aaciRelease(2);
  const first = state.release.aaciHash;
  await ui.checkReferenceNow();
  for (const release of [
    aaciRelease(3, undefined, g => g.objects.ships.bytes = 65537),
    aaciRelease(4, undefined, g => g.requires = ['aaciShips.v2']),
    aaciRelease(5, undefined, g => g.sourceVersion = '123'),
    aaciRelease(6, d => d.groups.AKIZUKI_48.push(99990)),
    aaciRelease(7, d => d.groups.KITAKAMI_K3.push(1031)),
    aaciRelease(8, d => delete d.groups.TENRYU_EXTRA),
    aaciRelease(9, d => d.groups.MAYA_K2.push(428)),
    aaciRelease(10, d => d.groups.KASUMI_16_EXTRA.push(-1)),
  ]) {
    state.release = release;
    await ui.checkReferenceNow();
    assert.equal(ui.referenceFailed(), true);
    const status = await openApp().referenceStatus();
    assert.equal(status.aaciShips.revision, 2);
    assert.equal(status.revision, release.revision);
  }
  state.release = aaciRelease(11, d => d.version++);
  state.badAaci = Buffer.alloc(state.release.aaci.length);
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).aaciShips.meta.pendingRevision, 11);
  state.badAaci = null;
  await ui.checkReferenceNow();
  assert.equal((await ui.referenceStatus()).aaciShips.meta.previousRevision, 2);
  const corrupt = hash => fs.writeFileSync(path.join(dir, 'aaciShips/objects', hash), 'bad');
  corrupt(state.release.aaciHash);
  assert.equal((await openApp().referenceStatus()).aaciShips.revision, 2);
  corrupt(first);
  assert.equal((await openApp().referenceStatus()).aaciShips.source, '随包');
});

function aswRelease(revision, edit = () => {}, editGroup = () => {}) {
  const data = structuredClone(aswTable);
  edit(data);
  const asw = Buffer.from(JSON.stringify(data));
  const aswHash = sha(asw);
  const release = makeRelease(revision, 0, payload => {
    const group = { schema: 1, requires: ['openingAsw.v1'], minVersionCode: version,
      sourceVersion: String(data.version), objects: { rules: { bytes: asw.length, sha256: aswHash } } };
    editGroup(group);
    payload.groups.openingAsw = group;
  });
  return { ...release, asw, aswHash, revision };
}

test('opening ASW uses the same local index in both panels and switches only after restart', async t => {
  const { state, ui, openApp } = harness(t);
  state.release = makeRelease(1);
  await automaticCheck(ui);
  assert.equal((await ui.referenceStatus()).openingAsw.count, 47);
  assert.equal((await ui.referenceStatus()).openingAsw.source, '随包');
  const add = d => { d.version++; d.ships.unconditional.push(9001); d.equipment.ka.push(9002); };
  state.release = aswRelease(2, add);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.match(ui.referenceFeedback(), /先制反潜名单/);
  assert.equal(state.requests.length, 4);
  // A late first consumer must not see a download from this session.
  const [first, second] = await Promise.all([ui.loadOpeningAsw(), ui.loadOpeningAsw()]);
  assert.equal(first, second);
  assert.equal(first.unconditional.has(9001), false);
  assert.equal((await ui.referenceStatus()).openingAsw.next, 'Beta r2');
  const app = openApp();
  const updated = await app.loadOpeningAsw();
  assert(updated.unconditional.has(9001) && updated.ka.has(9002));
  const status = await app.referenceStatus();
  assert.equal(status.openingAsw.count, 48);
  assert.equal(status.openingAsw.version, '2');
  assert.equal(status.equipment.source, '随包');
  state.release = aswRelease(3, add);
  await app.checkReferenceNow();
  assert.equal(state.requests.length, 5);
  assert.equal((await app.referenceStatus()).openingAsw.next, '');
  await app.rollbackReference(3, 0, 'openingAsw');
  assert.equal((await app.referenceStatus()).openingAsw.next, '随包');
  assert.equal((await app.loadOpeningAsw()), updated);
  state.release = null;
  const held = openApp();
  assert.equal((await held.loadOpeningAsw()).unconditional.has(9001), false);
  assert.equal((await held.referenceStatus()).openingAsw.meta.skippedRevision, 3);
  await held.resumeReference(3, 'openingAsw');
  assert.equal((await held.referenceStatus()).openingAsw.next, 'Beta r3');
  assert.equal((await openApp().loadOpeningAsw()).unconditional.has(9001), true);
  assert.equal(state.requests.length, 5);
  state.release = aswRelease(4);
  await held.checkReferenceNow();
  await held.rollbackReference(4, 3, 'openingAsw');
  assert.equal((await openApp().referenceStatus()).openingAsw.revision, 3);
  assert.equal((await held.referenceStatus()).revision, 4);
});

test('opening ASW startup does not depend on networking or the settings manager', async t => {
  const { ui, state, openApp } = harness(t);
  state.noBundleInfo = true;
  assert((await ui.loadOpeningAsw()).unconditional.has(141));
  state.noBundleInfo = false;
  state.noAsw = true;
  const missing = openApp();
  assert.equal(await missing.loadOpeningAsw(), null);
  const status = await missing.referenceStatus();
  assert.equal(status.openingAsw.source, '不可用');
  assert.equal(status.equipment.source, '随包');
  state.noAsw = false;
  assert((await missing.loadOpeningAsw()).unconditional.has(141));
  assert.equal(state.requests.length, 0);
});

test('invalid ASW lists, capability mismatches and corrupt objects cannot overwrite a good snapshot', async t => {
  const { ui, state, dir, openApp } = harness(t);
  state.release = aswRelease(2);
  const first = state.release.aswHash;
  await ui.checkReferenceNow();
  for (const release of [
    aswRelease(3, undefined, g => g.objects.rules.bytes = 65537),
    aswRelease(4, undefined, g => g.requires = ['openingAsw.v2']),
    aswRelease(5, undefined, g => g.sourceVersion = '456'),
    aswRelease(6, d => d.ships.unconditional.push(141)),
    aswRelease(7, d => d.ships.lightCarrierExcluded.push(380)),
    aswRelease(8, d => d.ships.requireEmbarkedAttackAsw.push(12345)),
    aswRelease(9, d => d.equipment.ka.push(326)),
    aswRelease(10, d => delete d.ships.rotorCount),
    aswRelease(11, d => d.ships.standardExtra.push(-1)),
    aswRelease(12, d => d.threshold = 1),
  ]) {
    state.release = release;
    await ui.checkReferenceNow();
    assert.equal(ui.referenceFailed(), true);
    const status = await openApp().referenceStatus();
    assert.equal(status.openingAsw.revision, 2);
    assert.equal(status.revision, release.revision);
  }
  state.release = aswRelease(13, d => d.version++);
  state.badAsw = Buffer.alloc(state.release.asw.length);
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).openingAsw.meta.pendingRevision, 13);
  state.badAsw = null;
  await ui.checkReferenceNow();
  assert.equal((await ui.referenceStatus()).openingAsw.meta.previousRevision, 2);
  const corrupt = hash => fs.writeFileSync(path.join(dir, 'openingAsw/objects', hash), 'bad');
  corrupt(state.release.aswHash);
  assert.equal((await openApp().referenceStatus()).openingAsw.revision, 2);
  corrupt(first);
  assert.equal((await openApp().referenceStatus()).openingAsw.source, '随包');
});

function displayRelease(revision, edit = () => {}, editGroup = () => {}) {
  const data = structuredClone(displayTable);
  edit(data);
  const display = Buffer.from(JSON.stringify(data));
  const displayHash = sha(display);
  const release = makeRelease(revision, 0, payload => {
    const group = { schema: 1, requires: ['equipmentDisplay.v1'], minVersionCode: version,
      sourceVersion: String(data.version), objects: { groups: { bytes: display.length, sha256: displayHash } } };
    editGroup(group);
    payload.groups.equipmentDisplay = group;
  });
  return { ...release, display, displayHash, revision };
}

test('display labels work offline even when bundle metadata is unavailable', async t => {
  const { ui, state } = harness(t);
  state.noBundleInfo = true;
  const groups = await ui.loadEquipmentGroups();
  assert.equal(groups.label('i-1'), '小口径主炮');
  assert.equal(state.requests.length, 0);
});

test('an unreadable packaged display table leaves other settings and text-only filters usable', async t => {
  const { ui, state } = harness(t);
  state.noDisplay = true;
  const empty = await ui.loadEquipmentGroups();
  assert.equal(empty.inventoryKey(1), 'other');
  assert.equal(empty.label(empty.remodelKey(1)), '图标1');
  const status = await ui.referenceStatus();
  assert.equal(status.equipmentDisplay.source, '不可用');
  assert.equal(status.equipment.source, '随包');
  state.release = displayRelease(2);
  await ui.checkReferenceNow();
  const remote = await ui.loadEquipmentGroups();
  assert.equal(remote.label('i-1'), '小口径主炮');
  assert.equal(remote.chipIcon('i-1'), 0);
  await ui.rollbackReference(2, 0, 'equipmentDisplay');
  assert.equal(ui.referenceFailed(), true);
  assert.equal((await ui.referenceStatus()).equipmentDisplay.revision, 2);
});

test('display changes apply on page reopen and support independent rollback and offline resume', async t => {
  const { ui, state, openApp } = harness(t);
  state.release = makeRelease(1);
  await ui.checkReferenceNow();
  const original = await ui.loadEquipmentGroups();
  assert.equal((await ui.referenceStatus()).equipmentDisplay.source, '随包');
  const edit = data => {
    data.version++;
    data.groups[0].label = '新名称';
    data.groups.reverse();
    data.groups.unshift({ icon: 61, label: '新分组' });
  };
  state.release = displayRelease(2, edit);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.match(ui.referenceFeedback(), /装备显示分组已更新/);
  assert.equal(state.requests.length, 4);
  const next = await ui.loadEquipmentGroups();
  assert.equal(original.label('i-1'), '小口径主炮');
  assert.equal(original.inventoryKey(61), 'other');
  assert.equal(next.label('i-1'), '新名称');
  assert.equal(next.inventoryKey(61), 'i-61');
  assert.equal(next.chipIcon('i-61'), 0);
  assert.deepEqual(Array.from(next.visible(new Set(['i-1', 'i-2', 'i-61']))), ['i-61', 'i-2', 'i-1']);
  const status = await ui.referenceStatus();
  assert.equal(status.equipmentDisplay.count, 60);
  assert.equal(status.equipmentDisplay.version, '2');
  assert.equal(status.equipment.source, '随包');
  state.release = displayRelease(3, edit);
  await ui.checkReferenceNow();
  assert.equal(state.requests.length, 5);
  assert.doesNotMatch(ui.referenceFeedback(), /装备显示分组已更新/);
  await ui.rollbackReference(3, 0, 'equipmentDisplay');
  assert.equal((await ui.loadEquipmentGroups()).label('i-1'), '小口径主炮');
  assert.equal(next.label('i-1'), '新名称');
  state.release = null;
  const offline = openApp();
  assert.equal((await offline.referenceStatus()).equipmentDisplay.meta.skippedRevision, 3);
  await offline.resumeReference(3, 'equipmentDisplay');
  assert.equal((await offline.loadEquipmentGroups()).label('i-1'), '新名称');
  assert.equal(state.requests.length, 5);
  state.release = displayRelease(4);
  await offline.checkReferenceNow();
  await offline.rollbackReference(4, 3, 'equipmentDisplay');
  assert.equal((await openApp().loadEquipmentGroups()).label('i-1'), '新名称');
  assert.equal((await offline.referenceStatus()).revision, 4);
});

test('bad display data cannot replace the last good table or block remodel updates', async t => {
  const { ui, state, dir, openApp } = harness(t);
  state.release = displayRelease(2);
  const first = state.release.displayHash;
  await ui.checkReferenceNow();
  for (const release of [
    displayRelease(3, undefined, g => g.objects.groups.bytes = 32769),
    displayRelease(4, undefined, g => g.requires = ['equipment.v1']),
    displayRelease(5, undefined, g => g.sourceVersion = '99'),
    displayRelease(6, d => d.groups.push(d.groups[0])),
    displayRelease(7, d => d.groups[0].icon = -1),
    displayRelease(8, d => d.groups[0].label = ' '),
    displayRelease(9, d => d.groups[0].path = 'external.svg'),
  ]) {
    state.release = release;
    await ui.checkReferenceNow();
    assert.equal(ui.referenceFailed(), true);
    const status = await openApp().referenceStatus();
    assert.equal(status.equipmentDisplay.revision, 2);
    assert.equal(status.revision, release.revision);
  }
  state.release = displayRelease(10, d => d.version++);
  state.badDisplay = Buffer.from('truncated');
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).equipmentDisplay.meta.pendingRevision, 10);
  state.badDisplay = null;
  await ui.checkReferenceNow();
  assert.equal((await ui.referenceStatus()).equipmentDisplay.meta.previousRevision, 2);
  const corrupt = hash => fs.writeFileSync(path.join(dir, 'equipmentDisplay/objects', hash), 'bad');
  corrupt(state.release.displayHash);
  assert.equal((await openApp().referenceStatus()).equipmentDisplay.revision, 2);
  corrupt(first);
  assert.equal((await openApp().referenceStatus()).equipmentDisplay.source, '随包');
});

function equipmentObject(edit = () => {}, editGroup = () => {}) {
  const data = structuredClone(equipmentRules.bundledEquipmentRules(originalEquipment));
  edit(data);
  const rules = Buffer.from(JSON.stringify(data));
  const equipmentHash = sha(rules);
  const group = { schema: 1, requires: ['equipment.v1'], minVersionCode: version,
    sourceVersion: String(data.version), objects: { classification: { bytes: rules.length, sha256: equipmentHash } } };
  editGroup(group);
  return { group, rules, equipmentHash };
}

function equipmentRelease(revision, edit, editGroup) {
  const { group, rules, equipmentHash } = equipmentObject(edit, editGroup);
  const release = makeRelease(revision, 0, payload => { payload.groups.equipment = group; });
  return { ...release, rules, equipmentHash };
}

// Simulate the previous, already-installed revision. The opt-in modes authenticate
// archived and downloaded envelopes using the real app key, including after expiry.
async function seedPilotCache(dir, manifest, previous) {
  const envelope = previous === 1 ? JSON.stringify(first) :
    compile('../../ohosTest/ets/test/betaFixture')['SIGNED_BETA_V' + previous];
  async function seed(name, folder, data) {
    const record = await manifest.authenticate(envelope, version, name);
    assert.equal(record.revision, previous);
    const bytes = Buffer.from(JSON.stringify(data));
    assert.equal(sha(bytes), record.object.sha256, 'r' + previous + ' cache requires the original ' + name + ' table');
    fs.mkdirSync(path.join(folder, 'objects'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'objects', record.object.sha256), bytes);
    fs.writeFileSync(path.join(folder, 'active.json'), JSON.stringify({ envelope, checkedAt: 0 }));
  }
  await seed('remodel', dir, source);
  if (previous >= 2) await seed('equipment', path.join(dir, 'equipment'), equipmentRules.bundledEquipmentRules(originalEquipment));
  if (previous >= 3) await seed('expeditions', path.join(dir, 'expeditions'), expeditionTable);
  if (previous >= 4) {
    const panels = { equipmentDisplay: displayTable, openingAsw: aswTable, aaciShips: aaciTable, aaciParameters: parameterTable };
    for (const [name, data] of Object.entries(panels)) await seed(name, path.join(dir, name), data);
  }
}

test('the pinned key restores both public r2 groups offline', async t => {
  const { state, openApp, dir, manifest } = harness(t, false);
  state.realKey = true;
  await seedPilotCache(dir, manifest, 2);
  const status = await openApp().referenceStatus();
  assert.equal(status.source, 'Beta r2');
  assert.equal(status.equipment.source, 'Beta r2');
  assert.equal(status.expeditions.source, '随包');
  assert.deepEqual(state.requests, []);
});

async function pilotNetwork(t, mode) {
  if (mode === 'live') return { live: true };
  assert.equal(mode, 'local');
  const repo = path.resolve(process.env.KH_RESOURCE_REPO);
  const { loopback } = await import(require('node:url').pathToFileURL(path.join(repo, 'scripts/loopback.mjs')).href);
  const local = await loopback(path.join(repo, '.beta/site'));
  t.after(() => local.server.close());
  return { loopback: local };
}

test('the pinned key restores all three public r3 groups offline', async t => {
  const { state, openApp, dir, manifest } = harness(t, false);
  state.realKey = true;
  await seedPilotCache(dir, manifest, 3);
  const info = await openApp().referenceStatus();
  for (const group of [info, info.equipment, info.expeditions]) assert.equal(group.source, 'Beta r3');
  assert.deepEqual(state.requests, []);
});

// The preview uses the sibling publisher and disposable test key. Signed local
// and live runs always use the unmodified public key shipped with the app.
async function previewNetwork(names, revision) {
  const fromRepo = name => import(require('node:url').pathToFileURL(
    path.resolve(process.env.KH_RESOURCE_REPO, 'scripts', name + '.mjs')).href);
  const { readBetaSources } = await fromRepo('beta-sources');
  const { makeGroupPayload } = await fromRepo('manifest');
  const { data, ...groups } = await readBetaSources(names);
  const { objects, payload } = makeGroupPayload(data, 'beta', revision, Date.now(), groups);
  const preview = new Map(objects.map(bytes => [base + 'objects/sha256/' + sha(bytes), bytes]));
  preview.set(manifestUrl, Buffer.from(JSON.stringify({
    keyId: first.keyId, payloadBase64: payload.toString('base64'),
    signatureBase64: crypto.sign('sha256', payload, keys.privateKey).toString('base64'),
  })));
  return { preview };
}

const r4Groups = ['remodel', 'equipment', 'expeditions', 'equipmentDisplay', 'openingAsw', 'aaciShips', 'aaciParameters'];
const addedInR5 = ['quests', 'routes', 'specialAttacks', 'losBranches', 'transportPoints', 'damageScenarios', 'routeConfig'];
const allGroups = [...r4Groups, ...addedInR5];

test('the pinned key restores seven public r4 groups without the network', async t => {
  const { state, openApp, dir, manifest } = harness(t, false);
  state.realKey = true;
  await seedPilotCache(dir, manifest, 4);
  const info = await openApp().referenceStatus();
  for (const name of r4Groups) assert.equal((name === 'remodel' ? info : info[name]).source, 'Beta r4', name);
  for (const name of addedInR5) assert.equal(info[name].source, '随包', name);
  assert.deepEqual(state.requests, []);
});

async function verifyFullRollout(t, mode) {
  const { state, openApp, restart, dir, manifest } = harness(t, false);
  let network;
  if (mode === 'preview') {
    Object.assign(state, await previewNetwork(r4Groups, 4));
    const initial = openApp();
    await initial.checkReferenceNow();
    assert.equal(initial.referenceFailed(), false);
    state.preview = null;
    network = await previewNetwork(allGroups, 5);
  } else {
    state.realKey = true;
    await seedPilotCache(dir, manifest, 4);
    network = await pilotNetwork(t, mode);
  }
  const app = openApp();
  assert.equal((await app.referenceStatus()).revision, 4);
  async function refresh(client, requested) {
    state.requests.length = 0;
    Object.assign(state, network);
    await client.checkReferenceNow();
    state.preview = state.loopback = null;
    state.live = false;
    assert.equal(client.referenceFailed(), false);
    const record = (await restart().snapshot()).manifest;
    if (mode === 'preview') assert.equal(record.revision, 5);
    else assert(record.revision >= 5);
    const hasIndex = !!record.groups.avatars;
    assert.deepEqual(Object.keys(record.groups).sort(), [...allGroups, ...(hasIndex ? ['avatars'] : [])].sort());
    if (hasIndex && requested === addedInR5) requested = [...requested, 'avatars'];
    const urls = requested.map(name => base + 'objects/sha256/' + Object.values(record.groups[name].objects)[0].sha256);
    if (record.groups.routes?.airFactors && requested.includes('quests')) {
      urls.push(base + 'objects/sha256/' + record.groups.routes.airFactors.sha256);
    }
    assert.deepEqual([...state.requests].sort(), [manifestUrl, ...urls].sort());
    return record;
  }
  const active = await refresh(app, addedInR5);
  const label = 'Beta r' + active.revision;
  const cold = openApp();
  await automaticCheck(cold);
  const info = await cold.referenceStatus();
  for (const name of allGroups) assert.equal((name === 'remodel' ? info : info[name]).source, label, name);
  assert.equal(info.avatars.source, active.groups.avatars ? label : '舰名');
  const quests = await cold.loadQuestTables();
  const license = fs.readFileSync(path.join(main, 'resources/rawfile/data/quest_goals.LICENSE.txt'), 'utf8');
  assert.equal(quests.license.replaceAll('\r\n', '\n'), license.replaceAll('\r\n', '\n'));
  assert.equal(quests.goals.quests.length, 425);
  assert.equal(quests.formations.length, 348);
  assert.equal((await cold.loadRoutes()).maps.length, 37);
  assert(await cold.loadSpecialAttacks());
  assert(await cold.loadLoSBranches());
  assert(await cold.loadTransportPoints());
  assert(await cold.loadDamageScenarios());
  assert(await cold.loadRouteConfig());

  await cold.rollbackReference(active.revision, 0, 'quests');
  const held = openApp();
  const heldInfo = await held.referenceStatus();
  assert.equal(heldInfo.quests.source, '随包');
  assert.equal(heldInfo.routes.source, label);
  await held.resumeReference(active.revision, 'quests');
  assert.equal((await openApp().referenceStatus()).quests.source, label);
  assert.equal(state.requests.length, active.groups.avatars ? 9 : 8, 'reopening and changing local selections must not download');

  const hash = active.groups.routes.objects.atlas.sha256;
  fs.writeFileSync(path.join(dir, 'routes/objects', hash), 'truncated');
  const damaged = openApp();
  const status = await damaged.referenceStatus();
  assert.equal(status.routes.meta.pendingRevision, active.revision);
  assert.equal(status.routes.source, '随包');
  assert.equal(status.quests.source, label);
  await refresh(damaged, ['routes']);
  assert.equal((await openApp().referenceStatus()).routes.source, label);
}

if (process.env.KH_RESOURCE_REPO) {
  test('private publisher produces a route companion accepted by the app and reusable offline', async t => {
    const { ui, state, openApp } = harness(t);
    const fromRepo = name => import(require('node:url').pathToFileURL(
      path.resolve(process.env.KH_RESOURCE_REPO, 'scripts', name + '.mjs')).href);
    const { publish, latest } = await fromRepo('beta');
    const { readAir } = await fromRepo('air-factors');
    const { readRoutes } = await fromRepo('routes');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kh-air-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.mkdirSync(path.join(dir, 'history'));
    const key = keys.publicKey.export({ type: 'spki', format: 'der' });
    const sign = body => crypto.sign('sha256', body, keys.privateKey);
    const { info, bytes } = await readAir(await readRoutes());
    await publish(dir, key, { revision: 1, only: ['remodel', 'routes'], sign });
    await publish(dir, key, { revision: 2, air: info.sha256, sign });
    const release = await latest(dir, key);
    const envelope = JSON.parse(release.bytes);
    // The test adapter uses an ephemeral public key, never the production private key.
    envelope.keyId = first.keyId;
    state.preview = new Map([[manifestUrl, Buffer.from(JSON.stringify(envelope))]]);
    for (const digest of [...release.record.entries.map(e => e.info.sha256), info.sha256]) {
      const file = 'objects/sha256/' + digest;
      state.preview.set(base + file, fs.readFileSync(path.join(dir, 'site', file)));
    }
    await ui.checkReferenceNow();
    assert.equal(ui.referenceFailed(), false);
    state.preview = null;
    const held = await openApp().loadRoutes();
    assert.deepEqual(structuredClone(held.airFactors), JSON.parse(bytes));
  });

  test('full rollout preview adds seven groups to r4, switches offline and repairs only routes',
    t => verifyFullRollout(t, 'preview'));
}
if (process.env.KH_FULL_ROLLOUT) {
  const mode = process.env.KH_FULL_ROLLOUT;
  assert(['local', 'live'].includes(mode), 'KH_FULL_ROLLOUT must be local or live');
  test('signed full rollout over HTTPS (' + mode + ')', t => verifyFullRollout(t, mode));
}

async function verifyPanelUpgrade(t, mode) {
  const { state, openApp, restart, dir, manifest } = harness(t, false);
  const names = ['equipmentDisplay', 'openingAsw', 'aaciShips', 'aaciParameters'];
  const all = ['remodel', 'equipment', 'expeditions', ...names];
  const network = {};
  if (mode === 'preview') {
    state.release = expeditionRelease(3, undefined, undefined, true);
    await openApp().checkReferenceNow();
    state.release = null;
    Object.assign(network, await previewNetwork(all, 4));
  } else {
    state.realKey = true;
    await seedPilotCache(dir, manifest, 3);
    Object.assign(network, await pilotNetwork(t, mode));
  }

  const app = openApp();
  const old = await app.referenceStatus();
  assert.equal(old.expeditions.source, 'Beta r3');
  for (const name of names) assert.equal(old[name].source, '随包');
  state.requests.length = 0;
  Object.assign(state, network);
  await app.checkReferenceNow();
  state.live = false;
  state.preview = state.loopback = state.release = null;
  assert.equal(app.referenceFailed(), false);
  const record = (await restart().snapshot()).manifest;
  assert.equal(record.revision, 4);
  assert.deepEqual(Object.keys(record.groups).sort(), all.sort());
  const urls = names.map(name => base + 'objects/sha256/' + Object.values(record.groups[name].objects)[0].sha256);
  assert.deepEqual([...state.requests].sort(), [manifestUrl, ...urls].sort());

  const cold = openApp();
  await automaticCheck(cold);
  const installed = await cold.referenceStatus();
  for (const name of names) assert.equal(installed[name].source, 'Beta r4');
  assert.equal(installed.avatars.source, '舰名');
  assert.equal(installed.quests.source, '随包');
  const display = await cold.loadEquipmentGroups();
  for (const { icon, label } of displayTable.groups) assert.equal(display.label(display.inventoryKey(icon)), label);
  assert(await cold.loadOpeningAsw());
  assert(await cold.loadAaciData());
  await cold.rollbackReference(4, 0, 'equipmentDisplay');
  const held = openApp();
  const status = await held.referenceStatus();
  assert.equal(status.equipmentDisplay.source, '随包');
  for (const name of names.slice(1)) assert.equal(status[name].source, 'Beta r4');
  await held.resumeReference(4, 'equipmentDisplay');
  assert.equal((await openApp().referenceStatus()).equipmentDisplay.source, 'Beta r4');
  assert.equal(state.requests.length, 5, 'offline activation and local switching should reuse cached tables');
}

if (process.env.KH_RESOURCE_REPO) {
  test('panel preview upgrades r3 to r4 with four new objects', t => verifyPanelUpgrade(t, 'preview'));
}
if (process.env.KH_PANEL_PILOT) {
  const mode = process.env.KH_PANEL_PILOT;
  assert(['local', 'live'].includes(mode), 'KH_PANEL_PILOT must be local or live');
  test('signed panel pilot over HTTPS (' + mode + ')', t => verifyPanelUpgrade(t, mode));
}

async function verifyPilotUpgrade(t, mode, group) {
  const { state, openApp, restart, dir, manifest } = harness(t, false);
  const expeditions = group === 'expeditions';
  const revision = expeditions ? 3 : 2;
  const label = 'Beta r' + revision;
  const network = {};
  if (mode === 'mock') {
    state.release = expeditions ? equipmentRelease(2) : makeRelease(1);
    await openApp().checkReferenceNow();
    network.release = expeditions ? expeditionRelease(3, undefined, undefined, true) : equipmentRelease(2);
  } else {
    state.realKey = true;
    await seedPilotCache(dir, manifest, revision - 1);
    Object.assign(network, await pilotNetwork(t, mode));
  }
  const app = openApp();
  const before = await app.referenceStatus();
  assert.equal(before.source, 'Beta r' + (revision - 1));
  if (expeditions) assert.equal(before.equipment.source, 'Beta r2');
  assert.equal(before[group].source, '随包');
  const upgrade = async client => {
    state.requests.length = 0;
    Object.assign(state, network);
    await client.checkReferenceNow();
    state.loopback = state.release = null;
    state.live = false;
    assert.equal(client.referenceFailed(), false);
    const record = (await restart().snapshot()).manifest;
    assert.equal(record.revision, revision);
    const expected = expeditions ? ['equipment', 'expeditions', 'remodel'] : ['equipment', 'remodel'];
    assert.deepEqual(Object.keys(record.groups).sort(), expected);
    for (const name of expected) {
      await assert.rejects(manifest.authenticate(record.envelope, 1000010, name), /Incompatible/);
    }
    const info = record.groups[group].objects[expeditions ? 'requirements' : 'classification'];
    assert.deepEqual(state.requests, [manifestUrl, base + 'objects/sha256/' + info.sha256]);
    const file = path.join(dir, group, 'objects', info.sha256);
    const bytes = fs.readFileSync(file);
    assert.equal(sha(bytes), info.sha256);
    assert.equal(bytes.length, info.bytes);
    const table = expeditions ? expeditionTable : equipmentRules.bundledEquipmentRules(originalEquipment);
    assert.deepEqual(JSON.parse(bytes), JSON.parse(JSON.stringify(table)));
    return file;
  };
  const file = await upgrade(app);
  assert.equal((await app.referenceStatus())[group].next, label);
  const offline = openApp();
  await automaticCheck(offline);
  await offline.loadEquipmentClassification();
  if (expeditions) assert.equal((await offline.loadExpeditions()).missions.length, 65);
  const installed = await offline.referenceStatus();
  assert.equal(installed[group].source, label);
  assert.equal(installed.equipment.source, label);
  assert.equal(installed.quests.source, '随包');
  assert.equal(installed.avatars.source, '舰名');
  await offline.rollbackReference(revision, 0, group);
  const held = openApp();
  const fallback = await held.referenceStatus();
  assert.equal(fallback[group].source, '随包');
  assert.equal(fallback.source, label);
  if (expeditions) assert.equal(fallback.equipment.source, label);
  await held.resumeReference(revision, group);
  assert.equal((await openApp().referenceStatus())[group].source, label);
  assert.equal(state.requests.length, 2, 'offline restart, rollback and resume must not download');

  fs.writeFileSync(file, 'corrupt');
  const damaged = openApp();
  const status = await damaged.referenceStatus();
  assert.equal(status[group].source, '随包');
  assert.equal(status[group].meta.pendingRevision, revision);
  assert.equal(status.source, label);
  assert.equal(await upgrade(damaged), file);
  assert.equal((await openApp().referenceStatus())[group].source, label);
}

for (const [group, key, previous] of [['equipment', 'KH_EQUIPMENT_PILOT', 1], ['expeditions', 'KH_EXPEDITION_PILOT', 2]]) {
  const mode = process.env[key];
  test(`lite r${previous} to r${previous + 1} fetches only ${group} and repairs it independently`,
    t => verifyPilotUpgrade(t, 'mock', group));
  if (mode) {
    assert(['local', 'live'].includes(mode), key + ' must be local or live');
    test(`signed ${group} pilot over HTTPS (${mode})`, t => verifyPilotUpgrade(t, mode, group));
  }
}

test('panel tags honor exclusions, distinct resistance tiers and atomic index replacement', () => {
  const panel = panelModule();
  const icons = compile('features/panel/panelConfig', { './equipmentClassification': panel });
  const data = structuredClone(equipmentRules.bundledEquipmentRules(originalEquipment));
  panel.installEquipmentClassification('a', data);
  assert.match(icons.equipLabel(17, 15, 226), /17-2\.svg$/);
  assert.match(icons.equipLabel(17, 15, 44), /17\.svg$/);
  assert.match(icons.equipLabel(10, 11, 1), /10-11\.svg$/);
  assert(panel.isLandAttackBomber(319));
  assert.deepEqual([319, 100, 199, 323, 561, 44].map(id => panel.getAntiAirResistanceType(id)), [1,2,3,4,5,0]);
  Object.assign(data.equipmentGroups.landAttackBomber, {
    equipTypes: [7], iconIds: [8], excludeMasterIds: [888], nameIncludesAny: ['攻'], nameExcludesAny: ['除外'],
  });
  data.equipmentGroups.depthCharge.includeMasterIds = [44];
  assert.equal(panel.isLandAttackBomber(777, 7), false);
  panel.installEquipmentClassification('b', data);
  assert(panel.isLandAttackBomber(777, 7));
  assert(panel.isLandAttackBomber(777, 0, 8));
  assert(panel.isLandAttackBomber(777, 0, 0, '攻撃'));
  assert.equal(panel.isLandAttackBomber(888, 7), false);
  assert.equal(panel.isLandAttackBomber(319, 7, 8, '除外'), false);
  assert.equal(panel.isLandAttackBomber(0, 7), false);
  data.equipmentGroups.antiAirResistanceType1.includeMasterIds.push(561);
  assert.throws(() => panel.installEquipmentClassification('c', data), /Conflicting/);
  assert.equal(panel.getAntiAirResistanceType(561), 5);
  assert.match(icons.equipLabel(17, 15, 44), /17-2\.svg$/);
  assert.match(icons.equipLabel(17, 15, 226), /17\.svg$/);
  // Execute the actual combat predicates with opposite icon overrides. Do not export them in the app.
  const detector = scenarioModule();
  detector.installDamageScenarios(scenarioTable);
  const battle = compile('features/calc/damage/scenario_builder', {
    './scenarioIndex': detector,
    './damage_types': { DayAttackType: {} }, './attack_power': {}, './day_attack_rate': {}, './improvement_bonus': {},
    '../rate/night_cutin_rate': { NightCutInType: {} }, '../rate/rate_types': {},
    '../../../domain/models': { SlotItemEquipType: { DepthCharge: 15 } },
  }, 'exports.narrow = isNarrowDepthCharge; exports.projector = isDepthChargeProjector;');
  assert(battle.narrow({ masterId: 226, equipType: 15, name: '' }));
  assert(battle.projector({ masterId: 44, equipType: 15, name: '' }));
  assert.equal(battle.narrow({ masterId: 44, equipType: 15, name: '' }), false);
});

test('equipment activation waits for a cold start, reuses unchanged objects and permits independent rollback', async t => {
  const { state, openApp } = harness(t);
  const panel = panelModule();
  const ui = openApp(panel);
  state.release = makeRelease(1);
  await ui.checkReferenceNow();
  await ui.loadEquipmentClassification();
  assert.equal((await ui.referenceStatus()).equipment.source, '随包');
  assert.equal(panel.isDepthChargeIconMasterId(9001), false);
  const add = data => { data.version++; data.equipmentGroups.depthCharge.includeMasterIds.push(9001); };
  state.release = equipmentRelease(2, add);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.equal((await ui.referenceStatus()).equipment.next, 'Beta r2');
  assert.equal(panel.isDepthChargeIconMasterId(9001), false);
  assert.equal(state.requests.length, 4);
  const changed = panelModule();
  const next = openApp(changed);
  await automaticCheck(next);
  await next.loadEquipmentClassification();
  assert(changed.isDepthChargeIconMasterId(9001));
  assert.equal((await next.referenceStatus()).equipment.version, '3');
  assert.equal(state.requests.length, 4);
  state.release = equipmentRelease(3, add);
  await next.checkReferenceNow();
  assert.equal(state.requests.length, 5);
  await next.rollbackReference(3, 0, 'equipment');
  assert.equal((await next.referenceStatus()).equipment.next, '随包');
  assert(changed.isDepthChargeIconMasterId(9001));
  const held = openApp();
  await held.checkReferenceNow();
  const status = await held.referenceStatus();
  assert.equal(status.revision, 3);
  assert.equal(status.equipment.meta.skippedRevision, 3);
  assert.equal(status.equipment.source, '随包');
  state.release = null;
  await held.resumeReference(3, 'equipment');
  assert.equal((await openApp().referenceStatus()).equipment.source, 'Beta r3');
});

test('bad equipment payloads and incompatible capabilities do not replace or block other groups', async t => {
  const { state, ui, openApp, dir } = harness(t);
  state.release = equipmentRelease(2);
  await ui.checkReferenceNow();
  const first = state.release.equipmentHash;
  for (const bad of [
    equipmentRelease(3, d => delete d.equipmentGroups.landAttackBomber),
    equipmentRelease(4, d => d.equipmentGroups.depthCharge.includeMasterIds.push(-1)),
    equipmentRelease(5, undefined, g => g.requires = ['equipment.v2']),
    equipmentRelease(6, undefined, g => g.sourceVersion = '98'),
    equipmentRelease(7, undefined, g => g.objects.classification.bytes = 131073),
  ]) {
    state.release = bad;
    await ui.checkReferenceNow();
    assert(ui.referenceFailed());
    assert.equal((await openApp().referenceStatus()).equipment.revision, 2);
  }
  assert.equal((await ui.referenceStatus()).revision, 7);
  state.release = equipmentRelease(8, d => d.version++);
  state.badEquipment = Buffer.from('bad');
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).equipment.meta.pendingRevision, 8);
  state.badEquipment = null;
  await ui.checkReferenceNow();
  assert.equal((await ui.referenceStatus()).equipment.meta.previousRevision, 2);
  fs.writeFileSync(path.join(dir, 'equipment/objects', state.release.equipmentHash), 'truncated');
  assert.equal((await openApp().referenceStatus()).equipment.revision, 2);
  fs.writeFileSync(path.join(dir, 'equipment/objects', first), 'truncated');
  assert.equal((await openApp().referenceStatus()).equipment.source, '随包');
});

function expeditionRelease(revision, edit = () => {}, editGroup = () => {}, keepEquipment = false) {
  const data = structuredClone(expeditionTable);
  edit(data);
  const expeditions = Buffer.from(JSON.stringify(data));
  const expeditionHash = sha(expeditions);
  const equipment = keepEquipment ? equipmentObject() : null;
  const release = makeRelease(revision, 0, payload => {
    if (equipment) payload.groups.equipment = equipment.group;
    const group = { schema: 1, requires: ['expeditions.v1'], minVersionCode: version,
      sourceVersion: String(data.version), objects: { requirements: { bytes: expeditions.length, sha256: expeditionHash } } };
    editGroup(group);
    payload.groups.expeditions = group;
  });
  return { ...release, expeditions, expeditionHash, rules: equipment?.rules, equipmentHash: equipment?.equipmentHash };
}

test('one expedition snapshot for both consumers, with offline rollback and cold-start activation', async t => {
  const { state, openApp, ui } = harness(t);
  state.release = makeRelease(1);
  await ui.checkReferenceNow();
  const bundled = await ui.loadExpeditions();
  assert.equal((await ui.referenceStatus()).expeditions.source, '随包');
  state.release = expeditionRelease(2, d => { d.version++; d.missions[0].morale_min = 42; });
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.equal(state.requests.length, 4);
  assert.equal(await ui.loadExpeditions(), bundled);
  assert.equal((await ui.referenceStatus()).expeditions.next, 'Beta r2');
  const active = openApp();
  await automaticCheck(active);
  assert.equal(state.requests.length, 4);
  const mission = await active.loadExpeditions();
  assert.equal((await active.loadExpeditions()), mission);
  assert.equal(mission.missions[0].morale_min, 42);
  assert.equal((await active.referenceStatus()).expeditions.version, String(mission.version));
  state.release = expeditionRelease(3);
  await active.checkReferenceNow();
  assert.equal((await active.referenceStatus()).expeditions.meta.previousRevision, 2);
  await active.rollbackReference(3, 2, 'expeditions');
  const held = openApp();
  await held.checkReferenceNow();
  assert.equal((await held.loadExpeditions()).missions[0].morale_min, 42);
  assert.equal((await held.referenceStatus()).revision, 3);
  assert.equal((await held.referenceStatus()).expeditions.meta.skippedRevision, 3);
  state.release = null;
  await held.resumeReference(3, 'expeditions');
  assert.equal((await openApp().referenceStatus()).expeditions.revision, 3);
});

test('bad expedition updates preserve prior conditions and independent remodel updates', async t => {
  const { state, ui, openApp, dir } = harness(t);
  state.release = expeditionRelease(2);
  const hash = state.release.expeditionHash;
  await ui.checkReferenceNow();
  for (const bad of [
    expeditionRelease(3, d => d.missions[0].big_success = null),
    expeditionRelease(4, d => d.missions[0].required_shiptype_schemes = [[]]),
    expeditionRelease(5, undefined, g => g.sourceVersion = '99'),
    expeditionRelease(6, undefined, g => g.requires = ['expeditions.v2']),
    expeditionRelease(7, undefined, g => g.objects.requirements.bytes = 524289),
  ]) {
    state.release = bad;
    await ui.checkReferenceNow();
    assert(ui.referenceFailed());
    assert.equal((await openApp().referenceStatus()).expeditions.revision, 2);
  }
  assert.equal((await ui.referenceStatus()).revision, 7);
  state.release = expeditionRelease(8, d => d.version++);
  state.badExpedition = Buffer.from('truncated');
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).expeditions.meta.pendingRevision, 8);
  state.badExpedition = null;
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).expeditions.revision, 8);
  fs.writeFileSync(path.join(dir, 'expeditions/objects', state.release.expeditionHash), 'corrupt');
  assert.equal((await openApp().referenceStatus()).expeditions.revision, 2);
  fs.writeFileSync(path.join(dir, 'expeditions/objects', hash), 'corrupt');
  assert.equal((await openApp().referenceStatus()).expeditions.source, '随包');
});

function routeRelease(revision, edit = () => {}, editGroup = () => {}) {
  const data = structuredClone(routeAtlas);
  edit(data);
  const atlas = Buffer.from(JSON.stringify(data));
  const routeHash = sha(atlas);
  const release = makeRelease(revision, 0, payload => {
    const group = { schema: 1, requires: ['routes.v1'], minVersionCode: version,
      sourceVersion: data.end, topology: routeRules.ROUTE_TOPOLOGY,
      objects: { atlas: { bytes: atlas.length, sha256: routeHash } } };
    editGroup(group);
    payload.groups.routes = group;
  });
  return { ...release, atlas, routeHash };
}

function withAir(revision, edit = () => {}, changeRoutes, changeInfo = () => {}) {
  const factors = structuredClone(require('../entry/src/main/resources/rawfile/data/air_factors.json'));
  edit(factors);
  const air = Buffer.from(JSON.stringify(factors)), airHash = sha(air);
  const release = routeRelease(revision, changeRoutes, g => {
    g.airFactors = { bytes: air.length, sha256: airHash };
    changeInfo(g.airFactors);
  });
  return { ...release, air, airHash };
}

test('route factors activate and roll back with their atlas, even if only the companion changes', async t => {
  const { ui, state, openApp, dir } = harness(t);
  state.release = routeRelease(2);
  await ui.checkReferenceNow();
  const held = await ui.loadRoutes();
  state.release = withAir(3, a => a.source = 'first');
  const before = state.requests.length;
  await ui.checkReferenceNow();
  assert.equal(state.requests.length, before + 2);
  assert.equal(held.airFactors, undefined);
  assert.match(ui.referenceFeedback(), /航线资料已更新/);
  const original = await ui.loadRoutes();
  assert.equal(original.airFactors.source, 'first');
  state.release = withAir(4, a => a.source = 'second');
  await ui.checkReferenceNow();
  assert.equal(original.airFactors.source, 'first');
  assert.equal((await ui.referenceStatus()).routes.meta.previousRevision, 3);
  const hash = state.release.airHash;
  state.release = null;
  await ui.rollbackReference(4, 3, 'routes');
  assert.equal((await openApp().loadRoutes()).airFactors.source, 'first');
  await ui.resumeReference(4, 'routes');
  assert.equal((await openApp().loadRoutes()).airFactors.source, 'second');
  fs.writeFileSync(path.join(dir, 'routes/air', hash), 'bad');
  assert.equal((await openApp().loadRoutes()).airFactors.source, 'first');
});

test('bad, missing or inconsistent air factors cannot replace a working route snapshot', async t => {
  const { ui, state, openApp } = harness(t);
  state.release = withAir(2);
  await ui.checkReferenceNow();
  const change = d => d.maps[0].nodes[1].enemies[0].count++;
  for (const candidate of [
    withAir(3, a => delete a.ships['1501'], change),
    withAir(4, a => a.radii['6-5'].UNKNOWN = 4, change),
    withAir(5, a => a.ships['1501'].weight = -1, change),
    withAir(6, undefined, change, info => info.bytes = 262145),
    routeRelease(7, change),
  ]) {
    state.release = candidate;
    await ui.checkReferenceNow();
    assert(ui.referenceFailed());
    assert.equal((await openApp().referenceStatus()).routes.revision, 2);
  }
  state.release = withAir(8, a => a.source = 'repair', change);
  state.badAir = Buffer.from('bad');
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).routes.revision, 2);
  state.badAir = null;
  await ui.checkReferenceNow();
  assert.equal((await openApp().loadRoutes()).airFactors.source, 'repair');
});

test('routes remain usable offline when the update manager cannot initialize', async t => {
  const { ui, state } = harness(t);
  state.noBundleInfo = true;
  assert.deepEqual(structuredClone(await ui.loadRoutes()), routeAtlas);
  assert.equal(state.requests.length, 0);
});

test('a higher revision with the same route data neither downloads nor announces a new atlas', async t => {
  const { ui, state } = harness(t);
  state.release = routeRelease(2);
  await ui.checkReferenceNow();
  assert.match(ui.referenceFeedback(), /航线资料已更新/);
  const prior = state.requests.length;
  state.release = routeRelease(3);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.equal((await ui.referenceStatus()).routes.revision, 3);
  assert.equal(state.requests.length, prior + 1);
  assert.doesNotMatch(ui.referenceFeedback(), /航线资料已更新/);
});

test('route samples activate on reopen, reuse other objects and roll back or resume offline', async t => {
  const { ui, openApp, state } = harness(t);
  state.release = makeRelease(1);
  await ui.checkReferenceNow();
  const first = await ui.loadRoutes();
  assert.equal((await ui.referenceStatus()).routes.source, '随包');
  const sample = atlas => atlas.maps[0].nodes[1].enemies[0];
  const count = sample(first).count;
  state.release = routeRelease(2, d => {
    d.end = '2026-12-10';
    sample(d).count++;
    sample(d).main = [9901];
    d.names['9901'] = 'Sample';
  });
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.equal(state.requests.length, 4);
  assert.equal(sample(first).count, count);
  assert.equal(first.names['9901'], undefined);
  const second = await ui.loadRoutes();
  assert.equal(sample(second).count, count + 1);
  assert.equal(second.names[sample(second).main[0]], 'Sample');
  assert.equal((await ui.referenceStatus()).routes.version, '2026-12-10');
  await ui.checkReferenceNow();
  assert.equal(state.requests.length, 5);
  await ui.rollbackReference(2, 0, 'routes');
  assert.equal((await ui.referenceStatus()).routes.source, '随包');
  const held = openApp();
  await automaticCheck(held);
  assert.equal((await held.referenceStatus()).routes.meta.skippedRevision, 2);
  assert.equal((await held.referenceStatus()).revision, 2);
  state.release = null;
  await held.resumeReference(2, 'routes');
  assert.equal(sample(await held.loadRoutes()).count, count + 1);
  state.release = routeRelease(3);
  await held.checkReferenceNow();
  await held.rollbackReference(3, 2, 'routes');
  assert.equal((await openApp().referenceStatus()).routes.revision, 2);
  assert.equal(sample(await held.loadRoutes()).count, count + 1);
});

test('route topology is verified before download and rechecked from authenticated bytes', async t => {
  const { ui, state, openApp, dir } = harness(t);
  state.release = routeRelease(2);
  const hash = state.release.routeHash;
  await ui.checkReferenceNow();
  assert.equal((await ui.referenceStatus()).routes.revision, 2);
  const before = state.requests.length;
  for (const bad of [
    routeRelease(3, undefined, g => g.requires = ['routes.v2']),
    routeRelease(4, undefined, g => g.topology = '0'.repeat(64)),
    routeRelease(5, undefined, g => g.objects.atlas.bytes = 1048577),
  ]) {
    state.release = bad;
    await ui.checkReferenceNow();
    assert(ui.referenceFailed());
  }
  assert.deepEqual(state.requests.slice(before), [manifestUrl, manifestUrl, manifestUrl]);
  for (const bad of [
    routeRelease(6, d => d.maps[0].nodes[1].x++),
    routeRelease(7, d => d.maps[0].edges[1].to = 'C'),
    routeRelease(8, d => d.maps.find(m => m.id === '5-6').breakpoints[0]++),
    routeRelease(9, d => delete d.names['1501']),
    routeRelease(10, d => d.maps[0].nodes[1].enemies[0].scope = { stages: [2] }),
    routeRelease(11, undefined, g => g.sourceVersion = '2026-10-01'),
  ]) {
    state.release = bad;
    await ui.checkReferenceNow();
    assert(ui.referenceFailed());
    assert.equal((await ui.referenceStatus()).routes.revision, 2);
  }
  assert.equal((await ui.referenceStatus()).revision, 11);
  state.release = routeRelease(12, d => d.maps[0].nodes[1].enemies[0].count++);
  state.badAtlas = Buffer.from('bad');
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).routes.meta.pendingRevision, 12);
  state.badAtlas = null;
  await ui.checkReferenceNow();
  assert.equal((await openApp().referenceStatus()).routes.revision, 12);
  fs.writeFileSync(path.join(dir, 'routes/objects', state.release.routeHash), 'bad');
  assert.equal((await openApp().referenceStatus()).routes.revision, 2);
  fs.writeFileSync(path.join(dir, 'routes/objects', hash), 'bad');
  assert.equal((await openApp().referenceStatus()).routes.source, '随包');
});

// Tiny, deterministic RGBA PNGs for both the mock resource manager and HTTP responses.
// Only these synthetic IDs exist in the simulated legacy full build.
function fixtureAvatar(id) {
  if (id === 254) id = 1;
  if (![1, 2, 6, 10].includes(id)) throw new Error('No test portrait for ' + id);
  const size = 32;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  const scanlines = Buffer.alloc((size * 4 + 1) * size);
  scanlines[1] = id;
  scanlines[4] = 255;
  function chunk(type, data) {
    const bytes = Buffer.alloc(12 + data.length);
    bytes.writeUInt32BE(data.length);
    bytes.write(type, 4, 'ascii');
    data.copy(bytes, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(scanlines)), chunk('IEND', Buffer.alloc(0))]);
}
function avatarSample(id, ids = [id]) {
  const bytes = fixtureAvatar(id);
  return { sha256: sha(bytes), bytes: bytes.length, size: bytes.readUInt32BE(16), ids };
}

function avatarRelease(revision, index, edit = () => {}) {
  const avatarIndex = Buffer.from(JSON.stringify(index));
  const avatarHash = sha(avatarIndex);
  const release = makeRelease(revision, 0, payload => {
    const group = { schema: 1, requires: ['avatars.v1'], minVersionCode: version, sourceVersion: String(index.version),
      objects: { index: { bytes: avatarIndex.length, sha256: avatarHash } } };
    edit(group);
    payload.groups.avatars = group;
  });
  return { ...release, avatarHash, avatarIndex };
}

test('an optional signed avatar index can be activated and restored without fetching any PNG', async t => {
  const { state, avatars, dir } = harness(t);
  const store = avatars();
  state.release = makeRelease(1);
  await store.refresh(true);
  assert.equal(await store.snapshot(), null);
  const first = { schema: 1, version: 1, images: [avatarSample(1, [1, 254])] };
  state.release = avatarRelease(2, first);
  await store.refresh(true);
  assert.deepEqual(structuredClone((await store.snapshot()).data), first);
  assert.deepEqual(state.requests, [manifestUrl, manifestUrl, base + 'objects/sha256/' + state.release.avatarHash]);
  const old = state.release.avatarHash;
  state.release = avatarRelease(3, { schema: 1, version: 2, images: [avatarSample(2)] });
  await store.refresh(true);
  assert.equal((await store.status()).previousRevision, 2);
  const current = state.release.avatarHash;
  state.release = null;
  const requests = state.requests.length;
  const offline = avatars();
  await offline.rollback(3, 2);
  assert.equal((await avatars().snapshot()).data.version, 1);
  await offline.resume(3);
  assert.equal((await avatars().snapshot()).data.version, 2);
  fs.writeFileSync(path.join(dir, 'avatars/objects', current), 'damaged');
  assert.equal((await avatars().snapshot()).data.version, 1);
  fs.writeFileSync(path.join(dir, 'avatars/objects', old), 'damaged');
  assert.equal(await avatars().snapshot(), null);
  assert.equal(state.requests.length, requests);
});

test('invalid capabilities, sizes, versions or repeated avatar IDs leave the active index intact', async t => {
  const { state, avatars, manifest } = harness(t);
  const store = avatars();
  const first = { schema: 1, version: 1, images: [avatarSample(1)] };
  state.release = avatarRelease(1, first);
  await store.refresh(true);
  for (const edit of [g => g.requires = ['avatars.v2'], g => g.objects.index.bytes = 524289]) {
    const requests = state.requests.length;
    state.release = avatarRelease(2, first, edit);
    await assert.rejects(store.refresh(true));
    assert.equal(state.requests.length, requests + 1);
  }
  state.release = avatarRelease(2, first, g => g.sourceVersion = '2');
  await assert.rejects(store.refresh(true), /avatar version/);
  state.release = avatarRelease(3, { ...first, images: [avatarSample(1), avatarSample(2, [1])] });
  await assert.rejects(store.refresh(true), /avatar ID/);
  assert.equal((await avatars().snapshot()).manifest.revision, 1);
  const bytes = fixtureAvatar(1);
  const image = first.images[0];
  await manifest.verifyAvatarImage(image, bytes);
  await assert.rejects(manifest.verifyAvatarImage({ ...image, size: image.size - 1 }, bytes));
  const changed = Buffer.from(bytes);
  changed[50] ^= 1;
  await assert.rejects(manifest.verifyAvatarImage(image, changed), /avatar content/);
});

test('the default app uses ship names before initialization and excludes avatar files at build time', () => {
  const policy = compile('features/game/shipAvatar', { './avatarIndex': avatarRules });
  assert.equal(policy.hasBundledAvatars, false);
  const directory = path.join(main, 'resources/rawfile/ship/avatar');
  assert.deepEqual(fs.existsSync(directory) ? fs.readdirSync(directory) : [], [], 'Portraits belong in the private repository');
  assert.equal(policy.getShipAvatarPath(1), '');
  const profile = fs.readFileSync(path.resolve(main, '../../build-profile.json5'), 'utf8');
  const { buildOption } = JSON.parse(profile.replace(/,\s*([}\]])/g, '$1'));
  assert.equal(buildOption.arkOptions.buildProfileFields.BUNDLED_AVATARS, false);
  assert(buildOption.resOptions.ignoreResourcePattern.includes('avatar'));
});

test('visible avatars share download slots and eviction protects in-use content', () => {
  const { getShipAvatarPath, nextAvatarBatch, avatarEvictions } = avatarPolicy;
  const images = [avatarSample(1, [1, 254]), avatarSample(2), avatarSample(6), avatarSample(10)];
  const lookup = avatarRules.avatarsById({ schema: 1, version: 1, images });
  const visible = [999998, 1, 254, 2, 6, 10];
  const batch = (seen, busy) => Array.from(nextAvatarBatch(visible, lookup, new Set(seen), new Set(busy)));
  assert.deepEqual(batch([], []), images.slice(0, 3));
  assert.deepEqual(batch([images[0].sha256], [images[1].sha256]), images.slice(2));
  assert.deepEqual(batch([], ['a', 'b', 'c']), []);
  assert.equal(getShipAvatarPath(254), 'resource://RAWFILE/ship/avatar/254.png');
  for (const bad of [0, -1, 1.5, NaN, Infinity, '../1']) assert.equal(getShipAvatarPath(bad), '');
  const files = [2, 1, 3].map(n => ({ sha256: String(n), bytes: 10, lastUsed: n }));
  assert.deepEqual(Array.from(avatarEvictions(files, new Set(['1']), 10, 30)), ['2']);
  assert.deepEqual(Array.from(avatarEvictions(files, new Set(), 0, 30)), []);
  assert.equal(avatarEvictions(files, new Set(['3', '1']), 16, 30), null);
});

async function waitForAvatar(condition) {
  const until = Date.now() + 6000;
  while (!condition()) {
    if (Date.now() >= until) assert.fail('Timed out waiting for avatar state');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

function imageServer(state, ...ids) {
  state.images = new Map(ids.map(id => {
    const bytes = fixtureAvatar(id);
    return [base + 'objects/sha256/' + sha(bytes), bytes];
  }));
  return () => state.requests.filter(url => state.images.has(url));
}

test('avatar subscriptions reuse bundled bytes, fetch only visible changes and restore from disk offline', async t => {
  const { ui, openApp, state, dir } = harness(t);
  const hits = imageServer(state, 1, 2, 6);
  const index = { schema: 1, version: 1, images: [
    avatarSample(1), avatarSample(2, [900001, 900002]), avatarSample(6, [900003]),
  ] };
  state.release = avatarRelease(2, index);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.equal((await ui.referenceStatus()).avatars.count, 4);
  assert.deepEqual(hits(), []);
  const paths = new Map();
  const stop = [1, 900001, 900002, 999999].map(id => ui.watchAvatar(id, url => paths.set(id, url)));
  await waitForAvatar(() => paths.get(1) && paths.get(900002));
  assert.equal(paths.get(1), avatarPolicy.getShipAvatarPath(1));
  assert.equal(paths.get(900001), paths.get(900002));
  assert.match(paths.get(900001), /^file:.*[a-f0-9]{64}\.png$/);
  assert.equal(paths.has(999999), false);
  assert.deepEqual(hits(), [base + 'objects/sha256/' + index.images[1].sha256]);
  assert.deepEqual(structuredClone((await ui.referenceStatus()).avatarUsage), { files: 1, bytes: fixtureAvatar(2).length });
  stop.forEach(unsubscribe => unsubscribe());
  await ui.setReferenceAutoUpdate(false);
  state.release = null;
  const offline = openApp();
  const previousRequests = state.requests.length;
  await automaticCheck(offline);
  let local = '';
  offline.watchAvatar(900001, url => { local = url; });
  offline.watchAvatar(900003, () => {});
  await waitForAvatar(() => local);
  assert.equal(local, paths.get(900001));
  assert.equal(state.requests.length, previousRequests);
  await offline.rollbackReference(2, 0, 'avatars');
  assert.equal(local, '');
  assert.equal((await offline.referenceStatus()).avatars.source, '随包');
  await offline.resumeReference(2, 'avatars');
  await waitForAvatar(() => local);
  const extra = path.join(dir, 'avatars/png/keep.txt');
  fs.writeFileSync(extra, 'untouched');
  await offline.clearAvatarCache();
  assert.equal(local, '');
  assert.equal((await offline.referenceStatus()).avatarUsage.files, 0);
  assert.equal((await offline.referenceStatus()).avatars.revision, 2);
  assert.ok(fs.existsSync(extra));
  assert.equal(state.requests.length, previousRequests);
});

test('avatar jobs share three slots, drop hidden entries and never commit a stale image after clear', async t => {
  const { cache, state, dir } = harness(t);
  const ids = [1, 2, 6, 10];
  const hits = imageServer(state, ...ids);
  const images = ids.map((id, i) => avatarSample(id, [900001 + i]));
  state.release = makeRelease(1);
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  state.onImage = () => hold;
  const service = cache();
  service.allowDownloads(true);
  service.install({ schema: 1, version: 1, images });
  const paths = [];
  const stop = images.map(img => service.watch(img.ids[0], url => { if (url) paths.push(url); }));
  await waitForAvatar(() => hits().length === 3);
  stop[3]();
  await service.clear();
  release();
  await waitForAvatar(() => !service.busy.size);
  assert.equal(hits().length, 3);
  assert.equal(paths.length, 0);
  assert.equal((await service.usage()).bytes, 0);
  assert.equal(fs.existsSync(path.join(dir, 'avatars/png')), false);
  service.retry();
  await waitForAvatar(() => paths.length === 3);
  assert.equal((await service.usage()).files, 3);
  assert.equal(hits().length, 6);
  assert(!hits().some(url => url.includes(images[3].sha256)));
});

test('an old index response cannot displace a newer visible image or write it to the cache', async t => {
  const { state, cache } = harness(t);
  const hits = imageServer(state, 1, 2);
  const service = cache();
  const old = avatarSample(1, [900001]), next = avatarSample(2, [900001]);
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  state.onImage = url => url.endsWith(old.sha256) ? hold : Promise.resolve();
  state.release = makeRelease(1);
  service.allowDownloads(true);
  service.install({ schema: 1, version: 1, images: [old] });
  const shown = [];
  service.watch(900001, url => { if (url) shown.push(url); });
  await waitForAvatar(() => hits().length === 1);
  service.install({ schema: 1, version: 2, images: [next] });
  await waitForAvatar(() => shown.length === 1);
  release();
  await waitForAvatar(() => !service.busy.size);
  assert.equal(shown.length, 1);
  assert.ok(shown[0].includes(next.sha256));
  assert.equal((await service.usage()).bytes, next.bytes);
});

test('damaged images, interrupted writes, retry and eviction respect the avatar budget and pinned files', async t => {
  const { cache, state, dir } = harness(t);
  const hits = imageServer(state, 1, 2);
  const a = avatarSample(1, [900001]), b = avatarSample(2, [900002]);
  const service = cache(Math.max(a.bytes, b.bytes));
  const pathA = path.join(dir, 'avatars/png', a.sha256 + '.png');
  const pathB = path.join(dir, 'avatars/png', b.sha256 + '.png');
  fs.mkdirSync(path.dirname(pathA), { recursive: true });
  fs.writeFileSync(pathA, 'corrupt');
  fs.writeFileSync(pathB + '.tmp', 'partial');
  state.release = makeRelease(1);
  service.allowDownloads(true);
  service.install({ schema: 1, version: 1, images: [a, b] });
  state.corruptImage = Buffer.alloc(a.bytes);
  const paths = [];
  const stopA = service.watch(900001, url => { if (url) paths.push(url); });
  await waitForAvatar(() => !service.busy.size);
  assert.equal(hits().length, 1);
  assert.equal(paths.length, 0);
  assert(!fs.existsSync(pathA) && !fs.existsSync(pathB + '.tmp'));
  state.corruptImage = null;
  state.failRename = a.sha256 + '.png';
  service.retry();
  await waitForAvatar(() => !service.busy.size);
  assert(!fs.existsSync(pathA + '.tmp'));
  assert.equal(paths.length, 0);
  state.failRename = '';
  service.retry();
  await waitForAvatar(() => paths.length === 1);
  service.watch(900002, url => { if (url) paths.push(url); });
  await waitForAvatar(() => !service.busy.size);
  assert(fs.existsSync(pathA) && !fs.existsSync(pathB));
  stopA();
  service.retry();
  await waitForAvatar(() => paths.length === 2);
  assert(!fs.existsSync(pathA) && fs.existsSync(pathB));
  assert.equal((await service.usage()).bytes, b.bytes);
});

test('expired indexes reuse disk only and resume visible downloads on renewal', async t => {
  const { state, cache } = harness(t);
  const hits = imageServer(state, 1, 2);
  state.release = makeRelease(1);
  const service = cache();
  service.allowDownloads(true);
  service.install({ schema: 1, version: 1, images: [avatarSample(1, [900001]), avatarSample(2, [900002])] });
  let url = '';
  const stop = service.watch(900001, value => { url = value; });
  await waitForAvatar(() => url);
  stop();
  service.setExpiry(Date.now() - 1);
  const paths = [];
  service.watch(900001, value => paths.push(value));
  service.watch(900002, value => paths.push(value));
  await waitForAvatar(() => !service.busy.size);
  assert.deepEqual(paths, [url]);
  assert.equal(hits().length, 1);
  service.setExpiry(Date.now() + 60000);
  await waitForAvatar(() => paths.length === 2);
  assert.equal(hits().length, 2);
});

// Exercise the state behind the disclosure buttons without loading ArkUI.
function settingsLogic(file, start, end, globals = {}) {
  const source = fs.readFileSync(path.join(main, 'ets/app/pages/components', file + '.ets'), 'utf8');
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert(from >= 0 && to > from);
  const fields = source.slice(from, to).replace(/@State\s+/g, '');
  const js = ts.transpileModule('class Logic { ' + fields + ' }', {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  return vm.runInNewContext(js + '; new Logic()', globals);
}

test('settings sections start closed, toggle independently and only reset sensitive visibility on collapse', () => {
  const section = () => settingsLogic('SettingsSection', '@State private expanded', '  build()');
  const account = section();
  const other = section();
  let resets = 0;
  account.onCollapse = () => { resets++; };
  assert.equal(account.expanded, false);
  account.toggle();
  other.toggle();
  assert.equal(account.expanded, true);
  assert.equal(resets, 0);
  account.toggle();
  assert.equal(account.expanded, false);
  assert.equal(other.expanded, true);
  assert.equal(resets, 1);
});

test('collapsed reference rows show retry, restart and rollback status alongside their active source', () => {
  const panel = settingsLogic('ReferenceDataPanel', 'private sessionInfo(', '  @Builder',
    { hasBundledAvatars: false, referenceChannel: () => ({ label: 'Beta' }) });
  const quests = { source: '随包', next: '', meta: {} };
  panel.info = { source: 'Beta r1 · 已过期', expiresAt: 1, meta: {}, quests,
    avatars: { source: '舰名', meta: {} } };
  assert.equal(panel.groupSummary('remodel'), 'Beta r1 · 已过期');
  assert.equal(panel.groupSummary('avatars'), '舰名');
  assert.equal(panel.groupSummary('quests'), '随包');
  quests.next = 'Beta r3';
  assert.equal(panel.groupSummary('quests'), '重启生效 · 随包');
  quests.meta.pendingRevision = 4;
  assert.equal(panel.groupSummary('quests'), '待重试 · 随包');
  quests.next = '';
  quests.meta = { skippedRevision: 3, canResume: true };
  assert.equal(panel.groupSummary('quests'), '已跳过 · 随包');
  assert.equal(panel.switchLabel('quests', '任务资料'), '恢复任务资料 r3');
  assert.equal(panel.switchLabel('avatars', '舰娘头像'), '仅显示舰名');
});

function sidebarBadge(watch, policy) {
  const source = fs.readFileSync(path.join(main, 'ets/app/pages/components/sidebar/ShipStatusBadge.ets'), 'utf8');
  const definition = source.slice(source.indexOf('export default struct'), source.indexOf('  @Builder'))
    .replace('export default struct', 'class')
    .replace(/@(Param|Local|Computed)\s+/g, '').replace(/@Monitor\([^)]+\)/g, '') + '}';
  const js = ts.transpileModule(definition, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const Badge = new Function('watchAvatar', 'getShipAvatarPath', 'CanvasRenderingContext2D', 'RenderingContextSettings',
    js + ';return ShipStatusBadge')(watch, policy.getShipAvatarPath, class {}, class {});
  const badge = new Badge();
  badge.drawRing = () => {};
  return badge;
}

test('a sidebar badge subscribes only while visible and recovers from a failed placeholder or stale callback', () => {
  const subscriptions = [];
  const watch = (id, callback) => {
    const sub = { id, callback, stopped: false };
    subscriptions.push(sub);
    return () => { sub.stopped = true; };
  };
  const badge = sidebarBadge(watch, avatarPolicy);
  badge.ship = { masterId: 900001 };
  badge.onShipChanged();
  assert.equal(subscriptions.length, 0);
  badge.onAvatarVisibility(true);
  badge.onShipChanged();
  assert.equal(subscriptions.length, 1);
  const failed = badge.avatarUrl;
  badge.avatarFailed(failed);
  assert.equal(badge.shouldShowAvatarImage, false);
  subscriptions[0].callback('file:///new.png');
  badge.avatarFailed(failed);
  assert.equal(badge.avatarUrl, 'file:///new.png');
  assert.equal(badge.shouldShowAvatarImage, true);
  badge.avatarFailed('file:///new.png');
  assert.equal(badge.avatarUrl, failed);
  badge.ship = { masterId: 2 };
  badge.onShipChanged();
  assert.equal(subscriptions[0].stopped, true);
  subscriptions[0].callback('file:///old.png');
  assert.equal(badge.avatarUrl, avatarPolicy.getShipAvatarPath(2));
  badge.showAvatar = false;
  badge.onAvatarSettingChanged();
  assert.equal(subscriptions[1].stopped, true);
  assert.equal(badge.shouldShowAvatarImage, false);
  badge.showAvatar = true;
  badge.onAvatarSettingChanged();
  assert.equal(subscriptions[2].id, 2);
  badge.aboutToDisappear();
  assert.equal(subscriptions[2].stopped, true);
});

test('lite cold launch without a network or an avatar group renders names without probing removed assets', async t => {
  const { state, policy, ui } = harness(t, false);
  const badge = sidebarBadge(ui.watchAvatar, policy);
  badge.ship = { masterId: 1, name: 'Test' };
  badge.onAvatarVisibility(true);
  await automaticCheck(ui);
  assert.equal(ui.referenceFailed(), true);
  assert.equal(badge.shouldShowAvatarImage, false);
  assert.equal(badge.avatarUrl, '');
  assert.equal((await ui.referenceStatus()).avatars.source, '舰名');
  assert.equal((await ui.loadRemodel()).source, '随包');
  state.release = makeRelease(1);
  await ui.checkReferenceNow();
  assert.equal(ui.referenceFailed(), false);
  assert.equal((await ui.referenceStatus()).avatars.source, '舰名');
  assert.equal(badge.shouldShowAvatarImage, false);
  assert.deepEqual(state.avatarReads, []);
  assert.deepEqual(state.requests, [manifestUrl, manifestUrl, base + 'objects/sha256/' + state.release.hash]);
  badge.aboutToDisappear();
});

test('lite switches from names to downloaded images, recovers corruption and clears only PNGs', async t => {
  const { state, policy, ui, openApp } = harness(t, false);
  const image = avatarSample(1, [1, 254]);
  const hits = imageServer(state, 1);
  state.release = avatarRelease(2, { schema: 1, version: 1, images: [image] });
  const badge = sidebarBadge(ui.watchAvatar, policy);
  badge.ship = { masterId: 1 };
  badge.onAvatarVisibility(true);
  assert.equal(badge.shouldShowAvatarImage, false);
  await ui.checkReferenceNow();
  await waitForAvatar(() => badge.shouldShowAvatarImage);
  const saved = badge.avatarUrl;
  assert.match(saved, /^file:/);
  assert.equal(hits().length, 1);
  await ui.rollbackReference(2, 0, 'avatars');
  assert.equal(badge.shouldShowAvatarImage, false);
  await ui.resumeReference(2, 'avatars');
  await waitForAvatar(() => badge.avatarUrl === saved);
  assert.equal(hits().length, 1);
  badge.aboutToDisappear();
  fs.writeFileSync(require('node:url').fileURLToPath(saved), 'damaged');
  await ui.setReferenceAutoUpdate(false);
  const offline = openApp();
  await automaticCheck(offline);
  const next = sidebarBadge(offline.watchAvatar, policy);
  next.ship = { masterId: 254 };
  next.onAvatarVisibility(true);
  await waitForAvatar(() => !fs.existsSync(require('node:url').fileURLToPath(saved)));
  assert.equal(next.shouldShowAvatarImage, false);
  assert.equal(hits().length, 1);
  await offline.setReferenceAutoUpdate(true);
  await waitForAvatar(() => next.avatarUrl === saved);
  assert.equal(hits().length, 2);
  await offline.clearAvatarCache();
  assert.equal(next.shouldShowAvatarImage, false);
  const status = await offline.referenceStatus();
  assert.equal(status.avatars.revision, 2);
  assert.equal(status.avatarUsage.files, 0);
  assert.equal(status.revision, 2);
  assert.doesNotMatch(offline.referenceFeedback(), /随包头像/);
  assert.deepEqual(state.avatarReads, []);
  next.aboutToDisappear();
});

// Optional local interoperability check, using the exact payload from the sibling publisher.
if (process.env.KH_RESOURCE_REPO) {
  for (const bundled of [true, false]) {
    test((bundled ? 'full' : 'lite') + ' loopback HTTPS loads one visible private image and reuses it offline', async t => {
      await verifyAvatarLoopback(t, bundled);
    });
  }

  async function verifyAvatarLoopback(t, bundled) {
    const root = path.resolve(process.env.KH_RESOURCE_REPO);
    const { loopback } = await import(require('node:url').pathToFileURL(path.join(root, 'scripts/loopback.mjs')).href);
    const { state, ui, openApp } = harness(t, bundled);
    const avatars = JSON.parse(fs.readFileSync(path.join(root, 'data/avatars/index.json')));
    const image = avatars.images[0];
    // The lite build exercises real IDs, even if the full build can reuse their bundled PNG.
    const visible = bundled ? [999998, 999999] : [image.ids[0], image.ids[1] ?? image.ids[0]];
    if (bundled) image.ids.push(...visible);
    const release = avatarRelease(2, avatars);
    const site = fs.mkdtempSync(path.join(os.tmpdir(), 'kh-avatar-https-'));
    t.after(() => fs.rmSync(site, { recursive: true, force: true }));
    const objects = path.join(site, 'objects/sha256');
    fs.mkdirSync(objects, { recursive: true });
    fs.mkdirSync(path.join(site, 'channels/beta/v1'), { recursive: true });
    fs.writeFileSync(path.join(site, 'channels/beta/v1/manifest.json'), release.envelope);
    fs.writeFileSync(path.join(objects, release.hash), release.bytes);
    fs.writeFileSync(path.join(objects, release.avatarHash), release.avatarIndex);
    fs.copyFileSync(path.join(root, 'data/avatars/objects', image.sha256 + '.png'), path.join(objects, image.sha256));
    const local = await loopback(site);
    t.after(() => { if (local.server.listening) local.server.close(); });
    state.loopback = local;
    await ui.checkReferenceNow();
    assert.equal(ui.referenceFailed(), false);
    assert.equal(state.requests.length, 3);
    const shown = [];
    const stops = visible.map(id => ui.watchAvatar(id, url => shown.push(url)));
    await waitForAvatar(() => shown.length === 2);
    assert.equal(shown[0], shown[1]);
    assert.equal(state.requests.length, 4);
    assert.equal(state.requests.at(-1), base + 'objects/sha256/' + image.sha256);
    const bytes = fs.readFileSync(require('node:url').fileURLToPath(shown[0]));
    assert.equal(sha(bytes), image.sha256);
    stops.forEach(stop => stop());
    await new Promise(resolve => local.server.close(resolve));
    state.loopback = null;
    const offline = openApp();
    await automaticCheck(offline);
    offline.watchAvatar(visible[1], url => shown.push(url));
    await waitForAvatar(() => shown.length === 3);
    assert.equal(shown[2], shown[0]);
    assert.equal(state.requests.length, 4);
    if (!bundled) assert.deepEqual(state.avatarReads, []);
  }

  test('private avatar objects verify on the client and the initial ID mapping is intact', async t => {
    const root = path.resolve(process.env.KH_RESOURCE_REPO, 'data/avatars');
    const index = avatarRules.validateAvatarIndex(JSON.parse(fs.readFileSync(path.join(root, 'index.json'))));
    const { state, avatars, manifest } = harness(t);
    state.release = avatarRelease(2, index);
    const store = avatars();
    await store.refresh(true);
    const lookup = avatarRules.avatarsById((await store.snapshot()).data);
    // Fingerprint of the verified v1 ID-to-image map before the application copies were removed.
    if (index.version === 1) {
      const pairs = [...lookup].map(([id, image]) => [id, image.sha256]).sort((a, b) => a[0] - b[0]);
      assert.equal(pairs.length, 865);
      assert.equal(sha(JSON.stringify(pairs)), 'd65e8396f979cab90365762f75d868fc50ecde62e6c19304a90f1f883dbaff79');
    }
    for (const image of index.images) {
      for (const id of image.ids) assert.equal(lookup.get(id).sha256, image.sha256);
      await manifest.verifyAvatarImage(image, fs.readFileSync(path.join(root, 'objects', image.sha256 + '.png')));
    }
    assert.equal(state.requests.length, 2);
  });

  test('the resource project produces a beta payload this client can install', async t => {
    const fromRepo = name => import(require('node:url').pathToFileURL(
      path.resolve(process.env.KH_RESOURCE_REPO, 'scripts', name + '.mjs')).href);
    const { makeGroupPayload } = await fromRepo('manifest');
    const quests = await (await fromRepo('quests')).readQuests();
    const data = await (await fromRepo('remodel')).readRemodel();
    const equipment = await (await fromRepo('equipment')).readEquipment();
    const missions = await (await fromRepo('expeditions')).readExpeditions();
    const routes = await (await fromRepo('routes')).readRoutes();
    const displayData = await (await fromRepo('equipment')).readEquipmentDisplay();
    const aswData = await (await fromRepo('opening-asw')).readOpeningAsw();
    const aaciData = await (await fromRepo('aaci-ships')).readAaciShips();
    const parameterData = await (await fromRepo('aaci-parameters')).readAaciParameters();
    const specialData = await (await fromRepo('special-attacks')).readSpecialAttacks();
    const tpData = await (await fromRepo('transport-points')).readTransportPoints();
    const scenarioData = await (await fromRepo('damage-scenarios')).readDamageScenarios();
    const configData = await (await fromRepo('route-config')).readRouteConfig();
    const losData = await (await fromRepo('los-branches')).readLoSBranches();
    const { objects: [bytes, tables, rules, expeditions, atlas, display, asw, aaci, parameters, eligibility, branches, points, scenarios, config], payload } =
      makeGroupPayload(data, 'beta', 2, Date.now(), { quests, equipment, expeditions: missions, routes,
        equipmentDisplay: displayData, openingAsw: aswData, aaciShips: aaciData, aaciParameters: parameterData,
        specialAttacks: specialData, losBranches: losData, transportPoints: tpData, damageScenarios: scenarioData, routeConfig: configData });
    const { state, ui, openApp } = harness(t);
    state.release = { bytes, hash: sha(bytes), tables, questHash: sha(tables), rules, equipmentHash: sha(rules),
      expeditions, expeditionHash: sha(expeditions),
      atlas, routeHash: sha(atlas),
      display, displayHash: sha(display),
      asw, aswHash: sha(asw),
      aaci, aaciHash: sha(aaci),
      parameters, parameterHash: sha(parameters),
      eligibility, specialHash: sha(eligibility),
      branches, losHash: sha(branches),
      points, tpHash: sha(points),
      scenarios, scenarioHash: sha(scenarios),
      config, configHash: sha(config),
      envelope: Buffer.from(JSON.stringify({
      keyId: 'beta-bd64ce495cc35418', payloadBase64: payload.toString('base64'),
      signatureBase64: crypto.sign('sha256', payload, keys.privateKey).toString('base64'),
    })) };
    await ui.checkReferenceNow();
    assert.equal(ui.referenceFailed(), false);
    assert.equal(state.requests.length, 15);
    const aaciIndex = aaciModule();
    const params = parameterModule();
    const special = specialModule();
    const los = losModule();
    const tp = tpModule();
    const damage = scenarioModule();
    const route = configModule();
    const app = openApp(undefined, aaciIndex, params, special, los, tp, damage, route);
    assert.equal((await app.referenceStatus()).routeConfig.revision, 2);
    assert(await app.loadRouteConfig());
    for (const name of ['landingCraftIds', 'drumIds', 'radarTypes']) {
      assert.deepEqual([...route.routeConfigIndex[name]], configData[name]);
    }
    for (const row of configData.nodeTypes) {
      assert.deepEqual({ ...route.routeConfigIndex.nodeTypes.get(row.type) }, row);
    }
    assert.equal(route.routeConfigIndex.secondStartIcon, configData.secondStartIcon);
    assert.equal((await app.referenceStatus()).damageScenarios.revision, 2);
    assert(await app.loadDamageScenarios());
    for (const [name, values] of Object.entries(scenarioData)) {
      if (name === 'version' || name === 'otherReducedPlanes') continue;
      assert.deepEqual([...damage.scenarioIndex[name]], values);
    }
    assert.deepEqual([...damage.scenarioIndex.reducedNightPlanes],
      [...scenarioData.otherReducedPlanes, ...scenarioData.photoBombers]);
    assert.equal((await app.referenceStatus()).transportPoints.revision, 2);
    assert(await app.loadTransportPoints());
    for (const row of tpData.shipTypes) assert.equal(tp.getShipTypeTP(row.id), row.tp);
    for (const row of tpData.shipBonuses) assert.equal(tp.getSpecialShipTP(row.id), row.tp);
    for (const { kind, tp: value, types, ids } of tpData.equipment) {
      for (const id of ids) assert.deepEqual({ ...tp.transportItem(id) }, { kind, tp: value });
      for (const type of types) assert.deepEqual({ ...tp.transportItem(0, type) }, { kind, tp: value });
    }
    assert.equal((await app.referenceStatus()).losBranches.revision, 2);
    assert(await app.loadLoSBranches());
    for (const row of losData.branches) {
      assert.deepEqual({ ...los.getLoSBranch(row.mapId + '/' + row.node) }, row);
    }
    assert.equal((await app.referenceStatus()).specialAttacks.revision, 2);
    assert(await app.loadSpecialAttacks());
    for (const [type, ids] of Object.entries(specialData.flagships)) {
      assert.deepEqual([...special.SPECIAL_ATTACK_FLAGSHIP_IDS[type]], ids);
      for (const [i, spec] of specialData.partners[type].entries()) {
        const row = special.SPECIAL_ATTACK_PARTNER_SPECS[type][i];
        assert.equal(row.fleetIndex, spec.fleetIndex);
        assert.deepEqual(row.validMasterIds && [...row.validMasterIds],
          spec.validMasterIds === 'flagships' ? ids : spec.validMasterIds);
      }
    }
    assert.equal((await app.referenceStatus()).aaciShips.revision, 2);
    assert.equal((await app.referenceStatus()).aaciParameters.revision, 2);
    assert(await app.loadAaciData());
    for (const row of parameterData.types) {
      const { shipRestriction, ...fields } = params.getAaciInfo(row.id);
      assert.equal(typeof shipRestriction, 'string');
      assert.deepEqual(fields, row);
    }
    for (const [key, ids] of Object.entries(aaciData.groups)) {
      for (const id of ids) assert(aaciIndex.inAaciGroup(key, id));
    }
    assert.equal((await app.referenceStatus()).openingAsw.revision, 2);
    const aswIndex = await app.loadOpeningAsw();
    for (const [key, ids] of Object.entries({ ...aswData.ships, ...aswData.equipment })) {
      assert.deepEqual(Array.from(aswIndex[key]), ids);
    }
    assert.equal((await app.referenceStatus()).equipmentDisplay.revision, 2);
    const groups = await app.loadEquipmentGroups();
    for (const { icon, label } of displayData.groups) assert.equal(groups.label(groups.inventoryKey(icon)), label);
    assert.equal((await app.referenceStatus()).quests.revision, 2);
    assert.equal((await app.referenceStatus()).routes.revision, 2);
    assert.equal(JSON.stringify(await app.loadRoutes()), atlas.toString());
    assert.equal((await app.referenceStatus()).expeditions.revision, 2);
    assert.equal(JSON.stringify(await app.loadExpeditions()), expeditions.toString());
    assert.equal((await app.referenceStatus()).equipment.revision, 2);
    assert.equal((await app.referenceStatus()).equipment.version, String(equipment.version));
    assert.equal(JSON.stringify(await app.loadQuestTables()), tables.toString());
  });
}

test('the device Stable fixture verifies offline with the release pin and all fourteen capabilities', async t => {
  const stable = harness(t, false, false);
  const beta = harness(t, false, true);
  stable.state.realKey = beta.state.realKey = true;
  const envelope = compile('../../ohosTest/ets/test/stableFixture').SIGNED_STABLE_V1;
  const channel = await stable.manifest.readChannel(envelope);
  assert.equal(channel.revision, 1);
  assert.deepEqual(Object.keys(channel.groups).sort(), [...allGroups].sort());
  for (const name of allGroups) {
    const group = stable.manifest.selectGroup(channel, version, name);
    assert.equal(group.digest, channel.digest);
  }
  await assert.rejects(beta.manifest.readChannel(envelope), /signing key/);
  await assert.rejects(stable.manifest.readChannel(envelope.replace('LCJyZXZpc2lvbiI6MSwi', 'LCJyZXZpc2lvbiI6Miwi')), /signature/);
  assert.deepEqual(stable.state.requests, []);
});

test('release trusts only Stable, keeps a separate cache and respects an existing update opt-out', async t => {
  const s = harness(t, false, false);
  const b = harness(t, false);
  s.manifest.initializeReferenceChannel(false);
  assert.throws(() => s.manifest.initializeReferenceChannel(true), /already initialized/);
  const entry = fs.readFileSync(path.join(main, 'ets/ability/Entry.ets'), 'utf8');
  assert.match(entry, /initializeReferenceChannel\(BuildProfile\.DEBUG\);[^}]*checkReferenceData\(\);/);
  assert.equal(s.manifest.referenceChannel().manifestUrl, base + 'channels/stable/v1/manifest.json');
  assert.equal(b.manifest.referenceChannel().manifestUrl, manifestUrl);
  assert.notEqual(s.manifest.referenceChannel().publicKey, b.manifest.referenceChannel().publicKey);
  for (const { manifest } of [s, b]) {
    const key = Buffer.from(manifest.referenceChannel().publicKey, 'base64');
    assert.equal(manifest.referenceChannel().keyId, manifest.referenceChannel().name + '-' + sha(key).slice(0, 16));
    assert.equal(crypto.createPublicKey({ key, format: 'der', type: 'spki' }).asymmetricKeyDetails.namedCurve, 'prime256v1');
  }
  s.state.realKey = true;
  await assert.rejects(s.manifest.readChannel(JSON.stringify(first)), /signing key/);
  await assert.rejects(s.manifest.readChannel(JSON.stringify({ ...first, keyId: s.manifest.referenceChannel().keyId })), /signature/);
  s.state.realKey = false;
  const signed = channel => {
    const release = makeRelease(1, 0, body => { body.channel = channel; });
    release.envelope = Buffer.from(JSON.stringify({ ...JSON.parse(release.envelope), keyId: s.manifest.referenceChannel().keyId }));
    return release;
  };
  await assert.rejects(s.manifest.readChannel(signed('beta').envelope.toString()), /Invalid stable/);
  const stable = signed('stable');
  await assert.rejects(b.manifest.readChannel(stable.envelope.toString()), /signing key/);
  s.preferences.set('referenceData.beta.autoUpdate', false);
  assert.equal((await s.ui.referenceStatus()).automatic, false);
  await automaticCheck(s.ui);
  assert.deepEqual(s.state.requests, []);
  await s.ui.setReferenceAutoUpdate(true);
  assert.equal(s.preferences.get('referenceData.beta.autoUpdate'), false);
  assert.equal(s.preferences.get('referenceData.stable.autoUpdate'), true);
  const beta = path.resolve(s.dir, '../../beta/v1');
  fs.mkdirSync(beta, { recursive: true });
  const previous = JSON.stringify({ envelope: makeRelease(22).envelope.toString(), checkedAt: Date.now() });
  fs.writeFileSync(path.join(beta, 'active.json'), previous);
  s.state.release = stable;
  await s.ui.checkReferenceNow();
  assert.equal((await s.restart().snapshot()).manifest.revision, 1);
  assert.equal((await s.openApp().referenceStatus()).source, 'Stable r1');
  assert.equal(fs.readFileSync(path.join(beta, 'active.json'), 'utf8'), previous);
  assert(!s.state.requests.includes(manifestUrl));
  s.state.release = makeRelease(23);
  await s.ui.checkReferenceNow();
  assert(s.ui.referenceFailed());
  assert.equal((await s.openApp().referenceStatus()).source, 'Stable r1');
});

test('release installs a signed portrait extension without changing v1 table layout', async t => {
  const { state, manifest, ui, avatars } = harness(t, false, false);
  const image = avatarSample(1, [1, 254]);
  const avatarIndex = Buffer.from(JSON.stringify({ schema: 1, version: 1, images: [image] }));
  const avatarHash = sha(avatarIndex);
  const release = makeRelease(2, 0, payload => {
    payload.channel = 'stable';
    payload.avatarIndex = { schema: 1, requires: ['avatars.v1'], minVersionCode: version, sourceVersion: '1',
      objects: { index: { bytes: avatarIndex.length, sha256: avatarHash } } };
  });
  const envelope = JSON.parse(release.envelope);
  envelope.keyId = manifest.referenceChannel().keyId;
  const original = JSON.parse(Buffer.from(envelope.payloadBase64, 'base64'));
  assert.equal(original.groups.avatars, undefined);
  state.release = { ...release, envelope: Buffer.from(JSON.stringify(envelope)), avatarIndex, avatarHash };
  const hits = imageServer(state, 1);
  await automaticCheck(ui);
  assert.equal((await avatars().snapshot()).manifest.revision, 2);
  assert.deepEqual(hits(), []);
  let received = '';
  const stop = ui.watchAvatar(254, url => { received = url; });
  await waitForAvatar(() => received);
  stop();
  assert.equal(hits().length, 1);
  original.avatarIndex.objects.index.sha256 = '0'.repeat(64);
  envelope.payloadBase64 = Buffer.from(JSON.stringify(original)).toString('base64');
  await assert.rejects(manifest.readChannel(JSON.stringify(envelope)), /signature/);
});

async function verifyPublicPortraits(client, network, label) {
  const { state, ui, avatars, openApp, policy } = client;
  const active = (await avatars().snapshot()).data;
  const info = await ui.referenceStatus();
  assert.equal(info.avatars.source, label);
  assert.equal(info.avatars.count, active.images.reduce((n, image) => n + image.ids.length, 0));
  assert.equal(info.avatarUsage.files, 0);
  const image = active.images.find(image => image.ids.length > 1) ?? active.images[0];
  const before = state.requests.length;
  Object.assign(state, network);
  const badge = sidebarBadge(ui.watchAvatar, policy);
  badge.ship = { masterId: image.ids[0] };
  badge.onAvatarVisibility(true);
  let alias = '';
  const stop = ui.watchAvatar(image.ids.at(-1), url => { alias = url; });
  await waitForAvatar(() => badge.shouldShowAvatarImage && alias);
  assert.equal(alias, badge.avatarUrl);
  const bytes = fs.readFileSync(require('node:url').fileURLToPath(alias));
  assert.equal(sha(bytes), image.sha256);
  assert.equal(bytes.length, image.bytes);
  stop();
  badge.aboutToDisappear();
  state.loopback = null;
  state.live = false;
  const offline = openApp();
  await automaticCheck(offline);
  let restored = '';
  const detach = offline.watchAvatar(image.ids[0], url => { restored = url; });
  await waitForAvatar(() => restored);
  assert.equal(restored, alias);
  detach();
  assert.deepEqual(state.requests.slice(before), [base + 'objects/sha256/' + image.sha256]);
  console.log('Verified portraits on ' + label, info.avatars.count, 'IDs,', active.images.length,
    'distinct images, one visible PNG fetched, offline reuse passed');
}

if (process.env.KH_STABLE_SITE || process.env.KH_VERIFY_LIVE_STABLE === '1') {
  test('Stable signed HTTPS installs all 14 datasets, rolls back offline and repairs only damaged routes', async t => {
    const client = harness(t, false, false);
    const { state, ui, openApp, restart, dir, manifest } = client;
    state.realKey = true;
    let network = { live: true };
    if (process.env.KH_STABLE_SITE) {
      const { loopback } = await import(require('node:url').pathToFileURL(
        path.resolve(process.env.KH_RESOURCE_REPO, 'scripts/loopback.mjs')).href);
      const local = await loopback(process.env.KH_STABLE_SITE, 'stable');
      t.after(() => local.server.close());
      network = { loopback: local };
    }
    Object.assign(state, network);
    await ui.checkReferenceNow();
    assert.equal(ui.referenceFailed(), false, ui.referenceFeedback());
    const active = (await restart().snapshot()).manifest;
    const revision = active.revision;
    const label = 'Stable r' + revision;
    const required = [...allGroups, 'avatars'];
    assert.deepEqual(Object.keys(active.groups).sort(), required.sort());
    const objects = required.map(name => Object.values(active.groups[name].objects)[0]);
    const urls = objects.map(o => base + 'objects/sha256/' + o.sha256);
    assert.deepEqual([...state.requests].sort(), [manifest.referenceChannel().manifestUrl, ...urls].sort());
    state.live = false;
    state.loopback = null;
    const cold = openApp();
    await automaticCheck(cold);
    const info = await cold.referenceStatus();
    for (const name of allGroups) {
      const group = name === 'remodel' ? info : info[name];
      assert.equal(group.source, label, name);
      assert(group.count > 0, name);
    }
    assert.equal(info.avatars.source, label);
    await cold.rollbackReference(revision, 0, 'quests');
    const held = openApp();
    const status = await held.referenceStatus();
    assert.equal(status.quests.source, '随包');
    assert.equal(status.routes.source, label);
    await held.resumeReference(revision, 'quests');
    assert.equal((await openApp().referenceStatus()).quests.source, label);
    assert.equal(state.requests.length, required.length + 1);
    const hash = active.groups.routes.objects.atlas.sha256;
    fs.writeFileSync(path.join(dir, 'routes/objects', hash), 'bad');
    const damaged = openApp();
    assert.equal((await damaged.referenceStatus()).routes.source, '随包');
    state.requests.length = 0;
    Object.assign(state, network);
    await damaged.checkReferenceNow();
    assert.deepEqual(state.requests, [manifest.referenceChannel().manifestUrl, base + 'objects/sha256/' + hash]);
    assert.equal((await openApp().referenceStatus()).routes.source, label);
    await verifyPublicPortraits(client, network, label);
    console.log('Verified ' + label, objects.length, 'groups,', objects.reduce((n, o) => n + o.bytes, 0), 'bytes');
  });
}

if (process.env.KH_VERIFY_LIVE_BETA === '1') {
  test('live Pages manifest and all reference groups activate on a fresh lite install', async t => {
    const client = harness(t, false);
    const { state, ui, restart, openApp } = client;
    state.realKey = state.live = true;
    await ui.checkReferenceNow();
    state.live = false;
    assert.equal(ui.referenceFailed(), false);
    const { manifest: active } = await restart().snapshot();
    assert(active.revision >= 6);
    const required = [...allGroups, 'avatars'];
    assert.deepEqual(Object.keys(active.groups).sort(), required.sort());
    const objects = required.map(name => Object.values(active.groups[name].objects)[0]);
    const urls = objects.map(object => base + 'objects/sha256/' + object.sha256);
    assert.deepEqual([...state.requests].sort(), [manifestUrl, ...urls].sort());

    const cold = openApp();
    await automaticCheck(cold);
    const info = await cold.referenceStatus();
    for (const name of allGroups) {
      const group = name === 'remodel' ? info : info[name];
      assert.equal(group.revision, active.revision, name);
      assert.equal(group.source, 'Beta r' + active.revision, name);
      assert(group.count > 0, name);
    }
    assert.equal(info.avatars.source, 'Beta r' + active.revision);
    assert.equal(state.requests.length, required.length + 1);
    await verifyPublicPortraits(client, { live: true }, 'Beta r' + active.revision);
    console.log('Verified beta r' + active.revision, objects.length, 'groups,',
      objects.reduce((total, object) => total + object.bytes, 0), 'bytes');
  });
}
