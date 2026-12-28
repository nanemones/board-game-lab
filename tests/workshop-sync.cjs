// node --test tests/workshop-sync.cjs. No real accounts, network or files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fixture = require('./workshop-collaboration.cjs');
const auth = (code,className='練習班') => ({className,code,pin:'sample'});

function room() {
  const f=fixture();
  const cache = new Map();
  let now=100000;
  f.ctx.CacheService={getScriptCache:()=>({
    get:k=>cache.get(k),getAll:keys=>Object.fromEntries(keys.map(k=>[k,cache.get(k)])),
    put:(k,v,seconds)=>{assert.equal(seconds,40);cache.set(k,v);},remove:k=>cache.delete(k)
  })};
  f.ctx.Date=class extends Date { static now(){return now;} };
  const tick=()=>{now+=41000;};
  const choose=(view,codes=['T2','T3'])=>f.post('teacherSetCollaborators',{
    teacherPin:'teach',projectId:view.id,ownerCode:view.studentCode,className:view.className,
    previousMembers:(view.team?.members||[]).map(m=>m.code),membersRev:view.team?.membersRev||'',
    rev:view.team?.rev||'',updatedAt:view.updatedAt,memberCodes:codes
  });
  const view=()=>f.login('T1').find(p=>p.id==='main');
  const edit=(code,project,baseUpdatedAt)=>f.post('saveStudentProject',{...auth(code),project,baseUpdatedAt});
  const sync=(code,focus,extra={})=>f.post('studentSyncState',{...auth(code),projectId:'main',tab:'test-tab-'+code,focus,...extra});
  return {...f,cache,tick,view,choose,edit,sync};
}

test('initial grouping works after a newer personal save; roster writes never revert content',()=>{
  const {view,edit,choose}=room();
  const old=view(), current=view();
  current.world.gameName='更新名稱';
  current.updatedAt='2026-12-27T12:00:00Z';
  assert.ok(edit('T1',current).ok);
  const result=choose(old);
  assert.ok(result.ok);
  assert.equal(result.project.world.gameName,current.world.gameName);
  assert.equal(result.project.team.members.length,2);
  assert.equal(edit('T1',old,old.updatedAt).conflict,true);
});
test('first grouping preserves an in-flight owner save only against the original cloud base',()=>{
  const {view,edit,choose}=room();
  const initial=view();
  choose(initial);
  const updated=structuredClone(initial);
  updated.world.gameName='原作者未送出的修改';
  const result=edit('T1',updated,initial.updatedAt);
  assert.equal(result.team.members.length,2);
  assert.equal(view().world.gameName,updated.world.gameName);
  assert.equal(edit('T1',initial,initial.updatedAt).conflict,true);
});
test('a roster edit and a draft edit compose in either order, stale teacher cannot overwrite roster',()=>{
  const {view,edit,choose}=room();
  const team=choose(view()).project;
  const a=view();
  a.world.playerGoal='找到水源';
  const write=edit('T2',a);
  const second=choose(team,['T2','T4']).project;
  assert.equal(second.world.playerGoal,'找到水源');
  assert.equal(second.team.rev,write.rev);
  const outdated=view();
  const next=choose(second,['T2']);
  assert.equal(next.ok,true);
  assert.equal(choose(second,['T3']).rosterConflict,true);
  outdated.world.ecoConnection='水生植物';
  const saved=edit('T2',outdated);
  assert.ok(saved.ok);
  assert.equal(view().world.ecoConnection,'水生植物');
  assert.deepEqual(view().team.members.map(m=>m.code),['T2']);
  assert.equal(edit('T4',outdated).ok,false);
  assert.equal(edit('T2',outdated).conflict,true);
});
test('updates expose only authorized revision markers; field hints isolated by class, project and roster',()=>{
  const {view,choose,cache,sync,rows}=room();
  choose(view());
  const focus={step:4,key:'cell:2:3',text:'do not transmit'};
  const raw=JSON.stringify(rows.get('main'));
  assert.equal(sync('T1',focus).ok,true);
  const check=sync('T2');
  assert.equal(check.fields[0].key,'cell:2:3');
  assert.equal(check.fields[0].code,'T1');
  assert.deepEqual(Object.keys(check.teams[0]).sort(),['id','membersRev','rev']);
  assert.equal(JSON.stringify([...cache.values()]).includes(focus.text),false);
  assert.equal(sync('T2',null,{projectId:'private'}).fields.length,0);
  assert.equal(sync('T4',focus).fields.length,0);
  assert.equal(sync('T4').teams.length,0);
  assert.equal(sync('T2',focus,{className:'隔壁班'}).fields.length,0);
  assert.equal(sync('T2',focus,{pin:'bad'}).ok,false);
  assert.equal(JSON.stringify(rows.get('main')),raw);
  choose(view(),['T3']);
  assert.deepEqual(sync('T2',focus).teams,[]);
  assert.equal(sync('T3').fields.length,0);
});
test('blur, invalid keys, explicit exit, and TTL all clear transient positions',()=>{
  const {view,choose,sync,tick}=room();
  choose(view());
  const f={step:2,key:'gameName'};
  for (const end of [()=>sync('T1',null),()=>sync('T1',{step:2,key:'<script>'}),
    ()=>sync('T1',null,{leave:true}),tick]) {
    sync('T1',f);
    assert.equal(sync('T2').fields.length,1);
    end();
    assert.equal(sync('T2').fields.length,0);
  }
});
test('summary without file contents can load a Drive row once and use the cached revision',()=>{
  const fs=require('node:fs'),vm=require('node:vm');
  const ctx=vm.createContext({});
  vm.runInContext(fs.readFileSync(__dirname+'/../workshop/gas-code.txt','utf8'),ctx);
  const p={id:'test',className:'練習班',studentCode:'T1',world:{story:'private'},team:{rev:'v1',members:[{code:'T2'}]}};
  let n=0;const cache=new Map();
  ctx.ensureSheet=()=>({getLastRow:()=>3,getRange:()=>({getValues:()=>[
    ['test','練習班','','','','','','',p.team.rev,'DRIVE_JSON:test-file'],
    ['other','隔壁班','','','','','','','t','DRIVE_JSON:other-file']
  ]})});
  ctx.CacheService={getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v)})};
  ctx.DriveApp={getFileById:id=>{n++;assert.equal(id,'test-file');return {getBlob:()=>({getDataAsString:()=>JSON.stringify(p)})}}};
  for(let i=0;i<2;i++) assert.equal(ctx.readAllProjectsRaw('練習班')[0].team.rev,'v1');
  assert.equal(n,1);
  assert.equal([...cache.values()][0].includes('private'),false);
  p.team.rev='v2';
  assert.equal(ctx.readAllProjectsRaw('練習班')[0].team.rev,'v2');
  assert.equal(n,2);
});

