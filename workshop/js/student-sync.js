'use strict';
// One active student view per tab. Synchronize without interrupting typing.
(function () {
  const Cloud = window.CloudSync, Store = window.WorkshopStore;
  const fieldNames = {
    tileTransparency:'板塊透明度', gridLineTransparency:'棋盤格線透明度',
    gameName:'桌遊名稱', ecoConnection:'生態連結', playerGoal:'遊戲目標', tagline:'封面標語',
    themeCustom:'自訂場景', ecoTopicCustom:'自訂議題', theme:'主題場景', ecoTopic:'生態議題',
    place:'故事地點', event:'故事事件', role:'故事角色', action:'故事任務',
    diffFromTemplate:'與模板的差別', rulesChanged:'修改的規則', whyChanged:'修改原因', ecoConcept:'生態概念',
    'custom-rule-notes':'自訂規則', 'a-camp-blue-name':'藍方名稱', 'a-camp-orange-name':'橘方名稱',
    'pt-tester':'試玩同學', 'pt-mins':'試玩時間', 'pt-suggest':'試玩建議', 'pt-reflect':'試玩修正',
    'pt-s1':'規則清楚度', 'pt-s2':'趣味性', 'pt-s3':'公平性', 'pt-s4':'重玩意願',
    'bd-tiles-input':'棋盤格數','bd-cm-w':'棋盤寬度','bd-cm-h':'棋盤高度',
    's8-sheet':'紙張大小','s8-bleed':'出血', name:'名稱', species:'種類', reason:'理由',
    skillName:'技能名稱', ecoNote:'生態特性', ability:'能力', effectType:'效果類型', story:'故事',
    effectText:'遊戲效果', ecoMeaning:'生態意義', attr:'屬性', category:'類別', habitat:'棲地',
    resolveCost:'解除資源數', immediateEffect:'立即效果', leader:'首領', attack:'攻擊', defense:'防禦',
    speed:'速度', atk:'攻擊', def:'防禦', spd:'速度', hp:'體力', direction:'移動方向',
    blue:'藍方棋片',orange:'橘方棋片',cols:'棋盤欄數',rows:'棋盤列數',tiles:'棋盤格數',
    preset:'棋盤格數',size:'棋盤大小',mode:'陣營模式',template:'遊戲模板'
  };
  const groups = { pa:'棋子', ev:'事件卡', cc:'戰鬥卡', dc:'生物卡', er:'救援角色', ec:'危機卡' };
  const label = key => {
    const [kind, index, field] = key.split(':');
    if (groups[kind]) return groups[kind] + ' ' + (Number(index)+1) + ' · ' + (fieldNames[field] || '設定');
    if (kind === 'cell') return '棋盤第 ' + (Number(index)+1) + ' 列、第 ' + (Number(field)+1) + ' 格';
    if (kind === 'tile') return '地圖第 ' + (Number(index)+1) + ' 格';
    if (kind === 'art') return '手繪圖 ' + index;
    if (kind === 'rule') return '規則 ' + index;
    return fieldNames[key] || '編輯欄位';
  };

  // Keys come exclusively from control identifiers and indices, never values,
  // labels authored by children, the clipboard or uploaded files.
  function keyFor(el) {
    const d = el.dataset;
    if (el.id==='tile-value') return 'tileTransparency';
    if (el.id==='grid-value') return 'gridLineTransparency';
    if (d.wField || d.story || d.feat || d.wPill) return d.wField || d.story || d.feat || d.wPill;
    if (d.qid) return 'rule:' + d.qid;
    if (d.terrR != null) return 'cell:' + d.terrR + ':' + d.terrC;
    if (d.mapIdx != null) return 'tile:' + d.mapIdx;
    if (d.artSlot) return 'art:' + d.artSlot;
    if (d.pickTpl) return 'template';
    if (d.paLeader != null) return 'pa:' + d.paLeader + ':leader';
    if (d.dirIdx != null) return 'pa:' + d.dirIdx + ':direction';
    if (d.campAdj) return 'pa:' + d.pieceIndex + ':' + d.campAdj;
    if (d.statI != null || d.statRangeI != null) return 'cc:' + (d.statI ?? d.statRangeI) + ':' + (d.statK || d.statRangeK);
    for (const prefix of Object.keys(groups)) {
      const i = d[prefix+'I'] ?? d[prefix+'Idx'];
      if (i != null) return prefix + ':' + i + ':' + d[prefix+'F'];
    }
    if (d.bdAdj) return d.bdAdj;
    if (d.bdPresetA || d.bdPresetB) return 'preset';
    if (d.bdSize) return 'size';
    if (el.id.startsWith('a-mode-')) return 'mode';
    return Object.prototype.hasOwnProperty.call(fieldNames, el.id) ? el.id : '';
  }

  let composing=false;
  document.addEventListener('compositionstart',()=>{composing=true;});
  document.addEventListener('compositionend',()=>{composing=false;});
  let active = null, timer = 0, expiry = 0, lastRequest = 0;
  let position = '', pulse = 0, checking = false, nextCheck = false, loading = false;
  let peers = [], notice = '', lastCheck = '', issue = '', paintKey = '';
  const currentProject = () => active?.id && Store.getProjectById(active.id);
  const isLive = () => active?.session.separateTeamUpdates && Store.shared(currentProject());
  const focusKey = () => active?.art ? 'art:' + active.art : position;

  function paintPeers() {
    const wrap = document.getElementById('team-peers');
    if (!wrap) return;
    const project = currentProject();
    const members = new Map();
    if (project?.team) {
      members.set(project.studentCode, project.designerName || project.studentCode);
      project.team.members.forEach(m => members.set(m.code,m.displayName || m.code));
    }
    const visible = peers.filter(p => p.until > Date.now() && members.has(p.code));
    clearTimeout(expiry);
    if (visible.length) expiry = setTimeout(paintPeers, Math.max(50,Math.min(...visible.map(p=>p.until))-Date.now()+10));
    const fingerprint = JSON.stringify([visible.map(p=>[p.code,p.key,p.step]),focusKey(),active.step,!!project?.team]);
    if (paintKey === fingerprint) return;
    paintKey = fingerprint;
    document.querySelectorAll('.peer-tag').forEach(node => node.remove());
    document.querySelectorAll('.peer-field').forEach(node => node.classList.remove('peer-field','peer-same'));
    const here = new Map();
    wrap.replaceChildren();
    visible.forEach(p => {
      const sameStep = p.step === active.step;
      const chip = document.createElement('span');
      const same = sameStep && p.key === focusKey();
      chip.className = 'peer-chip' + (same ? ' peer-overlap' : '');
      chip.textContent = members.get(p.code) + ' · 第 ' + p.step + ' 關／' + label(p.key) + (same ? ' · 正在同一格' : '');
      wrap.append(chip);
      if (sameStep) here.set(p.key,[...(here.get(p.key)||[]),members.get(p.code)]);
    });
    const marked = new Set();
    document.querySelectorAll('[data-work-key]').forEach(el => {
      const key = el.dataset.workKey;
      if (!here.has(key)) return;
      const target = el.dataset.qid ? el.closest('.q-block') : el;
      const same = key === focusKey();
      target.classList.add('peer-field');
      target.classList.toggle('peer-same', same);
      if (marked.has(key)) return;
      marked.add(key);
      const tag = document.createElement('span');
      tag.className = 'peer-tag' + (same ? ' peer-overlap' : '');
      tag.textContent = here.get(key).join('、') + (same ? ' 也在這一格，請先協調' : ' 正在編輯');
      // Do not insert siblings into a board grid or into select controls.
      if (target.closest('.tile-settings')) target.closest('.tile-settings').prepend(tag);
      else if (target.matches('input,select,textarea')) target.insertAdjacentElement('beforebegin',tag);
      else if (target.matches('.q-block,[data-art-slot]')) target.prepend(tag);
      else {
        const group = target.closest('.board-scroll,.q-block,.panel');
        if (group) { tag.textContent += ' · ' + label(key); group.prepend(tag); }
      }
    });
  }

  function patchFields(root) {
    const controls=new Map();
    root.querySelectorAll('input,textarea,select,button[data-terr-r],button[data-map-idx]').forEach(el=>{
      const key=keyFor(el);
      if (key) controls.set(key,el);
    });
    document.querySelectorAll('#wizard-step-body [data-work-key]').forEach(el=>{
      const other=controls.get(el.dataset.workKey);
      if (!other || other.tagName!==el.tagName) return;
      if (el.matches('[data-terr-r],[data-map-idx]')) {
        el.className=other.className;
        el.innerHTML=other.innerHTML;
      } else if (el.type==='checkbox') el.checked=other.checked;
      else if (el.value!==other.value) {
        const focused=el===document.activeElement;
        if (focused && (composing || el.type==='number')) return;
        const start=el.selectionStart, end=el.selectionEnd;
        const atEnd=start===el.value.length && start===end;
        el.value=other.value;
        if (focused && start!=null) el.setSelectionRange(atEnd ? el.value.length : start,atEnd ? el.value.length : end);
      }
    });
    paintKey='';
  }

  const sections={world:'故事設定',answers:'規則',components:'遊戲配件',versions:'版本紀錄',version:'版本',
    artAssets:'手繪圖',printOptions:'印製設定',customRuleNotes:'自訂規則',componentBackups:'模板備份',
    templateId:'遊戲模板',pieces:'棋子',cards:'卡片',events:'事件卡',crises:'危機卡',roles:'救援角色',
    campNames:'陣營名稱',campRosters:'陣營棋片',mapTiles:'地圖格',terrainCells:'特殊地形',dirs:'移動方向'};
  function paintChoices(list) {
    const div=document.getElementById('sync-choices');
    if (!div) return;
    const project=currentProject();
    const key=JSON.stringify(list);
    if (div.__key===key) return;
    div.__key=key;
    div.replaceChildren();
    list.forEach((choice,index)=>{
      const {path,mine,theirs}=choice;
      const name=path.map(k=>typeof k==='number' ? '第 '+(k+1)+' 個' : sections[k] || fieldNames[k] || k).join('／');
      const entry=document.createElement('div');
      entry.className='sync-choice';
      const title=document.createElement('strong');
      title.textContent=name+' 有兩種改法，請一起選一個。其他欄位可以繼續寫。';
      entry.append(title);
      for (const local of [true,false]) {
        const v=local ? mine : theirs;
        const row=document.createElement('div');
        const text=document.createElement('span');
        const pretty = ['tileTransparency','gridLineTransparency'].includes(path[1]) ? (v==null?'預設':v+'%') : path[0]==='answers' && path.length===2 ?
          window.RulesEngine.getOption(window.RulesEngine.getTemplate(project.templateId),path[1],v)?.label : null;
        text.textContent=pretty || (typeof v==='object' && v!==null ?
          (v.fileName || (Array.isArray(v) ? v.map(x=>x?.name||x?.label||x?.version||(typeof x==='string'?x:'配件')).join('、') : '一組設定')) :
          (v==null || v==='' ? '空白' : v==='safe_zone' ? '安全區' : String(v)));
        const button=document.createElement('button');
        button.type='button';
        button.className='btn-sm';
        button.textContent=local ? '採用我的' : '採用組員的';
        button.onclick=()=>Cloud.resolveChoice(active.session,project.id,index,choice,local);
        row.append(button,text);
        entry.append(row);
      }
      div.append(entry);
    });
  }

  function paint() {
    const line = document.getElementById('sync-line');
    if (!active || !line) return;
    const st = Cloud.getStatus();
    const list = active.id ? Cloud.choices(active.id) : [];
    paintChoices(list);
    const warning = notice || issue || (list.length ? '有 '+list.length+' 處需要一起選擇，兩個版本都已保留。' : '');
    const busy = st.state === 'syncing';
    const bad = st.state === 'offline' || st.state === 'error';
    const project = currentProject();
    const shared = Store.shared(project);
    const header = document.getElementById('sync-authors');
    header.textContent = shared ? '共同創作 · ' + (1 + project.team.members.length) + ' 人 ｜ ' + Store.designers(project) : '雲端同步';
    const message = loading ? '正在載入最新版…' : busy ? st.message : warning || (bad ? st.message :
      (st.state === 'synced' ? st.message : '等待連線') + (lastCheck ? '　·　' + lastCheck + ' 已檢查' : ''));
    if (line.textContent !== message) line.textContent = message;
    line.closest('.sync-panel').dataset.tone = warning || bad ? 'warn' : busy || loading ? 'busy' : 'ok';
    const note = document.getElementById('sync-hint');
    note.textContent = shared ? (active.session.separateTeamUpdates ?
      '不同格會自動同步。藍框是組員正在寫的地方，橘框表示你們在同一格。' :
      '不同格會自動同步。老師更新雲端程式至 1.2 後，就能看見組員正在寫哪一格。') : '';
    const badge = document.getElementById('sync-alert');
    if (badge) {
      badge.hidden = !warning;
      badge.textContent = list.length ? '選擇同格版本' : notice ? '查看共作更新' : '查看連線提醒';
    }
    paintPeers();
  }

  function schedule(delay) {
    clearTimeout(timer);
    if (!active || loading || document.hidden) return;
    timer = setTimeout(check, Math.max(delay, lastRequest + 2500 - Date.now()));
  }
  function compare(teams) {
    const local = Store.listProjectsForSession(active.session).filter(p => p.team);
    const cloud = new Map(teams.map(t => [t.id, t]));
    if (active.id && !local.some(p=>p.id===active.id && !cloud.has(p.id))) return '';
    const changed = local.find(p => cloud.get(p.id)?.rev !== p.team.rev && cloud.has(p.id));
    const removed = local.find(p => !cloud.has(p.id));
    if (removed) return '共作權限已變更，請保留本機修改並載入最新版。';
    if (changed) return '「' + (changed.world?.gameName || '未命名') + '」已有新版。先備份未同步修改，再載入最新版。';
    if (local.length !== teams.length || local.some(p => (p.team.membersRev || '') !== cloud.get(p.id).membersRev))
      return '老師已調整共作名單，請載入最新版。';
    return '';
  }

  async function check() {
    if (!active || loading || document.hidden) return;
    if (checking) { nextCheck = true; return; }
    const snapshot = active;
    const key = focusKey();
    const focus = key && isLive() ? { key, step: active.step } : null;
    checking = true;
    lastRequest = Date.now();
    try {
      if (!navigator.onLine) throw new Error();
      const result = await Cloud.checkStudent(snapshot.session,snapshot.id,focus);
      if (snapshot !== active || loading || document.hidden) return;
      if (Array.isArray(result.fields)) peers = result.fields.map(p => ({...p,until:lastRequest+p.ttl}));
      if (result.skipped) return;
      if (!result.ok && result.needsRelogin) {
        issue = '請先備份尚未同步的作品，再重新登入。';
        peers = [];
      } else {
        if (!result.ok || !Array.isArray(result.teams)) throw new Error();
        issue = '';
        notice = compare(result.teams);
        lastCheck = new Date().toLocaleTimeString('zh-TW',{hour12:false});
      }
    } catch (_) {
      if (snapshot === active) { issue = '暫時無法檢查更新，連線後會再試。'; peers = []; }
    } finally {
      checking = false;
      if (active && !document.hidden) {
        paint();
        schedule(nextCheck ? 300 : isLive() ? 4500 : Store.shared(currentProject()) ? 12000 : active.session.separateTeamUpdates ? 18000 : 45000);
      }
      nextCheck = false;
    }
  }

  function mark(key, transient = false) {
    if (!active?.id || !active.session.separateTeamUpdates) return;
    clearTimeout(pulse);
    pulse = transient ? setTimeout(() => mark(''), 15000) : 0;
    if (key === position) return;
    position = key;
    paintPeers();
    schedule(450);
  }
  function leave() {
    if (active?.id && isLive()) Cloud.checkStudent(active.session, active.id, null, true).catch(()=>{});
    clearTimeout(timer);
    clearTimeout(pulse);
    clearTimeout(expiry);
    position = '';
    peers = [];
    paintKey = '';
  }
  function mount(state) {
    const panel = document.getElementById('student-sync');
    const id = state.view === 'wizard' ? state.projectId : null;
    const same = active && state.session === active.session && id === active.id && panel;
    if (!same) {
      leave();
      active = null;
      notice = issue = lastCheck = '';
      if (!panel) return;
      active = { session:state.session, id };
    }
    const moved = active.step !== state.step || active.art !== state.editingArtId;
    active.step = state.step;
    active.art = state.editingArtId;
    if (moved || (!pulse && position)) { clearTimeout(pulse); position = ''; pulse = 0; }
    paintKey = '';
    document.querySelectorAll('#wizard-step-body :is(input,textarea,select,button,[data-art-slot])').forEach(el=>{
      const key = keyFor(el);
      if (key) el.dataset.workKey = key;
    });
    paint();
    if (!same || moved) schedule(Store.shared(currentProject()) ? 500 : state.session.separateTeamUpdates ? 8000 : 30000);
  }
  function panel(session) {
    if (session?.role !== 'student' || !Cloud?.isConfigured()) return '';
    return `<section id="student-sync" class="sync-panel" aria-label="共作與同步狀態">
      <div class="sync-summary"><div><strong id="sync-authors">雲端同步</strong>
        <div id="sync-line" role="status"></div></div><button type="button" id="team-refresh">載入最新版</button></div>
      <div id="sync-choices"></div><div id="team-peers" aria-live="polite"></div><div id="sync-hint"></div></section>`;
  }
  document.addEventListener('focusin',e=>{
    const el = e.target.closest('[data-work-key]');
    mark(el?.dataset.workKey || '', el?.matches('button,[data-art-slot]'));
  });
  document.addEventListener('focusout',e=>{
    if (e.target.isConnected) mark('');
  });
  document.addEventListener('click',e=>{
    const el=e.target.closest('button[data-work-key],[data-art-slot]');
    if (!el || !active?.id) return;
    // Button actions rebuild the wizard synchronously. The old button blurs
    // during removal, so mark the same logical cell after the redraw.
    const view = active, step = active.step, key = el.dataset.workKey;
    setTimeout(() => {
      if (view === active && step === active.step && !document.hidden && !loading) mark(key,true);
    },0);
  },true);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) { leave(); paintPeers(); }
    else if (active) { mark(document.activeElement?.dataset.workKey || ''); schedule(200); }
  });
  window.addEventListener('pagehide',leave);
  window.addEventListener('online',()=>schedule(300));
  window.addEventListener('offline',()=>{ if (active) { issue='目前離線，請先保留本機備份。'; peers=[]; paint(); } });
  Cloud?.onStatusChange(paint);
  window.StudentSync = {
    mount, panel, leave, check, patchFields,
    warn(message) { issue=message; paint(); },
    setLoading(value) {
      loading = value;
      if (loading) leave();
      else if (active) schedule(500);
      paint();
    }
  };
})();
