// node scripts/test-web-shortcuts.cjs [path/to/typescript]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require(process.argv[2] || 'typescript');
const read = name => fs.readFileSync(path.join(__dirname, '../entry/src/main/ets/infra/web', name), 'utf8');
const compile = code => ts.transpileModule(code, {
  compilerOptions:{ target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS },
}).outputText;

function load(file, globals = {}) {
  const exports = {};
  vm.runInNewContext(compile(read(file)), { exports, ...globals }, { filename:file });
  return exports;
}

const {webShortcutScript} = load('inject/modules/webShortcuts.ts');
function nativeWeb(enabled) {
  let now = 10000;
  const KeyCode = new Proxy({}, { get:(_, name)=>name });
  const guard = load('input/webShortcuts.ts', {
    Date:{now:()=>now}, require:()=>({KeyCode}),
  });
  const site = read('components/GameWeb.ets');
  const context = vm.createContext({...guard,blockWebShortcuts:enabled,
    MouseButton:{Back:3,Forward:4},MouseAction:{Press:1,Release:2},KeySource:{Keyboard:1}});
  function handler(name) {
    const body=site.match(new RegExp('\\.'+name+'\\(([\\s\\S]*?\\n      \\})\\)'))[1];
    vm.runInContext(compile('var '+name+' = '+body),context);
    return context[name];
  }
  const intercept = handler('onInterceptKeyEvent');
  const mouse = handler('onMouse');
  return {
    key: (key,mods=[],source=1)=>intercept({keyCode:'KEYCODE_'+key,keySource:source,
      getModifierKeyState:keys=>keys.every(key=>mods.includes(key))}),
    button: (button,action=1)=>{
      let stopped=false;
      mouse({button,action,stopPropagation:()=>{stopped=true;}});
      return stopped;
    },
    tick:ms=>{now+=ms;}, back:guard.consumeWebMouseBack,
  };
}

test('ArkWeb intercepts browser accelerators without consuming ordinary keys or system back',()=>{
  const web=nativeWeb(true);
  for(const key of ['F5','F11','REFRESH','FORWARD','BACK','ZOOMIN','ZOOMOUT','ZOOMRESET']) {
    assert.equal(web.key(key),true,key);
  }
  assert.equal(web.key('BACK',[],0),false);
  for(const key of ['R','W','PLUS','EQUALS','MINUS','0','NUMPAD_ADD','NUMPAD_SUBTRACT','NUMPAD_0']) {
    assert.equal(web.key(key,['ctrl','shift']),true,key);
    assert.equal(web.key(key),false,key);
    assert.equal(web.key(key,['ctrl','alt']),false,key);
  }
  for(const key of ['DPAD_LEFT','DPAD_RIGHT','MOVE_HOME']) {
    assert.equal(web.key(key,['alt']),true);
    assert.equal(web.key(key),false);
  }
  for(const key of ['C','V','A','DEL','ESCAPE','ENTER']) assert.equal(web.key(key,['ctrl']),false);
});

test('native mouse handling consumes only navigation buttons and at most one immediate back echo',()=>{
  const web=nativeWeb(true);
  for(const button of [0,1,2]) assert.equal(web.button(button),false);
  assert.equal(web.button(4),true);
  assert.equal(web.back(),false);
  assert.equal(web.button(3),true);
  assert.equal(web.back(),true);
  assert.equal(web.back(),false);
  web.button(3,2);web.tick(500);
  assert.equal(web.back(),false);
  const off=nativeWeb(false);
  assert.equal(off.key('F5'),false);
  assert.equal(off.key('R',['ctrl']),false);
  assert.equal(off.button(3),false);
  assert.equal(off.button(4),false);
  assert.equal(off.back(),false);
});

function page(parent) {
  const hooks=new Map();
  const window={frames:[],addEventListener(type,fn,opts){
    assert.ok(opts===true || (opts.capture && opts.passive===false));
    if(!hooks.has(type))hooks.set(type,new Set());
    hooks.get(type).add(fn);
  },removeEventListener(type,fn){hooks.get(type)?.delete(fn);}};
  window.top=parent?.window.top ?? window;
  window.parent=parent?.window ?? window;
  const context=vm.createContext({window,document:{designMode:'off'}});
  function fire(type,props={}) {
    let cancelled=false,stopped=false;
    const event={...props,preventDefault(){cancelled=true;},stopImmediatePropagation(){stopped=true;}};
    for(const fn of hooks.get(type)??[])fn(event);
    if(type!=='message')assert.equal(stopped,cancelled);
    return cancelled;
  }
  if(parent)parent.window.frames.push({postMessage:data=>fire('message',{source:parent.window,data})});
  return {window,fire,size:type=>hooks.get(type)?.size??0,set:value=>vm.runInContext(webShortcutScript(value),context)};
}

test('web capture cancels reload, history, fullscreen and zoom, preserving editing and IME',()=>{
  const web=page();web.set(true);
  for (const type of ['keydown','keyup']) {
    for(const data of [{key:'F5'},{key:'F11'},{code:'BrowserBack'},{key:'BrowserForward'},{code:'BrowserRefresh'},
      {key:'R',ctrlKey:true,shiftKey:true},{key:'r',metaKey:true},{code:'NumpadAdd',ctrlKey:true},
      {key:'ArrowLeft',altKey:true},{key:'ArrowRight',altKey:true},{key:'Home',altKey:true},{key:'Backspace'}]){
      assert.equal(web.fire(type,data),true,JSON.stringify(data));
    }
    for(const data of [{key:'R'},{key:'ArrowLeft'},{key:'0'},{key:'v',ctrlKey:true},{key:'r',ctrlKey:true,altKey:true},
      {key:'Backspace',target:{tagName:'INPUT'}},{key:'Backspace',target:{tagName:'TEXTAREA'}},
      {key:'Backspace',composedPath:()=>[{isContentEditable:true}]},{key:'Backspace',isComposing:true}]){
      assert.equal(web.fire(type,data),false,JSON.stringify(data));
    }
  }
  assert.equal(web.fire('wheel',{ctrlKey:true}),true);
  assert.equal(web.fire('wheel'),false);
  for(const type of ['pointerdown','pointerup','mousedown','mouseup','auxclick','click']) {
    for(const button of [0,1,2,3,4])assert.equal(web.fire(type,{button}),button>=3);
  }
});

test('repeated updates affect existing child frames without reloading or duplicating listeners',()=>{
  const web=page(),frame=page(web),nested=page(frame);
  for (const p of [web,frame,nested]) p.set(false);
  for (const enabled of [true,false,true,false]) {
    web.set(enabled);web.set(enabled);
    frame.fire('message',{source:{},data:{__kcWebShortcutsBlocked:!enabled}});
    for(const p of [web,frame,nested]) {
      assert.equal(p.size('keydown'),Number(enabled));
      assert.equal(p.fire('mouseup',{button:3}),enabled);
      assert.equal(p.fire('keydown',{key:'F5'}),enabled);
    }
  }
});
