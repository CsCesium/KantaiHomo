const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const ts = require(process.argv[2] || 'typescript');
const root = path.join(__dirname, '../entry/src/main/ets');

function load(file, adapters = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file + '.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => {
    if (name in adapters) return adapters[name];
    throw new Error('Missing adapter ' + name);
  }, mod, mod.exports);
  return mod.exports;
}

const log = load('features/resources/log');
const models = load('domain/models/mapper/battle', { '..': {} });
const stock = {fuel:500, ammo:600, steel:700, bauxite:800, instantBuild:10, instantRepair:20, devMaterial:30, screw:40};

async function database(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  const db = { executeSql: async (query, args=[]) => sql.prepare(query).run(...args) };
  const store = {
    withTransaction: fn => fn(db), query: async (query, args) => sql.prepare(query).all(...args),
    int: (row,key) => row[key], str: (row,key) => row[key], readRows: (rows,fn) => rows.map(fn),
    readOne: (rows,fn) => rows.length ? fn(rows[0]) : null,
  };
  const migrate = name => load('infra/storage/migrations/' + name).default.up(db);
  await migrate('005_create_materials');
  await migrate('012_create_battle');
  await db.executeSql(`INSERT INTO sortie_records(id,mapAreaId,mapInfoNo,deckId,fleetSnapshotJson,startedAt,createdAt)
    VALUES('legacy',1,1,1,'{}',1,1)`);
  await migrate('015_sortie_resources');
  return {
    sql,
    sortie: load('infra/storage/dao/sortie', {'../db':store}),
    material: load('infra/storage/dao/materials', {'../db':store}),
  };
}

test('a real sortie and first port settle one row, including escort ships and inventory gains', async t => {
  const repos = await database(t);
  const handlers = {};
  const service = load('domain/service/sortie', {'../models/struct/sortie':load('domain/models/struct/sortie')});
  const state = {
    getAdmiral:()=>({memberId:101}), getMaterials:()=>stock, getLbas:()=>[], getDeck:()=>null, getDeckShips:()=>[],
    clearBattleState(){}, clearSortieResourceGains(){}, clearEscapedShips(){}, clearSpecialAttackTriggeredShips(){},
    updateFromPort(){},
  };
  const adapters = {
    '../../../domain/models':models, '../../../domain/service':service,
    '../../resources/log':log, '../../state/game_state':state, '../../state':state,
    '../persist/registry':{registerHandler:(name,handler)=>{ handlers[name]=handler; }},
    '../../alerts/bus':{}, '../../alerts/lastBattleState':{resetLastBattleState(){}},
    '../../../features/alerts/module/ndockTrigger':{},
  };
  load('features/router/handlers/sortie',adapters);
  load('features/router/handlers/port',adapters);
  const send = (type,payload) => handlers[type].handle({type,payload},{repos});
  await send('SORTIE_START',{mapAreaId:7, mapInfoNo:5,cell:{},cellId:1, deckId:1, combinedType:2,
    fleetSnapshot:{ships:[{uid:11,fuel:25,ammo:45}]}, fleetSnapshotEscort:{ships:[{uid:22,fuel:15,ammo:20}]}});
  const ctx = service.getSortieContext();
  assert.ok(ctx);
  assert.deepEqual(await repos.sortie.listResourceLog(0,'',20,0),[]);
  const port = {admiral:{memberId:101},materials:{...stock,steel:713,bauxite:791},updatedAt:ctx.startTime+5000,
    ships:[{uid:22,fuel:10,ammo:11},{uid:33,fuel:1,ammo:1},{uid:11,fuel:16,ammo:28}]};
  await send('PORT_SNAPSHOT',port);
  assert.equal(service.getSortieContext(),null);
  await send('PORT_SNAPSHOT',{...port,materials:{...stock,fuel:0}});
  await repos.sortie.recordReturn(log.sortieReturn(ctx,{...port,materials:{...stock,fuel:0}}));
  const rows = await repos.sortie.listResourceLog(0,'7-5',20,0);
  assert.equal(rows.length,1);
  assert.equal(rows[0].fuelUsed,14);
  assert.equal(rows[0].ammoUsed,26);
  assert.equal(rows[0].endedAt,port.updatedAt);
  const entry = log.resourceEntry(rows[0]);
  assert.deepEqual(entry.changes.map(c=>c.delta),[0,0,13,-9,0,0,0,0]);
  assert.equal(entry.summary,'钢材 +13   铝土 -9');
  assert.equal((await repos.sortie.get('legacy')).stockBeforeJson,null);
  assert.deepEqual(await repos.sortie.listResourceLog(0,'1-1',10,0),[]);
  assert.deepEqual(await repos.sortie.listResourceLog(port.updatedAt,'',10,0),[]);
  assert.deepEqual(await repos.sortie.listResourceLog(0,'',10,1),[]);
});

