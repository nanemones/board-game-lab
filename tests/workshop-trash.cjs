// Exercise the real browser store and sync client against an in-memory Apps Script fixture.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const fixture = require('./workshop-collaboration.cjs');
function device(server) {
  const storage=()=>{const entries=new Map();return {
    getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,String(v)),removeItem:k=>entries.delete(k)
  };};
  const actions=[];
  const ctx=vm.createContext({
    console,AbortController,setTimeout,clearTimeout,localStorage:storage(),sessionStorage:storage(),
    addEventListener(){},navigator:{onLine:true},
    fetch:async(url,req)=>{
      assert.equal(url,'http://localhost/test');
      const body=JSON.parse(req.body);
      actions.push(body.action);
      const reply=server.post(body.action,body);
      return {ok:true,text:async()=>JSON.stringify(reply)};
    }
  });
  ctx.window=ctx;
  for(const script of ['data-bundle','store','draft-merge','cloud-sync']) {
    vm.runInContext(fs.readFileSync(__dirname+'/../workshop/js/'+script+'.js','utf8'),ctx);
  }
  const cloud=ctx.CloudSync,store=ctx.WorkshopStore;
  const url=cloud.setEndpoint('http://localhost/test');
  const move=(id,trash)=>cloud.setProjectTrashed(store.getProjectById(id),trash,url);
  return {ctx,cloud,store,actions,url,move};
}
test('teacher can remove and restore one work, retaining its drawings, review, group and other drafts',async()=>{
  const f=fixture();
  f.set();
  const draft=f.rows.get('main');
  draft.teacherReview.status=draft.status='approved';
  draft.teacherReview.feedback='作品回饋';
  draft.artAssets.cover={status:'uploaded',updatedAt:'sample'};
  const original=structuredClone(draft),other=structuredClone(f.rows.get('own'));
  const t=device(f),s=device(f);
  assert.ok((await t.cloud.teacherLogin('teach')).ok);
  const login=await s.cloud.studentLogin('練習班','T2','sample');
  const mine=()=>s.store.listProjectsForSession(login.session).some(p=>p.id==='main');
  assert.ok(mine());
  await t.move('main',true);
  assert.ok(t.store.isTrashed(f.rows.get('main')));
  assert.ok(!t.store.listProjectsForSession(t.store.getSession()).some(p=>p.id==='main'));
  const result=await s.cloud.checkStudent(login.session,'main',null);
  assert.equal(result.teams.length,0);
  assert.ok(!mine());
  assert.equal(s.store.canEdit(s.store.getProjectById('main'),login.session),false);
  assert.deepEqual(f.rows.get('own'),other);
  await t.move('main',false);
  await s.cloud.checkStudent(login.session,null,null);
  assert.ok(mine());
  const restored=f.rows.get('main');
  for(const key of ['id','studentCode','className','status','version','world','teacherReview','artAssets','components','printOptions']) {
    assert.deepEqual(restored[key],original[key]);
  }
  assert.deepEqual(restored.team.members,original.team.members);
  assert.equal(t.actions.includes('teacherDeleteProject'),false);
});
test('student login cannot resurrect a removed private work, even with a newer cached copy',async()=>{
  const f=fixture(),t=device(f),s=device(f);
  await t.cloud.teacherLogin('teach');
  const login=await s.cloud.studentLogin('練習班','T1','sample');
  const local=s.store.getProjectById('own');
  local.world.gameName='未同步內容';
  local.updatedAt='2099-01-01T00:00:00Z';
  s.store.saveAllProjects([local]);
  await t.move('own',true);
  await s.cloud.studentLogin('練習班','T1','sample');
  assert.equal(s.cloud.busy(),false);
  assert.equal(s.cloud.recoveries(login.session)[0].world.gameName,'未同步內容');
  assert.throws(()=>s.store.upsertProject(local,login.session),/回收桶/);
  assert.throws(()=>s.store.deleteProject('own',login.session),/回收桶/);
  assert.equal(s.store.listProjectsForSession(login.session).some(p=>p.id==='own'),false);
  await t.move('own',false);
  await s.cloud.studentLogin('練習班','T1','sample');
  assert.ok(s.store.listProjectsForSession(login.session).some(p=>p.id==='own'));
});
test('demo, student, stale version, wrong credentials and failed cloud writes leave the visible row intact',async()=>{
  const f=fixture(),t=device(f);
  await t.cloud.studentLogin('練習班','T1','sample');
  await assert.rejects(t.move('main',true));
  await t.cloud.teacherLogin('teach');
  await assert.rejects(t.move(t.store.listDemoProjects()[0].id,true));
  const saved=t.store.getProjectById('main');
  f.rows.get('main').world.gameName='同學剛修改';
  await assert.rejects(t.move('main',true));
  assert.equal(t.actions.includes('teacherSaveProject'),false);
  assert.equal(f.rows.get('main').world.gameName,'同學剛修改');
  t.cloud.setAuthSecret({role:'teacher',teacherPin:'bad'});
  await assert.rejects(t.move('own',true));
  assert.deepEqual(t.store.getProjectById('main'),saved);
  t.cloud.setAuthSecret({role:'teacher',teacherPin:'teach'});
  const send=f.post;
  f.post=(action,data)=>action==='teacherSaveProject'?{ok:false,error:'雲端忙碌'}:send(action,data);
  await assert.rejects(t.move('own',true),/雲端忙碌/);
  assert.equal(t.store.isTrashed(t.store.getProjectById('own')),false);
  assert.equal(t.store.isTrashed(f.rows.get('own')),false);
});

test('local-only removal and restore do not contact the cloud or affect a second work with the same title',async()=>{
  const f=fixture(),t=device(f);
  t.cloud.setEndpoint('');
  t.store.setSession({role:'teacher',loginAt:'test-only'});
  const a=structuredClone(f.rows.get('main')),b=structuredClone(f.rows.get('own'));
  b.world.gameName=a.world.gameName;
  t.store.saveAllProjects([a,b]);
  await t.cloud.setProjectTrashed(t.store.getProjectById(a.id),true,'');
  const student={role:'student',className:a.className,studentCode:a.studentCode};
  assert.equal(t.store.listProjectsForSession(student).length,1);
  assert.equal(t.store.listProjectsForSession(student)[0].id,b.id);
  await t.cloud.setProjectTrashed(t.store.getProjectById(a.id),false,'');
  assert.equal(t.store.listProjectsForSession(student).length,2);
  assert.deepEqual(t.actions,[]);
});

test('a late save from an open student tab cannot clear the teacher trash marker',async()=>{
  const f=fixture(),t=device(f);
  await t.cloud.teacherLogin('teach');
  const old=f.login('T1').find(p=>p.id==='own');
  await t.move('own',true);
  old.world.gameName='尚未傳回的修改';
  const r=f.post('saveStudentProject',{className:'練習班',code:'T1',pin:'sample',project:old});
  assert.equal(r.ok,true);
  assert.ok(t.store.isTrashed(f.rows.get('own')));
  await t.cloud.teacherLoadAll();
  await t.move('own',false);
  assert.equal(f.rows.get('own').world.gameName,old.world.gameName);
});