test('only an authorized stale reader may request a changed work, including on write conflict',()=>{
  const {choose,view,post,sync,edit}=room();
  const old=choose(view()).project;
  const known=[{id:'main',rev:old.team.rev,membersRev:old.team.membersRev}];
  assert.deepEqual(sync('T2',null,{known}).updates,[]);
  const edited=view();
  edited.world.gameName='另一個裝置的作品名';
  edit('T1',edited);
  assert.equal(sync('T2',null,{known}).updates[0].world.gameName,edited.world.gameName);
  assert.equal(sync('T2',null,{known,projectId:'own'}).updates.length,0);
  assert.deepEqual(sync('T4',null,{known:[]}).updates,[]);
  const attempt=()=>post('saveStudentProject',{...auth('T2'),project:old,merge:true});
  assert.equal(attempt().latest.world.gameName,edited.world.gameName);
  choose(view(),['T3']);
  assert.equal(attempt().latest,undefined);
  assert.deepEqual(sync('T2',null,{known:[]}).updates,[]);
});
function mergeFixture() {
  const {view,choose,ctx}=room();
  const b=choose(view()).project;
  require('node:vm').runInContext(require('node:fs').readFileSync(__dirname+'/../workshop/js/draft-merge.js','utf8'),ctx);
  return {b,l:structuredClone(b),r:structuredClone(b),M:ctx.DraftMerge};
}
test('merge independent fields, animal slots and board coordinates; do not undo new roster or review',()=>{
  const {b,l,r,M}=mergeFixture();
  l.world.story.place='河流';r.world.gameName='守護河流';
  l.components.pieces[1].name='魚';r.components.pieces[1].species='溪魚';
  l.components.terrainCells.push({r:0,c:1,type:'safe_zone'});
  r.components.terrainCells.push({r:1,c:1,type:'safe_zone'});
  l.currentStep=4;r.currentStep=3;
  r.team.members.pop();r.team.rev='latest';r.teacherReview.status='approved';
  const {value,conflicts}=M.merge(b,l,r);
  assert.equal(conflicts.length,0);
  assert.equal(value.components.terrainCells.length,2);
  assert.equal(value.components.pieces[1].name,'魚');
  assert.equal(value.components.pieces[1].species,'溪魚');
  assert.equal(value.world.story.place,'河流');
  assert.equal(value.world.gameName,'守護河流');
  assert.equal(value.currentStep,4);
  assert.equal(value.team.members.length,1);
  assert.equal(value.teacherReview.status,'approved');
  assert.equal(b.components.terrainCells.length,0);
});
test('overlapping edits are retained locally and excluded from the next upload until resolved',()=>{
  const {b,l,r,M}=mergeFixture();
  l.world.gameName='溪蟹';r.world.gameName='白鷺';
  const first=M.merge(b,l,r);
  assert.equal(first.conflicts.length,1);
  assert.equal(first.value.world.gameName,'溪蟹');
  first.value.world.ecoConnection='保護水質';
  const newer=structuredClone(r);newer.world.playerGoal='找水源';
  const next=M.merge(r,first.value,newer,first.conflicts);
  assert.equal(next.conflicts.length,1);
  const sent=M.replace(next.value,newer,next.conflicts);
  assert.equal(sent.world.ecoConnection,'保護水質');
  assert.equal(sent.world.gameName,'白鷺');
  assert.equal(next.value.world.gameName,'溪蟹');
  assert.equal(next.value.world.playerGoal,'找水源');
});
test('different spans of the same sentence and recent playtest entries combine automatically',()=>{
  const {b,l,r,M}=mergeFixture();
  b.world.playerGoal='保護河流';l.world.playerGoal='一起保護河流';r.world.playerGoal='保護河流生態';
  l.playtests.unshift({tester:'螢火蟲'});r.playtests.unshift({tester:'石虎'});
  const x=M.merge(b,l,r);
  assert.equal(x.value.world.playerGoal,'一起保護河流生態');
  assert.equal(x.value.playtests.length,2);
  assert.equal(x.conflicts.length,0);
});
test('deleting a piece must not apply simultaneous edits to the next animal',()=>{
  const {b,l,r,M}=mergeFixture();
  l.components.pieces[1].species='原生種';
  r.components.pieces.splice(1,1);
  const x=M.merge(b,l,r);
  assert.equal(x.conflicts.length,1);
  assert.equal(M.replace(x.value,r,x.conflicts).components.pieces[1].id,r.components.pieces[1].id);
});
