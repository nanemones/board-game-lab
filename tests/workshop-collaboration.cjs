// node --test tests/workshop-collaboration.cjs — fictional classroom, no network.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');
const src = file => fs.readFileSync(__dirname + '/../workshop/' + file, 'utf8');
const auth = (code, className = '練習班') => ({ className, code, pin: 'sample' });
function fixture() {
  const roster = ['松鼠','青蛙','白鷺','黑熊'].map((displayName,i) => ({...auth('T'+(i+1)),displayName}));
  roster.push({...auth('T2','隔壁班'), displayName:'灰兔'});
  const ctx = vm.createContext({Utilities:{getUuid:require('node:crypto').randomUUID}});
  ctx.window = ctx;
  for (const f of ['js/data-bundle.js','js/store.js','gas-code.txt']) vm.runInContext(src(f),ctx);
  const rows = new Map();
  function save(p) { rows.set(p.id, structuredClone(p)); return p.updatedAt; }
  for (const [id,i,title] of [['main',0,'森林散步'],['own',0,'松鼠日記'],['private',1,'水池探險']]) {
    const r = roster[i];
    const p = ctx.WorkshopStore.buildBlankProject(r.code, r.displayName, 'A',r.className);
    p.id = id;
    p.world.gameName = title;
    p.currentStep = 2;
    save(p);
  }
  Object.assign(ctx, {
    readRoster:()=>roster, readConfigMap:()=>({teacherPin:'teach'}),ensureAllSheets:()=>{},
    readAllProjectsRaw:()=>structuredClone([...rows.values()]),storedProject:id=>structuredClone(rows.get(id)),
    upsertProjectRow:save, deleteProjectRow:id=>rows.delete(id), jsonOut:r=>r,
    SpreadsheetApp:{flush:()=>{}}, LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})}
  });
  const post = (action, data) => JSON.parse(JSON.stringify(ctx.doPost({postData:{contents:JSON.stringify({...data,action})}})));
  const set = (memberCodes=['T2','T3'], options={}) => post('teacherSetCollaborators', {
    teacherPin:'teach',projectId:'main',rev:rows.get('main').team?.rev || '',updatedAt:rows.get('main').updatedAt,memberCodes,...options
  });
  const login = (code,cls) => post('studentLogin',auth(code,cls)).projects;
  return {ctx,rows,post,set,login};
}
module.exports = fixture;
if (require.main === module) {
  test('only the teacher can share a specific work with multiple distinct classmates',()=>{
    const {rows,set,login,post} = fixture();
    assert.equal(set(['T2'],{teacherPin:'sample'}).ok,false);
    for(const codes of [['T2','t2'],['T1'],['unknown']]) assert.equal(set(codes).ok,false);
    const p = set(['T2','T3','T4']).project;
    assert.equal(p.team.members.length,3);
    assert.deepEqual(Object.keys(p.team.members[0]).sort(), ['code','displayName']);
    assert.deepEqual(login('T2').map(x=>x.id),['main','private']);
    assert.deepEqual(login('T3').map(x=>x.id),['main']);
    assert.equal(login('T2','隔壁班').length,0);
    assert.equal(rows.get('own').team,undefined);
    assert.ok(!JSON.stringify(post('getPublicBootstrap',{})).includes('松鼠'));
  });
  test('edits preserve owner, membership and review. Stale teacher and student drafts are rejected',()=>{
    const {rows,set,post} = fixture();
    const p = set().project;
    const update = structuredClone(p);
    update.world.gameName = '溪流';
    update.team.members = [];
    update.studentCode = 'T2';
    update.status = 'approved';
    update.teacherReview = {status:'approved'};
    const result = post('saveStudentProject',{...auth('T2'),project:update});
    assert.equal(result.ok,true);
    const stored = rows.get('main');
    assert.equal(stored.studentCode,'T1');
    assert.equal(stored.designerName,'松鼠');
    assert.equal(stored.team.members.length,2);
    assert.equal(stored.status,'draft');
    assert.equal(post('saveStudentProject',{...auth('T3'),project:p}).conflict,true);
    assert.equal(post('teacherSaveProject',{teacherPin:'teach',project:p}).conflict,true);
    assert.equal(set([], {rev:p.team.rev}).conflict,true);
    assert.equal(rows.get('main').world.gameName,'溪流');
  });
  test('no deletion, forged ownership, other-class access or unauthorized art access',()=>{
    const {rows,set,post} = fixture();
    const project = set().project;
    for (const c of ['T1','T2','T4']) assert.equal(post('deleteStudentProject',{...auth(c),projectId:'main'}).ok,false);
    for (const a of [auth('T4'),auth('T2','隔壁班')]) {
      const req = {auth:a,projectId:'main',assetId:'cover',rev:project.team.rev};
      assert.match(post('getArt',req).error,/無法讀取/);
      assert.match(post('uploadArt',req).error,/共作權限/);
      assert.equal(post('saveStudentProject',{...a,project:{...project,studentCode:a.code}}).ok,false);
    }
    assert.equal(post('uploadArt',{auth:auth('T2'),projectId:'main',assetId:'cover',rev:'old'}).conflict,true);
    assert.equal(rows.size,3);
  });
  test('revocation is immediate and ending a group retains the original work and other drafts',()=>{
    const {set,post,rows,login} = fixture();
    const personal = structuredClone(rows.get('main'));
    const p = set().project;
    assert.equal(set(['T3']).ok,true);
    assert.deepEqual(login('T2').map(x=>x.id),['private']);
    assert.equal(post('saveStudentProject',{...auth('T2'),project:p}).ok,false);
    assert.equal(set([]).ok,true);
    assert.equal(login('T3').length,0);
    assert.equal(login('T1').length,2);
    assert.equal(post('saveStudentProject',{...auth('T1'),project:personal}).conflict,true);
    assert.deepEqual(rows.get('main').world,personal.world);
  });
  test('a collaborator can upload and read artwork, previous revisions cannot replace it',()=>{
    const {set,post,rows,ctx} = fixture();
    const project = set().project;
    const index = [];
    ctx.getOrCreateRootDriveFolder=()=>({getFoldersByName:()=>({hasNext:()=>false}),createFolder:()=>({})});
    ctx.saveDataUrlToDrive=(_,name)=>name;
    ctx.readDriveFileAsDataUrl=id=>'mock-'+id;
    ctx.ensureSheet=()=>({getLastRow:()=>1+index.length,appendRow:row=>index.push(row),getRange:()=>({getValues:()=>index})});
    const req = {auth:auth('T2'),projectId:'main',assetId:'cover',rev:project.team.rev,
      originalDataUrl:'orig',editedDataUrl:'edit',assetMeta:{thumbDataUrl:'thumb'}};
    const result=post('uploadArt',req);
    assert.equal(result.ok,true);
    assert.notEqual(result.rev,req.rev);
    assert.equal(post('uploadArt',req).conflict,true);
    assert.equal(index.length,1);
    assert.equal(rows.get('main').artAssets.cover.thumbDataUrl,'thumb');
    assert.equal(post('getArt',{...req,auth:auth('T3')}).editedDataUrl,'mock-'+result.editedFileId);
    set(['T2']);
    assert.equal(post('getArt',{...req,auth:auth('T3')}).ok,false);
  });
  test('inline and Drive-backed rows are read by id, malformed records fail closed',()=>{
    const context = vm.createContext({});
    vm.runInContext(src('gas-code.txt'),context);
    const values=['{"id":"a"}','DRIVE_JSON:file','{'];
    context.ensureSheet=()=>({getLastRow:()=>4,getRange:r=>({getValues:()=>[['a'],['b'],['c']],getValue:()=>values[r-2]})});
    context.DriveApp={getFileById:id=>({getBlob:()=>({getDataAsString:()=>id==='file'?'{"id":"b"}':''})})};
    assert.equal(context.storedProject('a').id,'a');
    assert.equal(context.storedProject('b').id,'b');
    assert.throws(()=>context.storedProject('c'));
    assert.equal(context.storedProject('d'),null);
  });
}
