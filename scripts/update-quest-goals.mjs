// Convert poi's versioned quest target data to the app's offline rule format.
// Usage: node scripts/update-quest-goals.mjs [local questgoal.json] [output directory]
import fs from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import rules from './export-quest-rules.cjs';
// Transpile the local TS validator only. Downloaded content is always parsed as JSON.
const validator = rules + '\n//# sourceURL=features/quests/tables.ts';
const { validateQuestTables } = await import('data:text/javascript;base64,' + Buffer.from(validator).toString('base64'));
const fallback = fileURLToPath(new URL('../entry/src/main/resources/rawfile/data/', import.meta.url));
const destination = process.argv[3] ? resolve(process.argv[3]) : fallback;
const source = 'https://raw.githubusercontent.com/poooi/poi/master/assets/data/fcd/questgoal.json';
async function fetchGoals() {
  const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('poi HTTP ' + response.status);
  return response.json();
}
const payload = process.argv[2] ? JSON.parse(await fs.readFile(process.argv[2], 'utf8')) : await fetchGoals();
if (!payload.meta?.version || !payload.data) throw new Error('Invalid poi quest payload');
const quests = Object.entries(payload.data).map(([id, definition]) => {
  const { type = 0, resetInterval = 0, ...targets } = definition;
  const goals = Object.entries(targets).map(([key, value]) => {
    if (!value || typeof value !== 'object' || Array.isArray(value) || 'key' in value || 'event' in value) {
      throw new Error('Unexpected goal field in quest ' + id + ': ' + key);
    }
    return { key, event: key.split('@')[0], ...value };
  });
  return { id: Number(id), type, resetInterval, goals };
});
const goals = { source, version: payload.meta.version, quests };
const read = name => fs.readFile(join(fallback, name), 'utf8');
const license = (await read('quest_goals.LICENSE.txt')).replace(
  /version \d{4}\/\d{2}\/\d{2}\/\d{2}/, 'version ' + goals.version);
validateQuestTables({ goals, formations: JSON.parse(await read('quest_req.json')),
  nations: JSON.parse(await read('quest_nations.json')), license });
await fs.mkdir(destination, { recursive: true });
await fs.writeFile(join(destination, 'quest_goals.json'), JSON.stringify(goals) + '\n');
await fs.writeFile(join(destination, 'quest_goals.LICENSE.txt'), license);
console.log(`Imported ${quests.length} quest definitions (${payload.meta.version})`);