test('incomplete snapshots cannot forge costs, and unrelated returns do not settle sorties',()=>{
  const ctx = {resourceMemberId:101,sortieId:'a',startTime:100,combinedType:0,
    fleetSnapshot:{ships:[{uid:7,fuel:10,ammo:50}]}};
  const port = {admiral:{memberId:101},updatedAt:200,materials:stock,ships:[]};
  assert.equal(log.sortieReturn({...ctx,resourceMemberId:undefined},port),null);
  assert.equal(log.sortieReturn(ctx,{...port,admiral:{memberId:102}}),null);
  assert.equal(log.sortieReturn(ctx,{...port,updatedAt:99}),null);
  assert.equal(log.sortieReturn(ctx,port).fuelUsed,null);
  port.ships.push({uid:7,fuel:10,ammo:50});
  assert.equal(log.sortieReturn({...ctx,combinedType:2},port).ammoUsed,null);
  assert.equal(log.sortieReturn(ctx,port).fuelUsed,0);
  assert.equal(log.resourceEntry({stockBeforeJson:'bad',stockAfterJson:'[]'}).changes[0].delta,null);
  assert.equal(log.resourceEntry({stockBeforeJson:'[0]',stockAfterJson:JSON.stringify(log.inventory(stock))}).summary,'快照不完整');
});

test('chart SQL includes baseline, last value per bucket and timestamp tie-break, excluding future data',async t=>{
  const { material } = await database(t);
  const start = 1775000000000;
  const sample = () => material.sampleHistory(start,start+250,100);
  assert.deepEqual(await sample(),[]);
  for(const [time,fuel] of [[-30,490],[-10,500],[10,499],[100,504],[100,505],[201,600],[250,510],[251,515]]) {
    await material.insert({...stock,updatedAt:start+time,fuel});
  }
  const rows = await sample();
  assert.deepEqual(rows.map(r=>r.fuel),[500,505,510]);
  const trends=log.resourceTrends(rows);
  assert.equal(trends.length,8);
  assert.equal(trends[0].latest,510);
  assert.equal(trends[0].change,10);
  assert.deepEqual(trends[0].points.map(p=>p.change),[null,5,5]);
  assert.equal(trends[7].change,0);
});

test('a new account retains its first sample even if two changes share one interval', async t=>{
  const { material } = await database(t);
  await material.insert({...stock,updatedAt:5});
  const first = await material.sampleHistory(0,100,100);
  assert.equal(first.length,1);
  assert.equal(log.resourceTrends(first)[0].change,null);
  await material.insert({...stock,screw:39,updatedAt:40});
  assert.equal(log.resourceTrends(await material.sampleHistory(0,100,100))[7].change,-1);
});

test('partial inventory and numeric API arrays preserve the other materials',()=>{
  let current = {...stock};
  const state={getMaterials:()=>current,updateMaterials:mat=>{current=mat;}};
  const extractor = load('features/state/extractor', {'.':state,
    '../../domain/models':load('domain/models/normalizer/material')});
  const response=load('domain/models/api/response');
  for(const [data,expected] of [
    [{api_material:[{api_id:3,api_value:720}]},[500,600,720,800,10,20,30,40]],
    [{api_material:[480,590,660,770]},[480,590,660,770,10,20,30,40]],
    [{api_after_material:[470,580,650,760,10,19,29,38]},[470,580,650,760,10,19,29,38]],
  ]) {
    assert.equal(response.detectStateFields(data).hasMaterials,true);
    extractor.extractAndUpdateState(data);
    assert.deepEqual(log.inventory(current),expected);
  }
});
