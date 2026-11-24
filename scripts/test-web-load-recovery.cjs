// node scripts/test-web-load-recovery.cjs [path/to/typescript]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require(process.argv[2] || 'typescript');
const root = path.resolve(__dirname, '../entry/src/main/ets/infra/web');
const exportsObj = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root, 'loadRecovery.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText, { exports: exportsObj });
const { WebLoadRecovery } = exportsObj;
const home = 'https://play.games.dmm.com/game/kancolle';
const gadget = 'https://osapi.dmm.com/gadgets/ifr?st=SECRET#rpctoken=SECRET';
const game = 'https://w01y.kancolle-server.com/kcs2/index.php?api_token=SECRET';
function failure(overrides = {}) {
  return { url: gadget, mainFrame: true, method: 'GET', kind: 'network', code: -100, ...overrides };
}
function harness() {
  const timers = new Map();
  let seq = 0;
  const h = { timers, state: null, reloads: 0 };
  h.recovery = new WebLoadRecovery({
    schedule: (callback, delay) => { const id = ++seq; timers.set(id, { callback, delay }); return id; },
    cancel: id => timers.delete(id),
  }, () => { h.reloads++; }, state => { h.state = state; });
  h.fire = () => {
    assert.equal(timers.size, 1);
    const [id, timer] = timers.entries().next().value;
    timers.delete(id);
    timer.callback();
    return timer.delay;
  };
  h.recovery.begin(home);
  return h;
}

test('connection closed recovers via entry, with one budget across successful DMM intermediate pages', () => {
  const h = harness();
  for (const delay of [2000, 5000, 10000]) {
    h.recovery.begin(home);
    assert.equal(h.recovery.canFinish(home), true);
    h.recovery.begin(gadget);
    h.recovery.receive(failure());
    assert.equal(h.state.phase, 'waiting');
    assert.equal(h.fire(), delay);
  }
  h.recovery.begin(game);
  h.recovery.receive(failure({ url: game }));
  assert.equal(h.reloads, 3);
  assert.equal(h.timers.size, 0);
  assert.equal(h.state.phase, 'failed');
});

test('error page lifecycle and duplicate HTTP/network callbacks do not hide error or restart budget', () => {
  const h = harness();
  h.recovery.receive(failure());
  const firstState = h.state;
  h.recovery.begin('arkweb-error://webdata/');
  assert.equal(h.recovery.canFinish(gadget), false);
  assert.equal(h.recovery.canFinish('arkweb-error://webdata/'), false);
  h.recovery.receive(failure({ kind: 'http', code: 503 }));
  assert.equal(h.state, firstState);
  assert.equal(h.timers.size, 1);
});

test('images, iframe failures, API errors and canceled navigation cannot refresh an active game', () => {
  const h = harness();
  h.recovery.begin(game);
  for (const err of [failure({ mainFrame: false }), failure({ mainFrame: false, kind: 'http', code: 503 }), failure({ code: -3 })]) {
    h.recovery.receive(err);
  }
  assert.equal(h.state.phase, 'idle');
  assert.equal(h.timers.size, 0);
  assert.equal(h.recovery.canFinish(game), true);
});

test('new navigation invalidates a pending or already queued retry', () => {
  const h = harness();
  h.recovery.receive(failure());
  const queued = [...h.timers.values()][0].callback;
  h.recovery.begin(game);
  queued();
  assert.equal(h.reloads, 0);
  assert.equal(h.timers.size, 0);
  assert.equal(h.state.phase, 'idle');
});

test('dispose prevents delayed reload and late callbacks after unmount', () => {
  const h = harness();
  h.recovery.receive(failure());
  const queued = [...h.timers.values()][0].callback;
  h.recovery.dispose();
  queued();
  h.recovery.begin(home);
  h.recovery.receive(failure());
  assert.equal(h.reloads, 0);
  assert.equal(h.timers.size, 0);
  assert.equal(h.recovery.canFinish(home), false);
});

test('stop retry keeps manual error UI and invalidates callback', () => {
  const h = harness();
  h.recovery.receive(failure());
  const queued = [...h.timers.values()][0].callback;
  h.recovery.cancelRetry();
  queued();
  assert.equal(h.state.phase, 'failed');
  assert.equal(h.reloads, 0);
  assert.equal(h.timers.size, 0);
});

test('manual retry resets an exhausted budget and clears stale error', () => {
  const h = harness();
  for (let i = 0; i < 3; i++) { h.recovery.begin(gadget); h.recovery.receive(failure()); h.fire(); }
  h.recovery.receive(failure());
  assert.equal(h.state.phase, 'failed');
  h.recovery.reset();
  assert.equal(h.state.phase, 'idle');
  h.recovery.begin(gadget);
  h.recovery.receive(failure());
  assert.equal(h.fire(), 2000);
});

test('only transient failures on known GET game documents auto retry', () => {
  for (const err of [
    failure({ code: -200 }), // certificate error
    failure({ kind: 'http', code: 401 }), failure({ kind: 'http', code: 403 }),
    failure({ kind: 'http', code: 404 }), failure({ method: 'POST' }),
    failure({ url: 'https://accounts.dmm.com/login' }),
    failure({ url: 'https://osapi.dmm.com.evil.example/gadgets/ifr' }),
    failure({ url: 'https://osapi.dmm.com/gadgets/ifr-other' }),
    failure({ url: 'https://w01y.kancolle-server.com/kcsapi/api_port/port' }),
  ]) {
    const h = harness(); h.recovery.receive(err);
    assert.equal(h.state.phase, 'failed');
    assert.equal(h.timers.size, 0);
  }
  for (const code of [408, 429, 500, 502, 503, 504]) {
    const h = harness(); h.recovery.receive(failure({ kind: 'http', code }));
    assert.equal(h.state.phase, 'waiting');
  }
});

test('error UI never reveals signed query, fragment, credentials or arbitrary error URL', () => {
  for (const url of [gadget, game, 'https://user:SECRET@osapi.dmm.com/gadgets/ifr', 'data:text/html,SECRET']) {
    const h = harness(); h.recovery.receive(failure({ url }));
    assert.equal(JSON.stringify(h.state).includes('SECRET'), false);
  }
});

test('host does not inject/refresh or autofill a failed page on page-end', () => {
  const source = fs.readFileSync(path.join(root, 'WebHost.ets'), 'utf8');
  const slice = source.slice(source.indexOf('  private onEnd ='), source.indexOf('  private getSafeAreaEdges'));
  const output = ts.transpileModule(`class Host { ${slice} } exports.Host = Host;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
  }).outputText;
  const e = {};
  vm.runInNewContext(output, { exports: e });
  const h = harness(); h.recovery.receive(failure());
  const host = new e.Host();
  host.loadRecovery = h.recovery;
  host.progress = 0;
  host.host = { onPageEnd: () => { throw new Error('unexpected refresh'); } };
  host.onEnd(gadget);
  assert.equal(host.progress, 0);
  assert.equal(h.timers.size, 1);
});

test('controller reload exception leaves an actionable error without a retry loop', () => {
  let run;
  let state;
  const recovery = new WebLoadRecovery({
    schedule: callback => { run = callback; return 1; }, cancel: () => {},
  }, () => { throw new Error('controller detached'); }, next => { state = next; });
  recovery.receive(failure());
  run();
  assert.equal(state.phase, 'failed');
  assert.equal(recovery.canFinish(gadget), false);
});
