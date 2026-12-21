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
  const db = { executeSql: async (query, args=[]) => sql.prepare(query).run(...args),
    querySql: async (query, args=[]) => sql.prepare(query).all(...args) };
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
  await migrate('016_sortie_expenses');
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

const { planCharges } = load('features/resources/charges');
const form = params => ({ getInt: (key, fallback) => params[key] ?? fallback });
async function returnedFleet(repo, id, uid, startedAt, area, baseId) {
  const ship = {uid,fuel:40,ammo:35,hpNow:45,hpMax:45,onslot:[12,0]};
  const ctx = {resourceMemberId:101,sortieId:id,startTime:startedAt,combinedType:0,
    fleetSnapshot:{ships:[ship]},mapAreaId:area,resourceBaseIds:[baseId]};
  const port = {admiral:{memberId:101},updatedAt:startedAt+5,materials:{...stock,steel:704},
    ships:[{...ship,fuel:30,ammo:20,hpNow:26,onslot:[10,0],ndockFuel:7,ndockSteel:11}]};
  const row = models.sortieRecordToRow({id,mapAreaId:area,mapInfoNo:2,deckId:1,combinedType:0,
    fleetSnapshot:ctx.fleetSnapshot,route:[1],result:'ongoing',bossReached:false,bossKilled:false,
    fuelUsed:0,ammoUsed:0,startedAt});
  await repo.insert({...row,stockBeforeJson:JSON.stringify(log.inventory(stock))});
  const result = log.sortieReturn(ctx,port);
  await repo.recordReturn(result);
  return { result, state:{materials:port.materials,ships:new Map([[uid,port.ships[0]]]),Ndocks:[]} };
}

test('repair, delayed bucket, partial charges and land base supplies settle only actual costs once',async t=>{
  const {sortie} = await database(t);
  const {state,result} = await returnedFleet(sortie,'a',11,100,6,1);
  const apply = async (endpoint,params,data={})=>{
    const plan = planCharges('/api_req_'+endpoint,form(params),data,state);
    await sortie.recordCharges(plan.charges);
    Object.assign(state.materials,plan.stock);
    return plan;
  };
  await apply('nyukyo/start',{api_ship_id:11,api_ndock_id:3});
  assert.equal(state.materials.fuel,493);
  assert.equal(state.materials.steel,693);
  state.Ndocks=[{dockId:3,shipUid:11}];
  const bucket=await apply('nyukyo/speedchange',{api_ndock_id:3});
  assert.equal(bucket.healedUid,11);
  assert.equal(state.materials.instantRepair,19);
  await apply('hokyu/charge',{}, {api_ship:[{api_id:11,api_fuel:40,api_bull:20,api_onslot:[12,0]}],
    api_material:[483,600,693,790]});
  state.materials.fuel=483;
  state.materials.bauxite=790;
  Object.assign(state.ships.get(11),{fuel:40,onslot:[12,0]});
  await apply('hokyu/charge',{}, {api_ship:[{api_id:11,api_fuel:40,api_bull:35,api_onslot:[12,0]}],
    api_material:[483,585,693,790]});
  await apply('air_corps/supply',{api_area_id:6,api_base_id:1},{api_after_fuel:477,api_after_bauxite:780});
  assert.equal(state.materials.fuel,477);
  assert.equal(state.materials.bauxite,780);
  await sortie.recordReturn(result);
  await apply('nyukyo/start',{api_ship_id:11,api_highspeed:1,api_ndock_id:2});
  await apply('air_corps/supply',{api_area_id:6,api_base_id:1},{api_after_fuel:400,api_after_bauxite:700});
  const [row]=await sortie.listResourceLog(0,'',10,0);
  const entry=log.resourceEntry(row);
  assert.equal(row.fuelUsed,10);
  assert.equal(row.ammoUsed,15);
  assert.deepEqual(entry.changes.map(c=>c.cost),[23,15,11,20,0,1,0,0]);
  assert.deepEqual(entry.changes.map(c=>c.delta),[-23,-15,-7,-20,0,-1,0,0]);
  assert.equal(entry.charges.length,3);
});

test('split a mixed supply by ship and distinguish equal base IDs in different map areas',async t=>{
  const {sortie}=await database(t);
  const a=await returnedFleet(sortie,'a',11,100,6,1);
  const b=await returnedFleet(sortie,'b',22,200,7,1);
  const state=a.state;
  state.ships.set(22,b.state.ships.get(22));
  state.ships.set(33,{uid:33,fuel:5,ammo:5,onslot:[]});
  const supply=planCharges('/api_req_hokyu/charge', form({}),{api_material:[475,565,704,780],api_ship:[
    {api_id:11,api_fuel:40,api_bull:35,api_onslot:[12,0]},
    {api_id:22,api_fuel:40,api_bull:35,api_onslot:[12,0]},
    {api_id:33,api_fuel:10,api_bull:10,api_onslot:[]},
  ]},state);
  await sortie.recordCharges(supply.charges);
  const air=planCharges('/api_req_air_corps/supply',form({api_area_id:7,api_base_id:1}),
    {api_after_fuel:497,api_after_bauxite:795},state);
  await sortie.recordCharges(air.charges);
  const repair=planCharges('/api_req_nyukyo/start',form({api_ship_id:11,api_highspeed:1,api_ndock_id:3}),
    {api_material:[493,600,693,800,10,19,30,40]},state);
  assert.deepEqual(repair.stock,{});
  await sortie.recordCharges(repair.charges);
  const rows=await sortie.listResourceLog(0,'',10,0);
  assert.deepEqual(rows.map(r=>log.resourceEntry(r).changes.map(c=>c.cost)),
    [[13,15,0,15,0,0,0,0],[17,15,11,10,0,1,0,0]]);
});

test('a subsequent sortie supersedes earlier outstanding ship links, and a reused dock cannot leak a bucket',async t=>{
  const {sortie}=await database(t);
  await returnedFleet(sortie,'a',11,100,6,1);
  const {state}=await returnedFleet(sortie,'b',11,200,6,1);
  const start=uid=>planCharges('/api_req_nyukyo/start',form({api_ship_id:uid,api_ndock_id:1}),{},state);
  await sortie.recordCharges(start(11).charges);
  await sortie.recordCharges(start(99).charges);
  await sortie.recordCharges(planCharges('/api_req_nyukyo/speedchange',form({api_ndock_id:1}),{},state).charges);
  const rows=await sortie.listResourceLog(0,'',10,0);
  assert.deepEqual(rows.map(r=>log.resourceEntry(r).changes.map(c=>c.cost)),
    [[7,0,11,0,0,0,0,0],[0,0,0,0,0,0,0,0]]);
});

test('practice invalidates outstanding resupply for the participating fleet only',async t=>{
  const {sortie}=await database(t);
  const {state}=await returnedFleet(sortie,'a',11,100,6,1);
  await returnedFleet(sortie,'b',22,200,7,1);
  state.decks=[{deckId:2,shipUids:[11]}];
  await sortie.recordCharges(planCharges('/api_req_practice/battle',form({api_deck_id:2}),{},state).charges);
  await sortie.recordCharges([11,22].map(uid=>({target:'fuel:'+uid,kind:'fleet',fuel:7,ammo:0,steel:0,bauxite:0,buckets:0})));
  const rows=await sortie.listResourceLog(0,'',10,0);
  assert.deepEqual(rows.map(r=>log.resourceEntry(r).changes[0].cost),[7,0]);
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
