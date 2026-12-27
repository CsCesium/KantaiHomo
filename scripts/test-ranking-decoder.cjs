// node scripts/test-ranking-decoder.cjs [path/to/typescript]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require(process.argv[2] || 'typescript');
const root = path.resolve(__dirname, '../entry/src/main/ets');

function moduleLoader(memberId, adapters = {}) {
  const cache = new Map();
  function load(relative) {
    const file = path.resolve(root, relative + '.ts');
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    vm.runInNewContext(code, { exports, require(spec) {
      if (Object.hasOwn(adapters, spec)) return adapters[spec];
      if (spec === '../../state') return { getAdmiral: () => memberId ? { memberId } : null };
      if (spec === '../../utils/common') return {
        parseSvdata: raw => { try { return JSON.parse(raw.replace(/^svdata=/, '')); } catch (_) { return null; } },
        makeEventId: parts => parts.join(':'),
      };
      return load(path.relative(root, path.resolve(path.dirname(file), spec)));
    } }, { filename: file });
    return exports;
  }
  return load;
}

function harness(memberId) {
  return moduleLoader(memberId)('features/parsers/module/ranking').parseRanking;
}

function dump(entries, endpoint = 'obfuscated') {
  return { type: 'API_DUMP', url: `https://game.example/kcsapi/api_req_ranking/${endpoint}`,
    requestBody: '', responseText: 'svdata=' + JSON.stringify({ api_result: 1, api_data: { api_list: entries } }) };
}
function row(rank, score, nickname = 'テスト提督') {
  return { api_mxltvkpyuklh: rank, api_mtjmdcwtvhdr: nickname, api_wuhnhojjxmke: score,
    api_pcumlrymlujh: 1, api_itslcqtmrxtf: 0 };
}

// Fixed vectors for the official main.js last modified 2026-12-27T15:28:43Z.
const VIEWER_SCORES = [642232348, 1254593424, 403262172, 940945068, 1135108336,
  507811624, 1015623248, 687039256, 836395616, 373390900];

test('current encrypted ranking scores decode for all ten viewer account suffixes', () => {
  for (let suffix = 0; suffix < 10; suffix++) {
    const parse = harness(1000000 + suffix);
    const entry = { ...row(1, VIEWER_SCORES[suffix]), api_member_id: 9999999 };
    const events = parse(dump([entry]));
    assert.equal(events.length, 1);
    assert.equal(events[0].type, 'RANKING_SNAPSHOT');
    assert.equal(events[0].payload.entries[0].senka, 12345, `viewer suffix ${suffix}`);
    assert.equal(events[0].payload.entries[0].rank, 1);
    assert.equal(events[0].payload.entries[0].nickname, entry.api_mtjmdcwtvhdr);
  }
});

test('all thirteen ranking seed positions preserve low and zero scores', () => {
  const parse = harness(1000007);
  const scores = [5082632, 4945368, 21883764, 19966530, 20896512, 16861898,
    20592544, 25935030, 21247400, 22821152, 26598948, 31204468, 42725904];
  const events = parse(dump(scores.map((score, index) => row(index + 1, score))));
  assert.equal(events[0].payload.entries.length, 13);
  events[0].payload.entries.forEach((entry, index) => {
    assert.equal(entry.senka, index + 1, `rank ${index + 1}`);
  });
  // The official encoder's rank-1, viewer-suffix-7 representation of zero.
  assert.equal(parse(dump([row(1, 5027386)]))[0].payload.entries[0].senka, 0);
});

test('field-name fallback uses the updated viewer seed when a ranking endpoint changes', () => {
  const parse = harness(1000007);
  const events = parse(dump([{ api_new_rank: 500, api_new_name: '提督', api_new_comment: 'ランキングのコメント',
    api_new_class: 1, api_new_flag: 0, api_new_score: 2161799624 }], 'new_client_endpoint'));
  assert.equal(events[0].payload.entries[0].rank, 500);
  assert.equal(events[0].payload.entries[0].nickname, '提督');
  assert.equal(events[0].payload.entries[0].senka, 12345);
});

test('legacy unencrypted ranking responses keep their member id and score', () => {
  const events = harness(1000007)(dump([{ api_no: 500, api_nickname: '提督', api_rate: 5432,
    api_member_id: '1234567' }]));
  assert.equal(events[0].payload.entries[0].memberId, '1234567');
  assert.equal(events[0].payload.entries[0].senka, 5432);
});

