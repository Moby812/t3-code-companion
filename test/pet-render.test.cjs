const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {stripTypeScriptTypes} = require("node:module");
const animation = require("../dist-electron/shared/pet-animation.js");
const {taskElapsed} = require("../dist-electron/shared/task-elapsed.js");
const {quotaCountdown} = require("../dist-electron/shared/quota-countdown.js");

// Use the real renderer and a deterministic timer queue. No WebView or T3 access.
const script = new vm.Script(stripTypeScriptTypes(
  fs.readFileSync(path.join(__dirname, "../src/renderer/pet.ts"), "utf8").replace(/^import .*$/gm, "")
));

function fixture(page) {
  let now = 0, id = 0;
  const pending = new Map(), events = {}, draws = [];
  function element() {
    return {
      hidden:false, style:{}, dataset:{}, children:[],
      append(...items){this.children.push(...items);},
      replaceChildren(...items){this.children=items;},
      setAttribute(){}, addEventListener(){},
      getContext:()=>({clearRect(){},drawImage(_,x,y){draws.push([x/192,y/208]);}})
    };
  }
  const subscribe = name => fn => {events[name]=fn;return ()=>{};};
  const cherepok = {ready(){}};
  for (const name of ["Frame","Avatar","Task","Approval","Offer","Quota"]) cherepok["on"+name]=subscribe(name);
  const window = {
    cherepok, addEventListener(name,fn){events[name]=fn;}, removeEventListener(){},
    setTimeout(fn,delay){pending.set(++id,{fn,delay});return id;},
    clearTimeout(key){pending.delete(key);}
  };
  const document = {hidden:false,body:element(),createElement:element,querySelector:element,
    addEventListener:window.addEventListener,removeEventListener(){}};
  const reduced={matches:false,addEventListener:window.addEventListener,removeEventListener(){}};
  class Image {
    set src(value){this.naturalWidth=1536;this.naturalHeight=2288;this.complete=true;this.onload();}
  }
  script.runInNewContext({
    ...animation, taskElapsed, quotaCountdown, window, document, URLSearchParams, Image,
    location:{pathname:"/"+page+".html"}, avatarSources:{paperclip:"paperclip",glados:"glados"},
    matchMedia:()=>reduced,performance:{now:()=>now},Date:class extends Date {static now(){return now;}}
  });
  return {
    events, draws, reduced, document,
    delays:()=>Array.from(pending.values(),v=>v.delay),
    advance(ms){now+=ms;for(const [key,t] of [...pending]){pending.delete(key);t.fn();}}
  };
}

test("avatar follows clip boundaries, skips missed frames and stops on gaze or reduced motion",()=>{
  const f=fixture("pet");
  f.events.Avatar({id:"paperclip",rows:11});
  f.events.Frame({generation:1,pose:"working",direction:null});
  assert.deepEqual(f.delays(),[105]);
  f.advance(320);
  assert.deepEqual(f.draws.at(-1),[3,7]);
  assert.deepEqual(f.delays(),[100]);
  f.events.Frame({generation:2,pose:"idle",direction:10});
  assert.deepEqual(f.draws.at(-1),[2,10]);
  assert.deepEqual(f.delays(),[]);
  f.events.Frame({generation:2,pose:"idle",direction:null});
  assert.deepEqual(f.delays(),[210]);
  f.reduced.matches=true;
  f.events.change();
  assert.deepEqual(f.draws.at(-1),[6,0]);
  assert.deepEqual(f.delays(),[]);
  f.reduced.matches=false;
  f.events.change();
  assert.deepEqual(f.delays(),[210]);
  f.events["companion-suspend"]();
  f.advance(500);
  assert.deepEqual(f.delays(),[]);
  f.events.Frame({generation:3,pose:"hello",direction:null});
  assert.deepEqual(f.draws.at(-1),[0,3]);
  assert.deepEqual(f.delays(),[75]);
  f.events.Avatar({id:"glados",rows:11});
  f.events.Frame({generation:4,pose:"jump",direction:null});
  assert.deepEqual(f.draws.at(-1),[0,4]);
  assert.deepEqual(f.delays(),[110]);
  f.advance(110);
  assert.deepEqual(f.draws.at(-1),[1,4]);
});

test("task clock pauses behind approvals and while hidden, then catches up to wall time",()=>{
  const f=fixture("task"), line=f.document.body.children[0].children[1];
  const task={kind:"running",text:"Test",elapsedSince:0};
  f.events.Task(task);
  f.advance(1350);
  assert.equal(line.textContent,"Test · 00:01");
  assert.deepEqual(f.delays(),[650]);
  f.events.Approval({revision:1,detail:"test"});
  assert.deepEqual(f.delays(),[]);
  f.advance(4000);
  f.events.Approval(null);
  assert.equal(line.textContent,"Test · 00:05");
  f.events["companion-suspend"]();
  assert.deepEqual(f.delays(),[]);
  f.advance(5000);
  f.events.Task(task);
  assert.equal(line.textContent,"Test · 00:10");
  f.events.Task({kind:"done",text:"Done"});
  assert.deepEqual(f.delays(),[]);
});

test("quota schedules no work for hidden, unknown or expired limits",()=>{
  const f=fixture("limits");
  f.events.Quota({rows:[{resetAt:null}]});
  assert.deepEqual(f.delays(),[]);
  f.events.Quota({rows:[{resetAt:new Date(1000).toISOString()}]});
  assert.deepEqual(f.delays(),[1000]);
  f.document.hidden=true;
  f.events.visibilitychange();
  assert.deepEqual(f.delays(),[]);
  f.advance(1200);
  f.document.hidden=false;
  f.events.visibilitychange();
  assert.deepEqual(f.delays(),[]);
});
