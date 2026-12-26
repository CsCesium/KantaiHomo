// Local cross-repository check. Pass only a trusted source checkout, never a downloaded script directory.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const app = resolve(import.meta.dirname, '../..');
const repo = resolve(process.argv[2] || process.env.KH_RESOURCE_REPO || join(app, '../KantaiHomo-Resources'));
const raw = join(app, 'entry/src/main/resources/rawfile/data');
const text = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const data = name => JSON.parse(text(join(raw, name + '.json')));
const fromRepo = name => import(pathToFileURL(join(repo, 'scripts', name + '.mjs')).href);
const manifest = text(join(app, 'entry/src/main/ets/features/referenceData/manifest.ts'));
const publicKey = text(join(repo, 'keys/beta.spki.base64')).trim();
assert(publicKey && manifest.includes("const PUBLIC_KEY = '" + publicKey + "';"), 'Beta key mismatch');

// Keep the client and publisher on the same validators, including private avatar previews.
const validators = {
  quest: '', equipment: 'equipment', 'equipment-display': 'equipment-display', 'opening-asw': 'opening-asw',
  'aaci-ship': 'aaci-ships', 'aaci-parameter': 'aaci-parameters', 'special-attack': 'special-attacks',
  'los-branch': 'los-branches', transport: 'transport-points', 'damage-scenario': 'damage-scenarios',
  'route-config': 'route-config', expedition: 'expeditions', route: 'routes', avatar: 'avatars',
};
for (const [name, flag] of Object.entries(validators)) {
  const args = flag ? ['--' + flag] : [];
  const generated = execFileSync(process.execPath, ['scripts/export-quest-rules.cjs', ...args],
    { cwd: app, encoding: 'utf8', windowsHide: true });
  assert.equal(generated, text(join(repo, 'scripts', name + '-rules.mjs')), name + ' validator mismatch');
}

const { buildPreview, verifyBundle } = await fromRepo('preview');
const { readManifest, sha256 } = await fromRepo('manifest');
const { bundledEquipmentRules } = await fromRepo('equipment-rules');
const { site } = await buildPreview(join(repo, 'out'));
console.log('Private preview:', dirname(site));
await verifyBundle(dirname(site));
const signed = readFileSync(join(site, 'channels/preview/v1/manifest.json'));
const previewKey = readFileSync(join(dirname(site), 'preview-public.spki'));
const record = readManifest(signed, previewKey, 'preview');
const channel = JSON.parse(Buffer.from(JSON.parse(signed).payloadBase64, 'base64'));
const { versionCode } = JSON.parse(text(join(app, 'AppScope/app.json5'))).app;

const bundled = {
  remodel: data('improvement'),
  quests: {
    goals: data('quest_goals'), formations: data('quest_req'), nations: data('quest_nations'),
    license: text(join(raw, 'quest_goals.LICENSE.txt')),
  },
  equipment: bundledEquipmentRules(data('equipment_classification')),
  equipmentDisplay: data('equipment_groups'), expeditions: data('expedition_req'), routes: data('routes'),
  openingAsw: data('opening_asw'), aaciShips: data('aaci_ships'), aaciParameters: data('aaci_parameters'),
  specialAttacks: data('special_attacks'), losBranches: data('los_branches'), transportPoints: data('transport_points'),
  damageScenarios: data('damage_scenarios'), routeConfig: data('route_config'),
};
assert.deepEqual(record.entries.map(entry => entry.name).sort(), [...Object.keys(bundled), 'avatars'].sort());
const different = [];
let total = 0;
for (const { name, info } of record.entries) {
  if (name === 'avatars') continue;
  assert(channel.groups[name].minVersionCode <= versionCode, name + ' requires a newer client');
  const bytes = readFileSync(join(site, 'objects/sha256', info.sha256));
  assert.equal(sha256(bytes), info.sha256);
  if (!isDeepStrictEqual(bundled[name], JSON.parse(bytes))) different.push(name);
  total += bytes.length;
}
console.log('Shared validators:', Object.keys(validators).length, 'Data groups:', Object.keys(bundled).length,
  'Preview bytes:', total, 'Different from bundled:', different.join(', ') || 'none');
if (process.argv.includes('--require-parity')) assert.deepEqual(different, [], 'Bundled and preview content differ');
