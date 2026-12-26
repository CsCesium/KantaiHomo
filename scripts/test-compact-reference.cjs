const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { compactJson, files, releaseHashes, stageReferenceData } = require('../entry/compact-reference.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kh-json-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'src/main/resources/rawfile/data');
  const output = path.join(root, 'build/default/intermediates/res/default/resources/rawfile/data');
  fs.mkdirSync(output, { recursive: true });
  fs.cpSync(path.resolve(__dirname, '../entry/src/main/resources/rawfile/data'), source, { recursive: true });
  const names = fs.readdirSync(source);
  // A hard-linked intermediate still must not change the developer's data.
  for (const name of names) fs.linkSync(path.join(source, name), path.join(output, name));
  return { root, source, output, names };
}

test('JSON compaction preserves whitespace in strings, escapes and exact number tokens', () => {
  const raw = '{\r\n  "name": "舰 娘 \\"quoted\\"  \\\\ \\n\\t\\u0020",\t"n": [9007199254740993, -0, 1.5e+2] }';
  const next = compactJson(Buffer.from(raw));
  assert.equal(next.toString(), '{"name":"舰 娘 \\"quoted\\"  \\\\ \\n\\t\\u0020","n":[9007199254740993,-0,1.5e+2]}');
  assert.deepEqual(compactJson(next), next);
  for (const bad of ['{invalid}', '1 2', '{"x": 4,}', '["a\nb"]']) {
    assert.throws(() => compactJson(Buffer.from(bad)));
  }
  assert.throws(() => compactJson(Buffer.from([34, 255, 34])));
});

test('Release forms 16 compact files, leaves source and other files intact and switches back to Debug', t => {
  const { root, source, output, names } = fixture(t);
  const originals = new Map(names.map(name => [name, fs.readFileSync(path.join(source, name))]));
  assert.equal(new Set(files).size, 16);
  assert(!files.includes('servers.json'));
  const expected = releaseHashes(source);
  const saved = stageReferenceData(root, true);
  assert(saved > 0);
  assert.equal(stageReferenceData(root, true), saved);
  let total = 0;
  for (const [name, raw] of originals) {
    const bytes = fs.readFileSync(path.join(output, name));
    assert.deepEqual(fs.readFileSync(path.join(source, name)), raw);
    if (files.includes(name)) {
      assert.deepEqual(JSON.parse(bytes), JSON.parse(raw));
      assert.equal(expected['data/' + name], createHash('sha256').update(bytes).digest('hex').toUpperCase());
      total += raw.length - bytes.length;
    } else {
      assert.deepEqual(bytes, raw);
    }
  }
  assert.equal(total, saved);
  assert.equal(stageReferenceData(root, false), 0);
  for (const [name, raw] of originals) assert.deepEqual(fs.readFileSync(path.join(output, name)), raw);
  assert.equal(stageReferenceData(root, true), saved);
});

test('missing or stale generated data fails packaging instead of being silently replaced', t => {
  const { root, output } = fixture(t);
  const file = path.join(output, files[0]);
  fs.unlinkSync(file);
  assert.throws(() => stageReferenceData(root, true), { code: 'ENOENT' });
  fs.writeFileSync(file, '{"unexpected": true}');
  for (const release of [true, false]) {
    assert.throws(() => stageReferenceData(root, release), /Unexpected generated resource/);
  }
  assert.equal(fs.readFileSync(file, 'utf8'), '{"unexpected": true}');
});