test('unrelated endpoints and invalid responses do not emit ranking snapshots', () => {
  const parse = harness(1000007);
  assert.equal(parse({ ...dump([row(1, VIEWER_SCORES[7])]), url: '/api_port/port' }).length, 0);
  for (const responseText of ['', 'offline', '{}', '{"api_data":{"api_list":[]}}']) {
    assert.equal(parse({ ...dump([]), responseText }).length, 0);
  }
});

test('an absent viewer, missing score or incompatible score cannot become a valid zero or rounded score', () => {
  assert.equal(harness(null)(dump([row(1, VIEWER_SCORES[7])])).length, 0);
  const parse = harness(1000007);
  for (const value of [undefined, 0, 1201 * 46, VIEWER_SCORES[7] + 1]) {
    assert.equal(parse(dump([row(1, value)])).length, 0);
  }
});

function rankingSession(storage, memberId = 1000001) {
  const handlers = {};
  const kv = {
    kvGetString: async key => storage.get(key) ?? '',
    kvSet: async (key, value) => { storage.set(key, value); },
  };
  const adapters = {
    '../../domain/models': {}, '../../domain/service/sortie': {},
    '../../infra/storage/kv': kv, '../../../infra/storage/kv': kv,
    '../persist/registry': { registerHandler: (type, handler) => { handlers[type] = handler; } },
  };
  const load = moduleLoader(memberId, adapters);
  const state = load('features/state/game_state');
  adapters['../../state'] = state;
  const { loadSenkaFromKV } = load('features/state/senkaInit');
  const parse = load('features/parsers/module/ranking').parseRanking;
  load('features/router/handlers/ranking');
  const login = experience => state.updateAdmiral({memberId, nickname:'テスト提督', experience});
  const receive = async entries => {
    for (const event of parse(dump(entries))) await handlers[event.type].handle(event, {});
  };
  return { state, loadSenkaFromKV, login, receive };
}

test('a stale inflated snapshot cannot override the new ranking, including after restart', async () => {
  const storage = new Map([['senka.ranking.v1', JSON.stringify({
    memberId:'1000001', rank:1, senka:37217, exp:10000, capturedAt:Date.now(),
  })]]);
  const first = rankingSession(storage);
  await first.loadSenkaFromKV();
  first.login(10000);
  assert.equal(first.state.getSenkaInfo().estimatedMonthlySenka, null);
  await first.receive([row(1, VIEWER_SCORES[1])]);
  assert.equal(first.state.getSenkaInfo().estimatedMonthlySenka, 12345);
  const restarted = rankingSession(storage);
  await restarted.loadSenkaFromKV();
  restarted.login(11428);
  assert.equal(restarted.state.getSenkaInfo().estimatedMonthlySenka, 12346);
  assert.equal(restarted.state.getSenkaInfo().estimatedTodaySenka, 1);
  await restarted.receive([row(1, VIEWER_SCORES[1])]);
  assert.equal(restarted.state.getSenkaInfo().estimatedMonthlySenka, 12346);
});

test('monthly estimates only apply to the active account and current month', async () => {
  const storage = new Map();
  const first = rankingSession(storage);
  first.login(10000);
  await first.receive([row(1, VIEWER_SCORES[1])]);
  const second = rankingSession(storage, 1000002);
  await second.loadSenkaFromKV();
  second.login(50000);
  assert.equal(second.state.getSenkaInfo().estimatedMonthlySenka, null);
  second.state.initRanking({memberId:'1000002', rank:2, senka:99, exp:50000, capturedAt:Date.UTC(2020,0,1)});
  assert.equal(second.state.getSenkaInfo().estimatedMonthlySenka, null);
});

test('same-name entries never override an explicit viewer ID or an unambiguous prior reading', async () => {
  const session = rankingSession(new Map());
  session.login(10000);
  const other = { ...row(1, VIEWER_SCORES[1]), api_member_id: 1000002 };
  await session.receive([other]);
  assert.equal(session.state.getRankingSnapshot(), null);
  const mine = {api_no:20, api_nickname:'テスト提督', api_rate:4100, api_member_id:'1000001'};
  await session.receive([other, mine]);
  assert.equal(session.state.getRankingSnapshot().senka, 4100);
  await session.receive([row(1, VIEWER_SCORES[1]), {...mine, api_member_id:undefined}]);
  assert.equal(session.state.getRankingSnapshot().senka, 4100);
});
