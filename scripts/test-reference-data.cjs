// Runs the app's TypeScript against real signatures with HarmonyOS API shims.
// Set KH_VERIFY_LIVE_BETA=1 for the optional anonymous Pages integration test.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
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
const expeditionRules = compile('features/expedition/expeditionRules');
const routeRules = compile('features/routePrediction/atlasRules');
const avatarRules = compile('features/game/avatarIndex');
const avatarPolicy = compile('features/game/shipAvatar', { './avatarIndex': avatarRules });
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

function harness(t, bundledAvatars = true) {
  const policy = compile('features/game/shipAvatar', { './avatarIndex': avatarRules });
  policy.initializeAvatarResources(bundledAvatars);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kh-client-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'reference-data/beta/v1');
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
        if (state.wait) await state.wait;
        if (!state.release) throw new Error('offline');
        const { bytes, hash, envelope } = state.release;
        const manifest = url === manifestUrl;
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
        if (state.release.routeHash && url === base + 'objects/sha256/' + state.release.routeHash) {
          assert.equal(options.maxLimit, state.release.atlas.length);
          return { responseCode: 200, result: Uint8Array.from(state.badAtlas || state.release.atlas).buffer };
        }
        if (state.release.expeditionHash && url === base + 'objects/sha256/' + state.release.expeditionHash) {
          assert.equal(options.maxLimit, state.release.expeditions.length);
          const data = state.badExpedition || state.release.expeditions;
          return { responseCode: 200, result: Uint8Array.from(data).buffer };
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
    '../routePrediction/atlasRules': routeRules,
    '../game/avatarIndex': avatarRules,
    '../quests/tables': compile('features/quests/tables'), '../panel/equipmentRules': equipmentRules };
  const manifest = compile('features/referenceData/manifest', deps);
  const store = compile('features/referenceData/store', { ...deps, './manifest': manifest });
  const files = compile('infra/avatarFiles', {
    '@ohos.file.fs': { default: io },
    '@ohos.file.fileuri': { default: { getUriFromPath: p => require('node:url').pathToFileURL(p).href } },
  });
  const avatarCache = compile('features/referenceData/avatarCache', { ...deps, './manifest': manifest,
    '../../infra/avatarFiles': files, '../game/shipAvatar': policy });
  const preferences = new Map();
  const openApp = (panel = panelModule()) => compile('features/referenceData/index', {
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
        if (name.startsWith('ship/avatar/')) {
          state.avatarReads.push(name);
          if (!bundledAvatars) throw new Error('No packaged avatars');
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
  const cache = budget => new avatarCache.AvatarCache(root, async id => packagedAvatar(id), budget);
  return { state, dir, ui: openApp(), openApp, restart, due, manifest, avatars, cache, policy };
}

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

function equipmentRelease(revision, edit = () => {}, editGroup = () => {}) {
  const data = structuredClone(equipmentRules.bundledEquipmentRules(originalEquipment));
  edit(data);
  const rules = Buffer.from(JSON.stringify(data));
  const equipmentHash = sha(rules);
  const release = makeRelease(revision, 0, payload => {
    const group = { schema: 1, requires: ['equipment.v1'], minVersionCode: version,
      sourceVersion: String(data.version), objects: { classification: { bytes: rules.length, sha256: equipmentHash } } };
    editGroup(group);
    payload.groups.equipment = group;
  });
  return { ...release, rules, equipmentHash };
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
  const battle = compile('features/calc/damage/scenario_builder', {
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

function expeditionRelease(revision, edit = () => {}, editGroup = () => {}) {
  const data = structuredClone(expeditionTable);
  edit(data);
  const expeditions = Buffer.from(JSON.stringify(data));
  const expeditionHash = sha(expeditions);
  const release = makeRelease(revision, 0, payload => {
    const group = { schema: 1, requires: ['expeditions.v1'], minVersionCode: version,
      sourceVersion: String(data.version), objects: { requirements: { bytes: expeditions.length, sha256: expeditionHash } } };
    editGroup(group);
    payload.groups.expeditions = group;
  });
  return { ...release, expeditions, expeditionHash };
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

const packagedAvatar = id => fs.readFileSync(path.join(main, 'resources/rawfile/ship/avatar', id + '.png'));
function avatarSample(id, ids = [id]) {
  const bytes = packagedAvatar(id);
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
  const bytes = packagedAvatar(1);
  const image = first.images[0];
  await manifest.verifyAvatarImage(image, bytes);
  await assert.rejects(manifest.verifyAvatarImage({ ...image, size: image.size - 1 }, bytes));
  const changed = Buffer.from(bytes);
  changed[50] ^= 1;
  await assert.rejects(manifest.verifyAvatarImage(image, changed), /avatar content/);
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
    const bytes = packagedAvatar(id);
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
  assert.deepEqual(structuredClone((await ui.referenceStatus()).avatarUsage), { files: 1, bytes: packagedAvatar(2).length });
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

  test('private avatar objects verify on the client and the initial index matches every bundled ID', async t => {
    const root = path.resolve(process.env.KH_RESOURCE_REPO, 'data/avatars');
    const index = avatarRules.validateAvatarIndex(JSON.parse(fs.readFileSync(path.join(root, 'index.json'))));
    const { state, avatars, manifest } = harness(t);
    state.release = avatarRelease(2, index);
    const store = avatars();
    await store.refresh(true);
    const lookup = avatarRules.avatarsById((await store.snapshot()).data);
    // Later private updates intentionally diverge from the offline seed.
    if (index.version === 1) {
      const files = fs.readdirSync(path.join(main, 'resources/rawfile/ship/avatar')).filter(n => /^\d+\.png$/.test(n));
      assert.equal(lookup.size, files.length);
      for (const file of files) {
        const id = parseInt(file, 10);
        const image = lookup.get(id);
        assert.ok(image, file);
        await manifest.verifyAvatarImage(image, packagedAvatar(id));
      }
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
    const { makePayload } = await fromRepo('manifest');
    const quests = await (await fromRepo('quests')).readQuests();
    const data = await (await fromRepo('remodel')).readRemodel();
    const equipment = await (await fromRepo('equipment')).readEquipment();
    const missions = await (await fromRepo('expeditions')).readExpeditions();
    const routes = await (await fromRepo('routes')).readRoutes();
    const { objects: [bytes, tables, rules, expeditions, atlas], payload } =
      makePayload(data, 'beta', 2, Date.now(), quests, equipment, missions, routes);
    const { state, ui, openApp } = harness(t);
    state.release = { bytes, hash: sha(bytes), tables, questHash: sha(tables), rules, equipmentHash: sha(rules),
      expeditions, expeditionHash: sha(expeditions),
      atlas, routeHash: sha(atlas),
      envelope: Buffer.from(JSON.stringify({
      keyId: 'beta-bd64ce495cc35418', payloadBase64: payload.toString('base64'),
      signatureBase64: crypto.sign('sha256', payload, keys.privateKey).toString('base64'),
    })) };
    await ui.checkReferenceNow();
    assert.equal(ui.referenceFailed(), false);
    assert.equal(state.requests.length, 6);
    const app = openApp();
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

if (process.env.KH_VERIFY_LIVE_BETA === '1') {
  test('live Pages manifest and its object activate with the app public key', async t => {
    const { restart, state } = harness(t);
    state.realKey = state.live = true;
    await restart().refresh();
    const activated = await restart().snapshot();
    assert(activated && activated.manifest.revision >= 1 && activated.data.count > 0);
    console.log('Verified beta r' + activated.manifest.revision, activated.data.count, activated.manifest.object.sha256);
  });
}
