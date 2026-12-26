'use strict';

// This is the entire Release allowlist. Server configuration, licenses and all
// other raw files stay byte-identical to the source tree.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { TextDecoder } = require('node:util');

const files = Object.freeze([
  'improvement.json', 'quest_goals.json', 'quest_req.json', 'quest_nations.json',
  'equipment_classification.json', 'equipment_groups.json', 'opening_asw.json',
  'aaci_ships.json', 'aaci_parameters.json', 'special_attacks.json', 'los_branches.json',
  'transport_points.json', 'damage_scenarios.json', 'route_config.json',
  'expedition_req.json', 'routes.json',
]);

function compactJson(bytes) {
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  const data = JSON.parse(text);
  // Preserve string escapes, number tokens and key order, even for large IDs.
  const compact = text.replace(/"(?:\\.|[^"\\])*"|[ \r\n\t]+/gu, token => token[0] === '"' ? token : '');
  assert.deepEqual(JSON.parse(compact), data, 'JSON content changed during compaction');
  return Buffer.from(compact);
}

function stageReferenceData(moduleDir, release) {
  const productDir = path.join(moduleDir, 'build/default');
  const source = path.join(moduleDir, 'src/main/resources/rawfile/data');
  const dest = path.join(productDir, 'intermediates/res/default/resources/rawfile/data');
  const parent = fs.realpathSync(productDir);
  const relative = path.relative(parent, fs.realpathSync(dest));
  assert(!path.isAbsolute(relative) && !relative.startsWith('..') &&
    fs.realpathSync(dest) !== fs.realpathSync(source), 'Expected a generated resource directory');
  let saved = 0;
  for (const name of files) {
    const raw = fs.readFileSync(path.join(source, name));
    const file = path.join(dest, name);
    const staged = fs.readFileSync(file);
    // A Debug build can reuse Release intermediates, or vice versa.
    if (!release && staged.equals(raw)) continue;
    const compact = compactJson(raw);
    assert(staged.equals(raw) || staged.equals(compact), 'Unexpected generated resource: ' + name);
    const expected = release ? compact : raw;
    if (!staged.equals(expected)) {
      // Replace the generated file only. Never write through a hard link to source.
      const tmp = file + '.compact-' + process.pid;
      fs.writeFileSync(tmp, expected, { flag: 'wx' });
      try { fs.renameSync(tmp, file); } finally { fs.rmSync(tmp, { force: true }); }
    }
    saved += raw.length - expected.length;
  }
  return saved;
}

function releaseHashes(dir) {
  const hashes = {};
  for (const name of files) {
    const bytes = compactJson(fs.readFileSync(path.join(dir, name)));
    hashes['data/' + name] = createHash('sha256').update(bytes).digest('hex').toUpperCase();
  }
  return hashes;
}

module.exports = { compactJson, files, releaseHashes, stageReferenceData };

if (require.main === module) {
  assert(process.argv.length === 3, 'Expected the source data directory');
  console.log(JSON.stringify(releaseHashes(process.argv[2])));
}
