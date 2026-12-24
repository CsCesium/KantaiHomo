// Inventory for a human rights review. Local Git history identifies the import, not the original author.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const app = resolve(import.meta.dirname, '../..');
const repo = resolve(process.argv[2] ?? join(app, '../KantaiHomo-Resources'));
const root = join(repo, 'data/avatars');
const git = (cwd, ...args) => execFileSync('git', args, {
  cwd, windowsHide: true, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
}).trim();
const bytesHash = data => createHash('sha256').update(data).digest('hex');
const index = JSON.parse(await readFile(join(root, 'index.json'), 'utf8'));
const history = git(app, 'log', '--reverse', '--format=COMMIT %H %as', '--no-renames',
  '--raw', '--no-abbrev', '--', 'entry/src/main/resources/rawfile/ship');
const objects = new Map();
let current;
for (const line of history.split(/\r?\n/)) {
  if (line.startsWith('COMMIT ')) {
    const [, commit, date] = line.split(' ');
    current = { commit, date };
  } else if (line.startsWith(':') && current) {
    const blob = line.split(' ')[3];
    if (!objects.has(blob)) objects.set(blob, current);
  }
}
const format = git(app, 'rev-parse', '--show-object-format');
const rows = [['PNG SHA-256', '舰娘 ID', '边长', '字节数', '应用仓库首次引入日期', '引入提交',
  '原作者或来源', '许可证明', '可公开分发', '当前范围']];
const counts = {};
const hashes = new Set();
const ids = new Set();
for (const image of index.images) {
  const hash = image.sha256;
  assert(/^[a-f0-9]{64}$/.test(hash) && !hashes.has(hash), 'Invalid or repeated image');
  hashes.add(hash);
  const data = await readFile(join(root, 'objects', hash + '.png'));
  assert.equal(data.length, image.bytes);
  assert.equal(bytesHash(data), hash);
  assert.equal(data.readUInt32BE(16), image.size);
  assert.equal(data.readUInt32BE(20), image.size);
  for (const id of image.ids) {
    assert(Number.isSafeInteger(id) && id > 0 && !ids.has(id), 'Invalid or repeated ship ID');
    ids.add(id);
  }
  const blob = createHash(format).update('blob ' + data.length + '\0').update(data).digest('hex');
  const source = objects.get(blob);
  const key = source?.commit ?? 'unmatched';
  counts[key] = (counts[key] ?? 0) + 1;
  rows.push([hash, image.ids.join(' / '), image.size, data.length, source?.date ?? '', source?.commit ?? '',
    '', '', '未确认', '仅私有预演']);
}
const info = {
  appCommit: git(app, 'rev-parse', 'HEAD'), resourceCommit: git(repo, 'rev-parse', 'HEAD'),
  indexVersion: index.version, indexSha256: bytesHash(JSON.stringify(index)), images: hashes.size,
  ids: ids.size, imagesByFirstImport: counts,
};
const dir = join(app, '.ci/artifacts');
await mkdir(dir, { recursive: true });
const folder = await mkdtemp(join(dir, 'avatar-review-'));
const csv = rows.map(row => row.map(field => '"' + String(field).replaceAll('"', '""') + '"').join(',')).join('\r\n');
await writeFile(join(folder, 'avatar-sources.csv'), '\ufeff' + csv + '\r\n');
await writeFile(join(folder, 'summary.json'), JSON.stringify(info, null, 2) + '\n');
console.log({ folder, ...info });
