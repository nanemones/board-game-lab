'use strict';
/**
 * app.js — 我的第一款桌遊：小小桌遊設計師出版計畫（115冬紅心皇后生態好好玩）
 * 主介面控制器：首頁、學生登入與作品空間、五種模板體驗、八關逐步精靈設計器、
 * 視覺化配件編輯器、動態試玩與版本管理、手繪素材管理裁切、成品預覽與出版輸出。
 */
(function () {
  const DATA = window.WORKSHOP_DATA;
  const Store = window.WorkshopStore;
  const Rules = window.RulesEngine;
  const Budget = window.BudgetEngine;
  const Play = window.PlaytestEngine;
  const Art = window.ArtManager;
  const Exporter = window.PrintExporter;
  const Cloud = window.CloudSync;

  const state = {
    view: 'home', // home | login | my_projects | templates | wizard | teacher
    session: Store.getSession(),
    projectId: null,
    step: 1,
    playSession: null,
    tplPreview: { tid: null, tab: 'rules', playSession: null },
    impactAlert: [],
    editingArtId: null,
    editingArtParams: null,
    previewArtId: null,
    previewArtShowOriginal: false,
    printSheet: 'A4',
    printBleed: 3,
    saveStatus: '已就緒'
  };

  const DIR_SYMS = {
    NW: '↖', N: '↑', NE: '↗', W: '←', C: '★', E: '→', SW: '↙', S: '↓', SE: '↘',
    N2: '↑↑', S2: '↓↓', W2: '←←', E2: '→→'
  };

  function renderPieceDirDots(dirs) {
    const active = dirs || [];
    const baseDirs = ['NW', 'N', 'NE', 'W', 'E', 'SW', 'S', 'SE'];
    const mapped = new Set();
    const twoStepOn = new Set();
    active.forEach(d => {
      if (d === 'N2') { mapped.add('N'); twoStepOn.add('N'); }
      else if (d === 'S2') { mapped.add('S'); twoStepOn.add('S'); }
      else if (d === 'W2') { mapped.add('W'); twoStepOn.add('W'); }
      else if (d === 'E2') { mapped.add('E'); twoStepOn.add('E'); }
      else if (baseDirs.includes(d)) mapped.add(d);
    });
    return baseDirs.filter(d => mapped.has(d)).map(d => {
      const is2 = twoStepOn.has(d);
      const sym = is2 ? (DIR_SYMS[d + '2'] || DIR_SYMS[d]) : DIR_SYMS[d];
      return `<span class="piece-dir-dot d-${d} ${is2 ? 'is-2step' : ''}" aria-hidden="true">${sym}</span>`;
    }).join('');
  }

  function renderMiniDirGrid(dirs) {
    const set = new Set(dirs || []);
    const cells = ['NW', 'N', 'NE', 'W', 'C', 'E', 'SW', 'S', 'SE'];
    return `<div class="mini-dir-grid">${cells.map(k => {
      if (k === 'C') return '<span class="mini-dir-cell mid">★</span>';
      if (set.has(k + '2')) return `<span class="mini-dir-cell on-2step" title="可走2格">${DIR_SYMS[k]}2</span>`;
      if (set.has(k)) return `<span class="mini-dir-cell on">${DIR_SYMS[k]}</span>`;
      return '<span class="mini-dir-cell">·</span>';
    }).join('')}</div>`;
  }

  function formatDirsArrows(dirs) {
    if (!dirs || !dirs.length) return '尚未設定';
    return dirs.map(d => DIR_SYMS[d] || d).join(' ');
  }

  function buildBaseTemplateProject(tid) {
    const tpl = Rules.getTemplate(tid);
    const answers = {};
    tpl.questions.forEach(q => { answers[q.id] = Store.deepClone(q.defaultValue); });
    return {
      id: `base-preview-${tpl.id}`,
      isDemo: true,
      templateId: tpl.id,
      world: { gameName: `${tpl.name}（基礎試玩版）` },
      answers,
      components: Store.deepClone(tpl.defaultComponents)
    };
  }

  function openTemplatePreview(tid, tab) {
    const needResetPlay = state.tplPreview.tid !== tid || !state.tplPreview.playSession;
    state.tplPreview.tid = tid;
    state.tplPreview.tab = tab || 'rules';
    if (needResetPlay || tab === 'play') {
      state.tplPreview.playSession = Play.createSession(buildBaseTemplateProject(tid));
    }
  }

  function renderTemplatePreviewPanel(opts) {
    const tid = state.tplPreview.tid;
    if (!tid) return '';
    const tpl = Rules.getTemplate(tid);
    const tab = state.tplPreview.tab || 'rules';
    const bg = tpl.baseGame;
    const isCurrent = opts.currentTemplateId === tid;

    let defaultItemsHtml = '';
    if (tpl.id === 'A') {
      defaultItemsHtml = (tpl.defaultComponents.pieces || []).slice(0, 4).map(p =>
        `<span class="badge badge-info" style="margin:3px;">${p.isLeader ? '👑' : '♟️'} ${esc(p.name)}（${esc(p.roleType)}：${esc(formatDirsArrows(p.dirs))}）</span>`
      ).join('');
    } else if (tpl.id === 'B') {
      defaultItemsHtml = (tpl.defaultComponents.events || []).slice(0, 6).map(ev =>
        `<span class="badge badge-info" style="margin:3px;">🎴 ${esc(ev.name)}（${esc(ev.effectText)}）</span>`
      ).join('');
    } else if (tpl.id === 'C') {
      defaultItemsHtml = (tpl.defaultComponents.cards || []).slice(0, 3).map(c =>
        `<span class="badge badge-info" style="margin:3px;">⚔️ ${esc(c.name)}（攻${c.atk}/防${c.def}/速${c.spd}）</span>`
      ).join('');
    } else if (tpl.id === 'D') {
      defaultItemsHtml = (tpl.defaultComponents.cards || []).slice(0, 6).map(c =>
        `<span class="badge badge-info" style="margin:3px;">🌿 ${esc(c.name)}（${esc(c.category)}）</span>`
      ).join('');
    } else if (tpl.id === 'E') {
      defaultItemsHtml = (tpl.defaultComponents.roles || []).map(r =>
        `<span class="badge badge-info" style="margin:3px;">🛡️ ${esc(r.name)}：${esc(r.ability)}</span>`
      ).join('');
    }

    let bodyHtml = '';
    if (tab === 'rules') {
      bodyHtml = `
        <div class="alert alert-info" style="margin-bottom:0.8rem;">
          <strong>🎯 基本玩法一句話：</strong>${esc(bg.summary)}<br>
          <span>👥 人數：${esc(tpl.players)} ｜ ⏱️ 時間：${esc(tpl.duration)} ｜ 🧩 核心機制：${esc(tpl.coreMechanics.join('・'))}</span>
        </div>
        <div class="grid-2">
          <div class="q-block" style="margin-bottom:0;">
            <h4>📦 一、遊戲準備方式</h4>
            <ol style="margin:0.3rem 0 0;padding-left:1.3rem;font-size:0.92rem;">
              ${bg.setupSteps.map(s => `<li style="margin-bottom:4px;">${esc(s)}</li>`).join('')}
            </ol>
          </div>
          <div class="q-block" style="margin-bottom:0;">
            <h4>🔄 二、輪到你時怎麼玩？</h4>
            <ol style="margin:0.3rem 0 0;padding-left:1.3rem;font-size:0.92rem;">
              ${bg.turnFlow.map(s => `<li style="margin-bottom:4px;white-space:pre-line;">${esc(s)}</li>`).join('')}
            </ol>
          </div>
        </div>
        <div class="q-block" style="margin-top:0.75rem;margin-bottom:0.75rem;">
          <h4>🏁 三、勝負與特殊狀況</h4>
          <p style="font-size:0.9rem;margin:0.2rem 0;">• <strong>結束條件：</strong>${esc(bg.specialEndRules.roundLimit)}</p>
          <p style="font-size:0.9rem;margin:0.2rem 0;">• <strong>卡住處理：</strong>${esc(bg.specialEndRules.noLegalMove)}</p>
          <div style="margin-top:0.5rem;"><strong>🃏 預設基本角色／卡片預覽：</strong><div style="margin-top:4px;">${defaultItemsHtml}</div></div>
        </div>
        <div style="display:flex;gap:0.6rem;flex-wrap:wrap;">
          <button type="button" class="btn-gold" data-preview-tab="play">🎮 規則看懂了！點我立刻試玩基本版 →</button>
          ${opts.selectBtnHtml || ''}
        </div>`;
    } else {
      if (!state.tplPreview.playSession) {
        state.tplPreview.playSession = Play.createSession(buildBaseTemplateProject(tid));
      }
      bodyHtml = `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.6rem;">
          <span style="font-size:0.9rem;color:var(--muted);">🎮 直接點選下方操作，搶先體驗「<strong>${esc(tpl.name)}</strong>」的基本玩法（不會影響你已儲存的作品）！</span>
          <div style="display:flex;gap:0.4rem;">
            <button type="button" class="btn-sm" id="tpl-preview-reset">🔄 重新開局</button>
            <button type="button" class="btn-sm" data-preview-tab="rules">📖 回去看基本規則</button>
          </div>
        </div>
        <div id="tpl-preview-play-stage">${Play.renderHtml(state.tplPreview.playSession)}</div>
        <div style="margin-top:0.8rem;display:flex;gap:0.6rem;flex-wrap:wrap;">
          ${opts.selectBtnHtml || ''}
        </div>`;
    }

    return `
      <div class="panel panel-tint" id="tpl-preview-panel" style="border:2.5px solid var(--teal);margin-top:1rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
          <div>
            <span class="badge badge-ok">基本模板搶先看</span>
            <h3 style="margin:0.2rem 0 0;">${tpl.icon} 模板 ${tpl.id}：${esc(tpl.name)} ${isCurrent ? '<span class="badge badge-ok">目前選中</span>' : ''}</h3>
          </div>
          <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
            <button type="button" class="btn-sm ${tab === 'rules' ? 'btn-primary' : ''}" data-preview-tab="rules">📖 看基本規則</button>
            <button type="button" class="btn-sm ${tab === 'play' ? 'btn-primary' : ''}" data-preview-tab="play">🎮 試玩基本版</button>
            <button type="button" class="btn-sm" id="tpl-preview-close">✕ 收合預覽</button>
          </div>
        </div>
        ${bodyHtml}
      </div>`;
  }

  function bindTemplatePreviewEvents(root, onConfirmSelect) {
    root.querySelectorAll('[data-preview-tab]').forEach(btn => {
      btn.onclick = () => {
        openTemplatePreview(state.tplPreview.tid, btn.dataset.previewTab);
        render();
        setTimeout(() => document.getElementById('tpl-preview-panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 30);
      };
    });
    const closeBtn = root.querySelector('#tpl-preview-close');
    if (closeBtn) {
      closeBtn.onclick = () => { state.tplPreview.tid = null; state.tplPreview.playSession = null; render(); };
    }
    const resetBtn = root.querySelector('#tpl-preview-reset');
    if (resetBtn) {
      resetBtn.onclick = () => {
        state.tplPreview.playSession = Play.createSession(buildBaseTemplateProject(state.tplPreview.tid));
        render();
      };
    }
    const stage = root.querySelector('#tpl-preview-play-stage');
    if (stage) {
      stage.onclick = e => {
        const b = e.target.closest('[data-pt-act]');
        if (!b || b.disabled) return;
        Play.handleAction(state.tplPreview.playSession, b.dataset, () => {
          stage.innerHTML = Play.renderHtml(state.tplPreview.playSession);
        });
      };
    }
    const pickConfirm = root.querySelector('#tpl-preview-confirm-select');
    if (pickConfirm && onConfirmSelect) {
      pickConfirm.onclick = () => onConfirmSelect(state.tplPreview.tid);
    }
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function currentProject() {
    return state.projectId ? Store.getProjectById(state.projectId) : null;
  }

  function isReadOnly(proj) {
    if (!proj) return true;
    if (state.session?.role === 'teacher') return false;
    return !Store.canEdit(proj, state.session);
  }

  function autoSave(proj, msg) {
    if (!proj || isReadOnly(proj)) return;
    try {
      Store.upsertProject(proj, state.session);
      state.saveStatus = msg || `已存本機 ${new Date().toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
      if (Cloud && Cloud.isConfigured()) {
        Cloud.queueAndSaveProject(state.session, proj);
      }
      const el = document.getElementById('top-save-badge');
      if (el) el.textContent = (Cloud && Cloud.isConfigured() ? '☁️ ' : '💾 ') + state.saveStatus;
    } catch (err) {
      if (proj.team && Cloud?.isConfigured()) {
        try { Cloud.remember(state.session,proj); } catch (_) {}
        window.StudentSync?.warn('無法存檔，請先保留畫面。' + err.message);
      } else alert(err.message);
    }
  }

  function renderCloudPillHtml() {
    if (!Cloud) return '';
    const st = Cloud.getStatus();
    if (!st.configured) {
      return `<span class="save-badge" id="top-cloud-badge" style="background:rgba(255,255,255,0.14);color:#e6f2ed;" title="尚未串接 Google 試算表，目前僅儲存於此瀏覽器">💾 本機模式</span>`;
    }
    const icon = st.state === 'syncing' ? '🔄' : (st.state === 'error' || st.state === 'offline' ? '⚠️' : '☁️');
    const bg = st.state === 'error' || st.state === 'offline' ? 'rgba(255,213,128,0.28)' : 'rgba(130,235,190,0.25)';
    return `<span class="save-badge" id="top-cloud-badge" style="background:${bg};color:#fff;" title="${esc(st.message)}">${icon} ${esc(st.message)}</span>`;
  }

  function renderTopbar() {
    const sess = state.session;
    const topEl = document.getElementById('topbar-actions');
    if (!topEl) return;
    topEl.innerHTML = `
      ${renderCloudPillHtml()}
      ${sess?.role === 'student' && Cloud?.isConfigured() ? '<button type="button" class="btn-sm btn-gold" id="sync-alert" hidden>查看更新</button>' : ''}
      ${state.view === 'wizard' && !Cloud?.isConfigured() ? `<span class="save-badge" id="top-save-badge">💾 ${esc(state.saveStatus)}</span>` : ''}
      <button type="button" class="btn-sm" id="nav-home">首頁</button>
      <button type="button" class="btn-sm" id="nav-templates">五種模板</button>
      ${sess ? `
        <span class="user-pill">🪪 ${sess.role === 'student' && sess.className ? esc(sess.className) + '・' : ''}${esc(sess.displayName)} (${esc(sess.studentCode)})</span>
        ${sess.role === 'teacher' ? `<button type="button" class="btn-sm btn-gold" id="nav-teacher">🏫 教師後台</button>` : `<button type="button" class="btn-sm btn-gold" id="nav-my">📁 我的作品</button>`}
        <button type="button" class="btn-sm" id="nav-logout">登出</button>
      ` : `<button type="button" class="btn-sm btn-gold" id="nav-login">登入</button>`}`;

    const updateAlert = document.getElementById('sync-alert');
    if (updateAlert) updateAlert.onclick = () => document.getElementById('student-sync')?.scrollIntoView({block:'center'});
    document.getElementById('nav-home').onclick = () => go('home');
    document.getElementById('nav-templates').onclick = () => go('templates');
    if (document.getElementById('nav-my')) document.getElementById('nav-my').onclick = () => go('my_projects');
    if (document.getElementById('nav-teacher')) document.getElementById('nav-teacher').onclick = () => go('teacher');
    if (document.getElementById('nav-login')) document.getElementById('nav-login').onclick = () => go('login');
    if (document.getElementById('nav-logout')) {
      document.getElementById('nav-logout').onclick = async () => {
        window.StudentSync?.leave();
        if (Cloud?.isConfigured()) await Cloud.finishSaves(state.session);
        Store.setSession(null);
        if (Cloud) Cloud.setAuthSecret(null);
        state.session = null;
        state.projectId = null;
        go('home');
      };
    }
  }

  function go(view, opts) {
    returnStep=0; playNotes=null;
    state.view = view;
    if (opts && opts.projectId !== undefined) state.projectId = opts.projectId;
    if (opts && opts.step) state.step = opts.step;
    state.impactAlert = [];
    if (view !== 'wizard') {
      state.editingArtId = null;
      state.previewArtId = null;
      state.previewArtShowOriginal = false;
    }
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function render() {
    renderTopbar();
    const root = document.getElementById('app-root');
    if (state.view === 'home') renderHome(root);
    else if (state.view === 'login') renderLogin(root);
    else if (state.view === 'my_projects') renderMyProjects(root);
    else if (state.view === 'templates') renderTemplatesGallery(root);
    else if (state.view === 'teacher') {
      if (state.session?.role !== 'teacher') { go('login'); return; }
      window.TeacherPanel.render(root, state.session, () => go('home'));
    } else if (state.view === 'wizard') renderWizard(root);
    window.StudentSync?.mount(state);
  }

  // ========================================================
  // 1. 首頁 (Section 十五)
  // ========================================================
  function renderHome(root) {
    const c = DATA.common.course;
    root.innerHTML = `
      <section class="hero">
        <div class="hero-copy">
          <div class="eyebrow">生態桌遊創作工坊</div>
          <h1>${esc(c.projectTitle)}${c.projectSubtitle ? '：' + esc(c.projectSubtitle) : ''}</h1>
          <p class="hero-sub">選一種玩法，設計你的生態世界。<br>和同學試玩、親手畫插畫，把桌遊印出來帶回家！</p>
        </div>
      </section>

      <div class="home-entries">
        <button type="button" class="entry-card" id="entry-start">
          <span class="entry-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m15 5 4 4M4 20l5-1L21 7a2.8 2.8 0 0 0-4-4L5 15Z M5 15l4 4M13 20h8"/></svg></span>
          <span class="entry-title">開始設計我的桌遊</span>
          <span class="entry-desc">用學生代號登入，選擇模板，開始八個創作關卡。</span>
        </button>
        <button type="button" class="entry-card" id="entry-continue">
          <span class="entry-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 18V6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v2M3 18l2.6-7a1.5 1.5 0 0 1 1.5-1H21a1.3 1.3 0 0 1 1.2 1.7L20 18.5A2 2 0 0 1 18 20H5a2 2 0 0 1-2-2Z"/></svg></span>
          <span class="entry-title">繼續上次的設計</span>
          <span class="entry-desc">打開已儲存的草稿、匯入備份，或下載個人學習單。</span>
        </button>
        <button type="button" class="entry-card" id="entry-templates">
          <span class="entry-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="4"/><path stroke-width="3" d="M8 8h0m8 0h0m-4 4h0m-4 4h0m8 0h0"/></svg></span>
          <span class="entry-title">體驗五種桌遊模板</span>
          <span class="entry-desc">先看規則、試玩示範作品，再挑出最喜歡的玩法。</span>
        </button>
        <button type="button" class="entry-card" id="entry-teacher">
          <span class="entry-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m2 9 10-5 10 5-10 5L2 9Zm4 2v6q6 5 12 0v-6m4-2v7"/></svg></span>
          <span class="entry-title">教師管理後台</span>
          <span class="entry-desc">查看全班進度、審核作品、管理預算與批次送印。</span>
        </button>
      </div>

      <section class="home-guide">
        <h2>從設計到出版</h2>
        <ol class="grid-4">
          <li><strong>選模板，定規則</strong>60% 基礎玩法、30% 引導選擇、10% 自由創作。</li>
          <li><strong>做原型，找同學試玩</strong>用紙本或網頁試玩，聽聽同學的建議再修改。</li>
          <li><strong>親手畫插畫</strong>角色、地圖和封面都由你親手畫，保留自己的風格。</li>
          <li><strong>印出你的桌遊</strong>檢查排版和費用，把每套預算控制在 300 元以內。</li>
        </ol>
      </section>

      <div class="panel panel-tint">
        <h2>課堂資源</h2>
        <p>網頁題號（W01–W06、A01–E07）和 A4 學習單（WS01–WS10）相同，沒電或斷網時可以接著在紙上設計。</p>
        <div class="resource-links">
          <a class="btn btn-sm" href="../">回桌遊機制研究所複習玩法</a>
          <a class="btn btn-sm btn-gold" href="./worksheets/">開啟或列印 A4 學習單</a>
          <button type="button" class="btn-sm" id="home-open-demos">試玩 5 份完整示範作品</button>
        </div>
      </div>`;

    document.getElementById('entry-start').onclick = () => state.session ? go('my_projects') : go('login');
    document.getElementById('entry-continue').onclick = () => state.session ? go('my_projects') : go('login');
    document.getElementById('entry-templates').onclick = () => go('templates');
    document.getElementById('home-open-demos').onclick = () => go('templates');
    document.getElementById('entry-teacher').onclick = () => state.session?.role === 'teacher' ? go('teacher') : go('login');
  }

  // ========================================================
  // 2. 學生與教師登入頁（選班別 → 輸入代號即時顯示姓名 → 輸入密碼）
  // ========================================================
  function renderLogin(root) {
    const settings = Store.loadTeacherSettings();
    const classes = settings.classes || ['生態選修A班'];
    const cloudOn = Cloud && Cloud.isConfigured();
    root.innerHTML = `
      ${cloudOn
        ? `<div class="alert alert-ok" style="margin-bottom:0.9rem;font-size:0.9rem;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;">
            <span>☁️ <strong>已連線學校雲端資料庫</strong>：全班班別與帳號已即時同步，登入後作品會自動雲端備份！</span>
            <button type="button" class="btn-sm" id="login-refresh-classes">🔄 重新整理班別</button>
          </div>`
        : `<div class="alert alert-info" style="margin-bottom:0.9rem;font-size:var(--detail);">
            💡 <strong>目前為單機本機模式</strong>（僅顯示此瀏覽器內的班別）。若老師希望跨瀏覽器與全班 iPad 都能看到最新班別與名單，請先登入教師後台 → <strong>「☁️ 雲端同步設定」</strong> 貼上 Google Apps Script 網址即可！
          </div>`}
      <div class="grid-2">
        <div class="panel">
          <span class="badge badge-ok">學生專用・依班別與代號登入</span>
          <h2>🪪 小小設計師登入</h2>
          <p style="color:var(--muted);font-size:0.92rem;">先選擇你的<strong>班別</strong>，再輸入老師發給你的<strong>學生代號</strong>，畫面上會立刻顯示你的名字讓你確認！</p>

          <div style="margin-bottom:0.7rem;">
            <label><strong>1. 我的班別：</strong></label>
            <select id="login-class">
              ${classes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
              ${classes.length > 1 ? '<option value="ALL">全部班別（不限）</option>' : ''}
            </select>
          </div>

          <div style="margin-bottom:0.65rem;">
            <label><strong>2. 輸入我的學生代號：</strong></label>
            <input type="text" id="login-code" list="login-code-list" placeholder="請輸入代號（例如 S01 或座號）" autocomplete="off">
            <datalist id="login-code-list"></datalist>
          </div>

          <div id="login-name-preview" class="alert alert-info" style="margin-bottom:0.75rem;font-size:0.94rem;">
            💡 請在上方輸入你的學生代號，輸入正確後這裡會顯示你的名字喔！
          </div>

          <div style="margin-bottom:0.85rem;">
            <label><strong>3. 輸入登入密碼：</strong></label>
            <input type="password" id="login-pin" placeholder="請輸入老師發給你的登入密碼" autocomplete="off">
          </div>
          <button type="button" class="btn-primary" id="btn-student-login" style="width:100%;">🚀 登入我的設計空間</button>
        </div>

        <div class="panel panel-tint">
          <span class="badge badge-adv">教師專用</span>
          <h2>🏫 教師管理後台登入</h2>
          <p style="color:var(--muted);font-size:0.92rem;">可新增／管理班別、編輯學生代號與密碼、設定雲端同步、審核作品及合併送印。</p>
          <div style="margin-bottom:0.8rem;">
            <label><strong>教師切換碼：</strong></label>
            <input type="password" id="teacher-pin" placeholder="請輸入教師密碼" autocapitalize="off" autocomplete="off">
          </div>
          <button type="button" class="btn-gold" id="btn-teacher-login" style="width:100%;">🔑 進入教師管理後台</button>
        </div>
      </div>`;

    const refBtn = document.getElementById('login-refresh-classes');
    if (refBtn && Cloud) {
      refBtn.onclick = async () => {
        refBtn.disabled = true;
        refBtn.textContent = '⏳ 同步中...';
        await Cloud.bootstrapPublic();
        renderLogin(root);
      };
    }

    const clsSel = document.getElementById('login-class');
    const codeInp = document.getElementById('login-code');
    const pinInp = document.getElementById('login-pin');
    const previewEl = document.getElementById('login-name-preview');
    const dl = document.getElementById('login-code-list');
    let lookupTimer = null;
    let lookupSeq = 0;

    function refreshCodeSuggestions() {
      // In cloud mode we intentionally do not expose the full class roster in datalist to protect student privacy
      if (cloudOn) {
        dl.innerHTML = '';
        return;
      }
      const cls = clsSel.value;
      const list = settings.roster.filter(r => cls === 'ALL' || r.className === cls);
      dl.innerHTML = list.map(r => `<option value="${esc(r.code)}">${esc(r.code)} — ${esc(r.displayName)}</option>`).join('');
    }

    function renderLookupMatch(code, cls, match) {
      if (!match) {
        previewEl.className = 'alert alert-warn';
        previewEl.innerHTML = `🔎 在「${esc(cls === 'ALL' ? '全部班別' : cls)}」找不到代號 <strong>${esc(code)}</strong>，請檢查班別或代號有沒有打錯！`;
      } else if (match.ambiguous) {
        previewEl.className = 'alert alert-warn';
        previewEl.innerHTML = `⚠️ 有多位同學使用代號 <strong>${esc(code)}</strong>（${match.matches.map(m => `${esc(m.className)} ${esc(m.displayName)}`).join('、')}），請先在上方選取你的班別！`;
      } else {
        previewEl.className = 'alert alert-ok';
        previewEl.innerHTML = `👋 你好，<strong>${esc(match.displayName)}</strong>（${esc(match.className)}・代號 ${esc(match.code)}）！確認是你的名字後，請在下方輸入密碼登入。`;
      }
    }

    function updateNamePreview() {
      const code = codeInp.value.trim();
      const cls = clsSel.value;
      if (lookupTimer) clearTimeout(lookupTimer);
      if (!code) {
        previewEl.className = 'alert alert-info';
        previewEl.innerHTML = '💡 請在上方輸入你的學生代號，輸入正確後這裡會顯示你的名字喔！';
        return;
      }
      if (!cloudOn) {
        renderLookupMatch(code, cls, Store.findStudentByCode(code, cls));
        return;
      }
      const mySeq = ++lookupSeq;
      previewEl.className = 'alert alert-info';
      previewEl.innerHTML = `⏳ 正在雲端查詢代號 <strong>${esc(code)}</strong>...`;
      lookupTimer = setTimeout(async () => {
        const res = await Cloud.lookupStudent(cls, code);
        if (mySeq !== lookupSeq) return;
        renderLookupMatch(code, cls, res && res.found ? res.match : null);
      }, 280);
    }

    refreshCodeSuggestions();
    clsSel.onchange = () => { refreshCodeSuggestions(); updateNamePreview(); };
    codeInp.oninput = updateNamePreview;

    const studentLoginBtn = document.getElementById('btn-student-login');
    const doStudentLogin = async () => {
      const cls = clsSel.value;
      const code = codeInp.value.trim();
      const pin = pinInp.value.trim();
      if (!code || !pin) { alert('請先輸入學生代號與登入密碼！'); return; }
      studentLoginBtn.disabled = true;
      studentLoginBtn.textContent = cloudOn ? '⏳ 正在驗證並載入雲端作品...' : '⏳ 登入中...';
      try {
        const res = Cloud ? await Cloud.studentLogin(cls, code, pin) : (() => {
          const s = Store.loginStudent(code, pin, cls);
          return s ? { ok: true, session: s } : { ok: false, error: '班別、代號或登入密碼不正確！' };
        })();
        if (!res.ok) {
          alert(res.error || '班別、代號或登入密碼不正確，請確認後再試一次！');
          return;
        }
        state.session = res.session;
        go('my_projects');
      } finally {
        studentLoginBtn.disabled = false;
        studentLoginBtn.textContent = '🚀 登入我的設計空間';
      }
    };
    studentLoginBtn.onclick = doStudentLogin;
    pinInp.onkeydown = e => { if (e.key === 'Enter') doStudentLogin(); };

    const teacherLoginBtn = document.getElementById('btn-teacher-login');
    const doTeacherLogin = async () => {
      const tpin = document.getElementById('teacher-pin').value;
      teacherLoginBtn.disabled = true;
      teacherLoginBtn.textContent = cloudOn ? '⏳ 正在驗證並載入全班雲端資料...' : '⏳ 登入中...';
      try {
        const res = Cloud ? await Cloud.teacherLogin(tpin) : (() => {
          const s = Store.loginTeacher(tpin);
          return s ? { ok: true, session: s } : { ok: false, error: '教師切換碼不正確！' };
        })();
        if (!res.ok) {
          alert(res.error || '教師切換碼不正確！');
          return;
        }
        state.session = res.session;
        go('teacher');
      } finally {
        teacherLoginBtn.disabled = false;
        teacherLoginBtn.textContent = '🔑 進入教師管理後台';
      }
    };
    teacherLoginBtn.onclick = doTeacherLogin;
    document.getElementById('teacher-pin').onkeydown = e => { if (e.key === 'Enter') doTeacherLogin(); };
  }

  // ========================================================
  // 3. 我的桌遊作品空間 (Section 十六)
  // ========================================================
  let refreshing = false;
  async function reloadWorks() {
    if (refreshing) return;
    const auth = Cloud?.getAuthSecret();
    if (!auth || auth.role !== 'student') { alert('請先登出再登入，以取得最新作品。'); return; }
    if ((state.editingArtId || (state.view === 'wizard' && state.step === 5)) &&
        !confirm('重新載入會結束目前試玩或圖片編輯。請先儲存紀錄和裁切結果。要繼續嗎？')) return;
    refreshing = true;
    const dialog = document.createElement('dialog');
    dialog.className = 'sync-wait';
    dialog.innerHTML = '<strong>正在載入最新版…</strong><p role="status">先確認這台裝置的存檔，再取得雲端作品。請稍候。</p><progress aria-label="載入進度"></progress>';
    dialog.oncancel = e => e.preventDefault();
    document.body.append(dialog);
    dialog.showModal();
    window.StudentSync?.setLoading(true);
    try {
      await Cloud.finishSaves(state.session);
      if (Cloud.recoveries(state.session).length &&
          !confirm('有尚未同步的修改。按「取消」可先到「我的作品」下載本機備份。按「確定」會保留備份並載入雲端版本。')) return;
      const result = await Cloud.studentLogin(auth.className, auth.code, auth.pin, true);
      if (!result.ok || result.source !== 'cloud') { alert(result.error || '目前無法載入最新版，原畫面已保留。'); return; }
      state.session = result.session;
      state.playSession = null;
      go('my_projects');
    } finally {
      refreshing = false;
      dialog.close();
      dialog.remove();
      window.StudentSync?.setLoading(false);
    }
  }

  function teamBanner(p) {
    return Store.shared(p) ? `<div class="alert alert-info"><strong>🤝 共同創作 · ${1+p.team.members.length} 人</strong><br>${esc(Store.designers(p))}</div>` : '';
  }

  function renderMyProjects(root) {
    if (!state.session) { go('login'); return; }
    const settings = Store.loadTeacherSettings();
    const myList = Store.listProjectsForSession(state.session);
    const backups = Cloud?.isConfigured() ? Cloud.recoveries(state.session) : [];

    root.innerHTML = `
      <div class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.6rem;">
          <div>
            <h2>📁 ${esc(state.session.displayName)} 的桌遊創作空間</h2>
            <p style="color:var(--muted);margin:0;">預設目標完成 1 款正式出版作品，也可以保留其他草稿構想；所有變更自動儲存在這台裝置中。</p>
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <button type="button" class="btn-primary" id="btn-new-project">➕ 建立新桌遊作品</button>
            <label class="btn btn-sm" style="margin:0;">📥 匯入備份 JSON<input type="file" id="import-json-input" accept=".json" style="display:none;"></label>
          </div>
        </div>
      </div>

      ${window.StudentSync?.panel(state.session) || ''}
      ${backups.map((p, i) => `<div class="alert alert-warn">《${esc(p.world?.gameName || '未命名')}》有尚未同步的修改。${esc(Store.formatTime(p.updatedAt))}
        <button data-backup="${i}">下載本機備份</button> <button data-forget="${i}">移除備份</button></div>`).join('')}
      ${myList.length === 0 ? `
        <div class="panel panel-tint" style="text-align:center;padding:2rem;">
          <h3>🌱 你還沒有建立自己的桌遊喔！</h3>
          <p>按下方按鈕，選擇一款生態桌遊模板，開始你的第一關冒險吧！</p>
          <button type="button" class="btn-primary" id="btn-empty-start">🚀 馬上開始設計我的桌遊</button>
        </div>` : `
        <div class="grid-2">
          ${myList.map(p => {
            const tpl = Rules.getTemplate(p.templateId);
            const b = Budget.calculate(p, settings);
            const pct = Math.round(((p.currentStep || 1) / 8) * 100);
            return `<div class="panel">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
                <span class="badge badge-info">${tpl.icon} 模板 ${tpl.id}：${esc(tpl.name)}</span>
                <span class="badge ${p.status === 'approved' ? 'badge-ok' : 'badge-warn'}">${esc(p.version || 'V1')}・${p.status === 'approved' ? '已核准' : (p.status === 'submitted' ? '審核中' : (p.status === 'revision' ? '待修正' : '設計中'))}</span>
              </div>
              <h3 style="margin-top:0.5rem;">${esc(p.world?.gameName || '（尚未命名）')}</h3>
              ${teamBanner(p)}
              <p style="font-size:var(--detail);color:var(--muted);">進度：STEP 0${p.currentStep || 1} / 08（${pct}%）｜預估出版費：\$${b.total} 元｜最後更新：${esc(Store.formatTime(p.updatedAt))}</p>
              <div class="progress-bar"><div class="progress-fill" style="width:${pct}%;"></div></div>
              ${p.teacherReview?.feedback ? `<div class="alert alert-info" style="font-size:var(--detail);"><strong>👩‍🏫 老師回饋：</strong>${esc(p.teacherReview.feedback)}</div>` : ''}
              <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.6rem;">
                <button type="button" class="btn-primary btn-sm" data-open-proj="${esc(p.id)}" data-open-step="${p.currentStep || 1}">✏️ 繼續設計</button>
                <button type="button" class="btn-sm" data-export-proj="${esc(p.id)}">💾 備份 JSON</button>
                ${Store.shared(p) ? '' : `<button type="button" class="btn-danger btn-sm" data-del-proj="${esc(p.id)}">🗑️ 刪除草稿</button>`}
              </div>
            </div>`;
          }).join('')}
        </div>`}`;

    if (root.querySelector('#team-refresh')) root.querySelector('#team-refresh').onclick = reloadWorks;
    root.querySelectorAll('[data-backup]').forEach(btn => btn.onclick = async () => {
      const bundle = await Store.exportProjectBundle(backups[Number(btn.dataset.backup)]);
      Exporter.triggerDownload(new Blob([JSON.stringify(bundle)], { type:'application/json' }), '共作修改備份.json');
    });
    root.querySelectorAll('[data-forget]').forEach(btn => btn.onclick = () => {
      if (!confirm('已確認不再需要這份本機修改備份？')) return;
      Cloud.remember(state.session, backups[Number(btn.dataset.forget)], true);
      render();
    });
    const startNew = () => {
      const enabledTpl = DATA.templates.find(t => settings.enabledTemplates[t.id] !== false) || DATA.templates[0];
      const proj = Store.buildBlankProject(state.session.studentCode, state.session.displayName, enabledTpl.id, state.session.className);
      Store.upsertProject(proj, state.session);
      if (Cloud && Cloud.isConfigured()) Cloud.queueAndSaveProject(state.session, proj);
      go('wizard', { projectId: proj.id, step: 1 });
    };
    document.getElementById('btn-new-project').onclick = startNew;
    if (document.getElementById('btn-empty-start')) document.getElementById('btn-empty-start').onclick = startNew;

    document.getElementById('import-json-input').onchange = async e => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const obj = JSON.parse(await f.text());
        const imported = await Store.importProjectBundle(obj, state.session);
        alert(`匯入成功：「${imported.world?.gameName || '未命名桌遊'}」！`);
        render();
      } catch (err) {
        alert('匯入失敗：' + err.message);
      }
    };

    root.querySelectorAll('[data-open-proj]').forEach(btn => {
      btn.onclick = () => go('wizard', { projectId: btn.dataset.openProj, step: Number(btn.dataset.openStep || 1) });
    });
    root.querySelectorAll('[data-export-proj]').forEach(btn => {
      btn.onclick = async () => {
        const proj = Store.getProjectById(btn.dataset.exportProj);
        const bundle = await Store.exportProjectBundle(proj);
        Exporter.triggerDownload(new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }), `${proj.studentCode}_${proj.world?.gameName || '桌遊'}_備份.json`);
      };
    });
    root.querySelectorAll('[data-del-proj]').forEach(btn => {
      btn.onclick = () => {
        if (!confirm('確定要刪除這份草稿作品嗎？建議先點「備份 JSON」。')) return;
        Store.deleteProject(btn.dataset.delProj, state.session);
        if (Cloud && Cloud.isConfigured()) Cloud.deleteProject(state.session, btn.dataset.delProj);
        render();
      };
    });
  }

  // ========================================================
  // 4. 五種模板展示與五份完整示範作品體驗區
  // ========================================================
  function renderTemplatesGallery(root) {
    const demos = Store.listDemoProjects();
    root.innerHTML = `
      <div class="panel">
        <h2>🎲 五種基礎桌遊模板 ＋ 規則與試玩體驗</h2>
        <p style="color:var(--muted);">點任一款模板的<strong>「📖 看基本規則」</strong>或<strong>「🎮 試玩基本版」</strong>就能立刻體驗，也可以點示範作品看看完整成品長什麼樣子！</p>
        <div class="grid-3">
          ${DATA.templates.map(t => {
            const demo = demos.find(d => d.templateId === t.id);
            const activePrev = state.tplPreview.tid === t.id;
            return `<div class="panel panel-tint" style="display:flex;flex-direction:column;justify-content:space-between;${activePrev ? 'border:2px solid var(--teal);' : ''}">
              <div>
                <div style="font-size:2rem;">${t.icon}</div>
                <h3>模板 ${t.id}：${esc(t.name)}</h3>
                <div style="margin-bottom:0.4rem;">
                  <span class="badge badge-info">${esc(t.players)}</span>
                  <span class="badge badge-info">${esc(t.duration)}</span>
                </div>
                <p style="font-size:var(--detail);color:var(--muted);">${esc(t.genre)}</p>
                <p style="font-size:0.9rem;">${esc(t.studentPitch)}</p>
                <div style="font-size:var(--detail);background:#fff;padding:6px 8px;border-radius:8px;border:1px solid var(--line);">
                  <strong>基礎玩法：</strong>${esc(t.baseGame.summary)}
                </div>
              </div>
              <div style="display:flex;flex-direction:column;gap:0.4rem;margin-top:0.8rem;">
                <div class="gallery-actions">
                  <button type="button" class="btn-sm" data-gallery-rules="${t.id}">📖 看基本規則</button>
                  <button type="button" class="btn-gold btn-sm" data-gallery-play="${t.id}">🎮 試玩基本版</button>
                </div>
                ${demo ? `<button type="button" class="btn-sm" data-try-demo="${esc(demo.id)}">🌟 看成品示範《${esc(demo.world.gameName)}》</button>` : ''}
                <button type="button" class="btn-primary btn-sm" data-create-tpl="${t.id}">🚀 用模板 ${t.id} 開始設計</button>
              </div>
            </div>`;
          }).join('')}
        </div>
        ${renderTemplatePreviewPanel({
          currentTemplateId: null,
          selectBtnHtml: state.tplPreview.tid ? `<button type="button" class="btn-primary" id="tpl-preview-confirm-select">🚀 我喜歡這款！用模板 ${esc(state.tplPreview.tid)} 開始設計 →</button>` : ''
        })}
      </div>`;

    const createWithTpl = (tid) => {
      if (!state.session) { go('login'); return; }
      const proj = Store.buildBlankProject(state.session.studentCode, state.session.displayName, tid, state.session.className);
      Store.upsertProject(proj, state.session);
      go('wizard', { projectId: proj.id, step: 2 });
    };

    root.querySelectorAll('[data-gallery-rules]').forEach(btn => {
      btn.onclick = () => {
        openTemplatePreview(btn.dataset.galleryRules, 'rules');
        render();
        setTimeout(() => document.getElementById('tpl-preview-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
      };
    });
    root.querySelectorAll('[data-gallery-play]').forEach(btn => {
      btn.onclick = () => {
        openTemplatePreview(btn.dataset.galleryPlay, 'play');
        render();
        setTimeout(() => document.getElementById('tpl-preview-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
      };
    });
    root.querySelectorAll('[data-try-demo]').forEach(btn => {
      btn.onclick = () => {
        state.playSession = null;
        go('wizard', { projectId: btn.dataset.tryDemo, step: 5 });
      };
    });
    root.querySelectorAll('[data-create-tpl]').forEach(btn => {
      btn.onclick = () => createWithTpl(btn.dataset.createTpl);
    });
    bindTemplatePreviewEvents(root, createWithTpl);
  }

  // ========================================================
  // 5. 八關精靈設計器 (STEP 01 ~ STEP 08)
  // ========================================================
  // Wizard handlers close over this object. Apply incoming fields to that
  // same object so the next keypress cannot resubmit the previous screen.
  let openDraft=null, repaintAfterInput=false;
  function applyDraft(next) {
    if (state.session?.role!=='student' || refreshing) return;
    if (Store.isTrashed(next) && state.view==='wizard' && openDraft?.id===next.id) {
      state.playSession=null;
      go('my_projects');
      return;
    }
    if (state.view==='my_projects') { render(); return; }
    if (state.view!=='wizard' || openDraft?.id!==next.id) return;
    const proj=openDraft, focused=document.activeElement;
    const shape=p=>[p.templateId,...['pieces','cards','events','roles','crises'].map(k=>p.components?.[k]?.map(x=>x.id))];
    const structural=JSON.stringify(shape(proj))!==JSON.stringify(shape(next));
    for (const k of Object.keys(proj)) if (!(k in next)) delete proj[k];
    Object.assign(proj,next);
    // Never restart a live playtest or discard the student's crop or notes.
    if (state.step===5) {
      decorateBoard(proj);
      const check=document.getElementById('rule-checks');
      if (check) {
        check.innerHTML=ruleChecks(proj,Rules.checkRules(proj,Store.loadTeacherSettings()));
        bindFixLinks(document.getElementById('app-root'));
      }
      return;
    }
    if (state.editingArtId || state.previewArtId) return;
    if (structural || !focused?.matches('#wizard-step-body :is(input,textarea,select)')) {
      render();
      return;
    }
    // Keep the actual focused element, keyboard, selection and IME alive.
    // Defer layout changes until editing ends, patch other controls now.
    const html=state.step===2 ? renderStep2(proj,false) :
      state.step===3 ? renderStep3(proj,Store.loadTeacherSettings(),false) :
      state.step===4 ? renderStep4(proj,false) : null;
    document.getElementById('tile-preview')?.refreshBoard?.();
    repaintAfterInput=true;
    if (!html) return;
    const template=document.createElement('template');
    template.innerHTML=html;
    window.StudentSync.patchFields(template.content);
  }
  document.addEventListener('focusout',()=>{
    if (!repaintAfterInput) return;
    setTimeout(()=>{
      if (repaintAfterInput && state.view==='wizard' &&
          !document.activeElement?.matches('#wizard-step-body :is(input,textarea,select)')) render();
    },120);
  });
  Cloud?.onDraft(applyDraft);

  const boardControls=[
    {key:'tileTransparency',id:'tile',label:'板塊透明度',end:'露出底圖'},
    {key:'gridLineTransparency',id:'grid',label:'棋盤格線透明度',end:'隱藏格線'}
  ];
  function tileControls(proj,readOnly) {
    if (![4,7,8].includes(state.step)) return '';
    const mat=Exporter.usesCardMat(proj);
    const caption=mat ? (proj.templateId==='C'?'對戰放牌墊':'市場放牌墊') : '棋盤';
    const disabled=readOnly?'disabled':'';
    return `<section class="tile-tools" aria-label="棋盤外觀">
      <div class="board-controls">
        <p id="tile-help">輸入 0 到 100 的整數，或拖動滑桿。數字越大，底色或格線越淡，文字一樣清楚。</p>
        ${boardControls.map(({key,id,label,end})=>{
          const t=Exporter[key](proj);
          return `<div class="tile-settings">
            <div class="tile-title"><label for="${key}">${label}</label>
              <span class="tile-percent"><input type="number" id="${id}-value" inputmode="numeric"
                min="0" max="100" step="1" value="${t}" aria-label="自訂${label}，百分比"
                aria-describedby="tile-help ${id}-warning" ${disabled}>%</span></div>
            <p id="${id}-warning" class="percent-warning" role="status" hidden>請填 0 到 100 的整數，例如 37。這次輸入還沒套用。</p>
            <input type="range" min="0" max="100" step="1" value="${t}" id="${key}"
              aria-describedby="tile-help" aria-valuetext="${t}%" ${disabled}>
            <div class="tile-range"><span>0% 不透明</span>
              ${readOnly?'':`<button type="button" id="${id}-reset" class="btn-sm" aria-label="還原${label}預設值">還原預設</button>`}
              <span>${end} 100%</span></div>
          </div>`;
        }).join('')}
      </div>
      <figure><canvas id="tile-preview" aria-label="${caption}與底圖預覽"></canvas>
        <figcaption><strong>${caption}預覽</strong><span id="tile-info">正在載入底圖…</span>
          ${mat?'第 8 關可另存 A4 放牌墊，裁切線不變。':''}</figcaption>
      </figure>
    </section>`;
  }

  function decorateBoard(proj) {
    const grids=document.querySelectorAll('#wizard-step-body :is(.play-grid,.map-editor-grid,.mission-board,.card-table)');
    const src=proj.artAssets?.[Exporter.boardAssetId(proj)]?.thumbDataUrl;
    const valid=typeof src==='string' && /^data:image\/(png|webp|jpe?g);base64,[a-z0-9+/=]+$/i.test(src);
    const lines=Exporter.gridLineTransparency(proj);
    for (const grid of grids) {
      grid.classList.toggle('with-board-art',valid);
      grid.classList.toggle('faded-grid',lines>0);
      grid.style.backgroundImage=valid ? 'url("'+src+'")' : '';
      grid.style.setProperty('--grid-ink',(100-lines)+'%');
      grid.style.setProperty('--tile-fill',(100-Exporter.tileTransparency(proj))+'%');
    }
  }

  function bindTiles(root,proj,readOnly) {
    if (state.step===5) decorateBoard(proj);
    const canvas=root.querySelector('#tile-preview');
    if (!canvas) return;
    const controls=boardControls.map(({key,id})=>({
      key,input:root.querySelector('#'+key),value:root.querySelector('#'+id+'-value'),
      reset:root.querySelector('#'+id+'-reset'),warning:root.querySelector('#'+id+'-warning')
    }));
    const info=root.querySelector('#tile-info');
    const asset=Exporter.boardAssetId(proj);
    const mat=Exporter.usesCardMat(proj);
    let img=null, frame=0, stamp;
    const draw=()=>{
      frame=0;
      if (!canvas.isConnected) return;
      const bc=Rules.getBoardConfig(proj);
      const dpi=25.4*960/(mat ? 297 : Math.max(bc.widthMm,bc.heightMm,120));
      Exporter.drawBoard(canvas,proj,dpi,img,true);
    };
    const refresh=()=>{
      for (const {key,input,value,warning,reset} of controls) {
        const t=Exporter[key](proj);
        input.value=t;
        if (warning.hidden && value.valueAsNumber!==t) value.value=t;
        input.setAttribute('aria-valuetext',t+'%');
        if (reset) reset.disabled=!Number.isFinite(proj.printOptions?.[key]);
      }
      decorateBoard(proj);
      if (!frame) frame=requestAnimationFrame(draw);
    };
    async function load() {
      const key=stamp=proj.artAssets?.[asset]?.updatedAt || '';
      img=null;
      info.textContent='正在載入底圖…';
      let image=null;
      try { image=await Exporter.boardImage(proj); } catch (_) {}
      if (!canvas.isConnected || stamp!==key) return;
      img=image;
      info.textContent=img ? (mat?'使用封面作為背景。':'設定會套用到棋盤 PDF。') : proj.artAssets?.[asset] ?
        '底圖未載入。請確認連線與第 6 關原圖，格紋不會印出。' :
        `可在第 6 關上傳${mat?'封面當背景':'底圖'}。預覽格紋不會印出。`;
      refresh();
    }
    canvas.refreshBoard=()=>{
      if (stamp!==(proj.artAssets?.[asset]?.updatedAt || '')) load();
      refresh();
    };
    if (!readOnly) for (const {key,input,value,warning,reset} of controls) {
      const setPercent=t=>{
        proj.printOptions ||= {};
        if (t==null) delete proj.printOptions[key];
        else proj.printOptions[key]=t;
        refresh();
        autoSave(proj);
      };
      input.oninput=()=>setPercent(input.valueAsNumber);
      value.onfocus=()=>value.select();
      value.oninput=()=>{
        warning.hidden=value.value!=='' && value.validity.valid;
        value.setAttribute('aria-invalid',String(!warning.hidden));
        if (warning.hidden) setPercent(value.valueAsNumber);
      };
      value.onblur=()=>{
        warning.hidden=true;
        value.removeAttribute('aria-invalid');
        value.value=Exporter[key](proj);
      };
      value.onkeydown=e=>{
        if (e.key==='Enter') {
          e.preventDefault();
          if (warning.hidden) value.blur();
          else value.select();
        }
      };
      reset.onclick=()=>setPercent(null);
    }
    refresh();
    load();
    document.fonts?.ready.then(()=>{ if (canvas.isConnected) refresh(); });
  }

  function renderWizard(root) {
    const proj = currentProject();
    openDraft=proj;
    repaintAfterInput=false;
    if (!proj || (!proj.isDemo && !Store.canEdit(proj, state.session))) { go('my_projects'); return; }
    const settings = Store.loadTeacherSettings();
    const readOnly = isReadOnly(proj);
    const stepMeta = DATA.common.wizardSteps[state.step - 1];
    const pct = Math.round((state.step / 8) * 100);

    const stepperHtml = DATA.common.wizardSteps.map(s => {
      const cls = s.step === state.step ? 'active' : (s.step < (proj.currentStep || 1) ? 'done' : '');
      return `<button type="button" class="step-btn ${cls}" data-go-step="${s.step}">
        <span class="step-num">${s.code}</span>
        <span>${esc(s.shortTitle)}</span>
      </button>`;
    }).join('');

    let stepBody = '';
    if (state.step === 1) stepBody = renderStep1(proj, settings, readOnly);
    else if (state.step === 2) stepBody = renderStep2(proj, readOnly);
    else if (state.step === 3) stepBody = renderStep3(proj, settings, readOnly);
    else if (state.step === 4) stepBody = renderStep4(proj, readOnly);
    else if (state.step === 5) stepBody = renderStep5(proj, settings, readOnly);
    else if (state.step === 6) stepBody = renderStep6(proj, readOnly);
    else if (state.step === 7) stepBody = renderStep7(proj, settings);
    else stepBody = renderStep8(proj, settings, readOnly);

    stepBody=tileControls(proj,readOnly)+stepBody;
    root.innerHTML = `
      ${readOnly ? `<div class="alert alert-warn">👀 <strong>示範作品唯讀檢視模式：</strong>你正在體驗《${esc(proj.world?.gameName)}》（所有步驟、規則書、試玩與預算皆可自由探索）。若要建立自己的作品，請登入學生代號！</div>` : ''}
      ${!readOnly && Cloud?.isConfigured() ? window.StudentSync?.panel(state.session) || '' : teamBanner(proj)}
      <div class="stepper">${stepperHtml}</div>
      <div class="panel">
        <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:0.5rem;">
          <div>
            <span class="badge badge-info">${esc(stepMeta.code)}・對應紙本 ${esc(stepMeta.worksheetRef)}</span>
            <h2 style="margin-top:0.25rem;">${esc(stepMeta.questTitle)}</h2>
          </div>
          <span style="font-size:0.9rem;font-weight:700;color:var(--teal);">完成進度：${pct}%（${state.step} / 8 關）</span>
        </div>
        <div class="progress-bar"><div class="progress-fill" style="width:${pct}%;"></div></div>
        <p style="color:var(--muted);margin-bottom:1rem;">💡 ${esc(stepMeta.hint)}</p>

        ${state.impactAlert.length ? `<div class="alert alert-warn"><strong>⚠️ 返回修改影響提醒（系統已保留原本資料備份，不會直接清空）：</strong><br>${state.impactAlert.map(esc).join('<br>')}</div>` : ''}

        ${returnStep && state.step!==returnStep ? `<button id="fix-back" type="button" class="btn-sm">← 回第 ${returnStep} 關再檢查</button>` : ''}
        <div id="wizard-step-body">${stepBody}</div>

        <div class="wizard-footer">
          <button type="button" id="wiz-prev" ${state.step <= 1 ? 'disabled' : ''}>← 上一步</button>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <button type="button" class="btn-sm" id="wiz-print-proto">✂️ 列印我的簡易原型</button>
            <button type="button" class="btn-sm" id="wiz-print-art">🎨 下載專屬美術繪製單</button>
          </div>
          <button type="button" class="btn-primary" id="wiz-next" ${state.step >= 8 ? 'disabled' : ''}>下一步 →</button>
        </div>
      </div>
      ${renderArtModals(proj, readOnly)}`;

    const refreshButton=root.querySelector('#team-refresh');
    if (refreshButton) {
      refreshButton.textContent='立即同步';
      refreshButton.onclick=()=>window.StudentSync.check();
    }
    // Bind stepper & footer
    root.querySelectorAll('[data-go-step]').forEach(b => {
      b.onclick = () => {
        state.step = Number(b.dataset.goStep);
        if (!readOnly && state.step > (proj.currentStep || 1)) { proj.currentStep = state.step; autoSave(proj); }
        state.playSession = null;
        render();
      };
    });
    document.getElementById('wiz-prev').onclick = () => { if (state.step > 1) { state.step--; state.playSession = null; render(); } };
    document.getElementById('wiz-next').onclick = () => {
      if (state.step < 8) {
        state.step++;
        if (!readOnly && state.step > (proj.currentStep || 1)) { proj.currentStep = state.step; autoSave(proj); }
        state.playSession = null;
        render();
      }
    };
    document.getElementById('wiz-print-proto').onclick = () => Art.printPersonalizedPrototype(proj);
    document.getElementById('wiz-print-art').onclick = () => Art.printPersonalizedArtWorksheet(proj, 'grid-4');

    bindStepEvents(root, proj, settings, readOnly);
    bindTiles(root,proj,readOnly);
    bindFixLinks(root);
  }

  // --- STEP 01: 選擇遊戲模式（可先點看基本規則與試玩，再決定要選哪一款！）---
  function renderStep1(proj, settings, readOnly) {
    if (!state.tplPreview.tid) {
      state.tplPreview.tid = proj.templateId;
      state.tplPreview.tab = 'rules';
    }
    const selectBtnHtml = !readOnly && state.tplPreview.tid
      ? `<button type="button" class="btn-primary" id="tpl-preview-confirm-select">✅ 決定用「模板 ${esc(state.tplPreview.tid)}」設計，前往下一關 →</button>`
      : '';

    return `
      <div class="alert alert-info" style="margin-bottom:0.85rem;">
        👇 不知道要選哪一款嗎？每張卡片都可以先點<strong>「📖 看基本規則」</strong>或<strong>「🎮 試玩基本版」</strong>親自玩玩看，喜歡再按<strong>「選擇此模板」</strong>！
      </div>
      <div class="grid-3">
        ${DATA.templates.map(t => {
          const enabled = settings.enabledTemplates[t.id] !== false;
          const sel = proj.templateId === t.id;
          const isPreviewing = state.tplPreview.tid === t.id;
          return `<div class="tpl-card ${sel ? 'selected' : ''} ${!enabled ? 'disabled' : ''}" style="cursor:default;justify-content:space-between;${isPreviewing && !sel ? 'border-color:var(--amber);' : ''}">
            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="font-size:1.8rem;">${t.icon}</span>
                ${sel ? '<span class="badge badge-ok">✔ 目前選擇</span>' : (!enabled ? '<span class="badge badge-err">老師暫關閉</span>' : (isPreviewing ? '<span class="badge badge-warn">👀 檢視中</span>' : ''))}
              </div>
              <h3>模板 ${t.id}：${esc(t.name)}</h3>
              <div style="font-size:var(--detail);color:var(--teal);font-weight:700;">${esc(t.players)} ｜ ${esc(t.duration)}</div>
              <p style="font-size:var(--detail);color:var(--muted);margin:0.3rem 0;">${esc(t.studentPitch)}</p>
              <div style="font-size:var(--detail);background:var(--hint);padding:5px 7px;border-radius:7px;">核心機制：${esc(t.coreMechanics.join('・'))}</div>
            </div>
            <div style="display:flex;flex-direction:column;gap:0.4rem;margin-top:0.75rem;">
              <div style="display:flex;gap:0.4rem;">
                <button type="button" class="btn-sm" style="flex:1;" data-s1-rules="${t.id}">📖 看基本規則</button>
                <button type="button" class="btn-gold btn-sm" style="flex:1;" data-s1-play="${t.id}">🎮 試玩基本版</button>
              </div>
              <button type="button" class="btn-sm ${sel ? 'btn-primary' : ''}" data-pick-tpl="${t.id}" ${(readOnly || !enabled) ? 'disabled' : ''}>
                ${sel ? '✔ 已選擇這個模板' : `✅ 選擇模板 ${t.id}`}
              </button>
            </div>
          </div>`;
        }).join('')}
      </div>
      ${renderTemplatePreviewPanel({ currentTemplateId: proj.templateId, selectBtnHtml })}
      ${!readOnly ? '<p style="font-size:var(--detail);color:var(--muted);margin-top:0.7rem;">提示：如果切換成不同的遊戲模板，系統會先提醒你並備份目前內容，避免不小心遺失！</p>' : ''}`;
  }

  // --- STEP 02: 建立我的遊戲世界 ---
  function renderStep2(proj, readOnly) {
    const w = proj.world;
    const st = w.story || {};
    const f = w.features || {};
    const qTheme = DATA.common.commonQuestions.find(q => q.id === 'W02');
    const qTopic = DATA.common.commonQuestions.find(q => q.id === 'W03');
    const dis = readOnly ? 'disabled' : '';

    return `
      <div class="q-block">
        <div class="q-header"><div><span class="q-code">W01</span> <strong>我的桌遊名稱（必填）</strong></div></div>
        <input type="text" data-w-field="gameName" value="${esc(w.gameName)}" placeholder="例如：玉山黑熊守衛戰、紅樹林潮汐大冒險" ${dis}>
      </div>

      <div class="q-block">
        <div class="q-header"><div><span class="q-code">W02</span> <strong>我的遊戲主題場景</strong></div></div>
        <div style="display:flex;flex-wrap:wrap;gap:0.45rem;">
          ${qTheme.options.map(o => `<button type="button" class="btn-sm ${w.theme === o.value ? 'btn-primary' : ''}" data-w-pill="theme" data-val="${esc(o.value)}" ${dis}>${o.icon || ''} ${esc(o.label.split('（')[0])}</button>`).join('')}
        </div>
        ${w.theme === '自訂主題' ? `<input type="text" style="margin-top:0.5rem;" data-w-field="themeCustom" value="${esc(w.themeCustom || '')}" placeholder="請填寫你的自訂場景..." ${dis}>` : ''}
      </div>

      <div class="q-block">
        <div class="q-header"><div><span class="q-code">W03</span> <strong>我的生態議題與連結</strong></div></div>
        <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:0.6rem;">
          ${qTopic.options.map(o => `<button type="button" class="btn-sm ${w.ecoTopic === o.value ? 'btn-primary' : ''}" data-w-pill="ecoTopic" data-val="${esc(o.value)}" ${dis}>${esc(o.label.split('（')[0])}</button>`).join('')}
        </div>
        ${w.ecoTopic === '自訂生態議題' ? `<input type="text" style="margin-bottom:0.5rem;" data-w-field="ecoTopicCustom" value="${esc(w.ecoTopicCustom || '')}" placeholder="請填寫你的生態議題..." ${dis}>` : ''}
        <label style="font-size:0.9rem;"><strong>W03B：我的遊戲規則、角色或事件如何連結這個生態議題？</strong></label>
        <textarea data-w-field="ecoConnection" placeholder="用 1～2 句話說明即可..." ${dis}>${esc(w.ecoConnection || '')}</textarea>
      </div>

      <div class="q-block">
        <div class="q-header"><div><span class="q-code">W04</span> <strong>我的遊戲故事（四格填空）</strong></div></div>
        <div class="grid-2">
          <div><label>在 ＿＿＿＿ 這個地方：</label><input type="text" data-story="place" value="${esc(st.place || '')}" placeholder="例如：臺灣高山森林" ${dis}></div>
          <div><label>發生了 ＿＿＿＿：</label><input type="text" data-story="event" value="${esc(st.event || '')}" placeholder="例如：棲地縮小的挑戰" ${dis}></div>
          <div><label>玩家將扮演 ＿＿＿＿：</label><input type="text" data-story="role" value="${esc(st.role || '')}" placeholder="例如：動物巡守隊" ${dis}></div>
          <div><label>透過 ＿＿＿＿ 完成任務：</label><input type="text" data-story="action" value="${esc(st.action || '')}" placeholder="例如：策略走位與合作" ${dis}></div>
        </div>
      </div>

      <div class="q-block">
        <div class="q-header"><div><span class="q-code">W05</span> <strong>我的遊戲目標（用自己的話說怎麼贏）</strong></div></div>
        <textarea data-w-field="playerGoal" placeholder="例如：率先捕捉對方的黑熊首領，或護送自己的首領到達對岸！" ${dis}>${esc(w.playerGoal || '')}</textarea>
        <label style="font-size:0.9rem;margin-top:0.5rem;display:block;"><strong>封面一句話標語（Slogan，選填）：</strong></label>
        <input type="text" data-w-field="tagline" value="${esc(w.tagline || '')}" placeholder="例如：跨越高山溪谷，守護臺灣黑熊的家！" ${dis}>
      </div>

      <div class="q-block">
        <div class="q-header"><div><span class="q-code">W06</span> <strong>我的遊戲特色（至少完成 1～2 項實質修改！）</strong></div></div>
        <div class="grid-2">
          <div><label>1. 和原本模板有什麼不同？</label><textarea data-feat="diffFromTemplate" ${dis}>${esc(f.diffFromTemplate || '')}</textarea></div>
          <div><label>2. 我修改了哪些規則？</label><textarea data-feat="rulesChanged" ${dis}>${esc(f.rulesChanged || '')}</textarea></div>
          <div><label>3. 我為什麼想這樣修改？</label><textarea data-feat="whyChanged" ${dis}>${esc(f.whyChanged || '')}</textarea></div>
          <div><label>4. 玩家會認識什麼生態概念？</label><textarea data-feat="ecoConcept" ${dis}>${esc(f.ecoConcept || '')}</textarea></div>
        </div>
      </div>`;
  }

  function renderBoardSizeCustomizer(proj, readOnly, opts) {
    const dis = readOnly ? 'disabled' : '';
    const bc = Rules.getBoardConfig(proj);
    const isA = proj.templateId === 'A';
    const isB = proj.templateId === 'B';
    if (!isA && !isB) return '';

    const cellCmW = isA ? Math.round(((bc.widthCm - 2.4) / bc.cols) * 10) / 10 : null;
    const cellCmH = isA ? Math.round(((bc.heightCm - 4.4) / bc.rows) * 10) / 10 : null;
    const cellMin = isA ? Math.min(cellCmW, cellCmH) : null;

    return `
      <div class="q-block" style="background:#f3faf6;border:1.5px solid var(--teal);margin-top:${opts?.inStep3 ? '0.7rem' : '0'};margin-bottom:0.85rem;">
        <div class="q-header">
          <strong>📐 棋盤格數與實體尺寸自訂面板</strong>
          <span class="badge badge-ok">${isA ? `${bc.gridLabel}（共 ${bc.totalCells} 格）` : `共 ${bc.mapTilesCount} 格`}｜${esc(bc.sizeLabel)}</span>
        </div>

        <div class="grid-2" style="align-items:start;">
          <div>
            ${isA ? `
              <div style="font-size:var(--detail);font-weight:700;margin-bottom:0.35rem;">1. 棋盤格數（可自由設定 3～8 欄 × 3～8 列）：</div>
              <div style="display:flex;gap:0.4rem;flex-wrap:wrap;margin-bottom:0.5rem;">
                ${['3x4', '4x4', '5x5'].map(preset => `<button type="button" class="btn-sm ${proj.answers.A01 === preset ? 'btn-primary' : ''}" data-bd-preset-a="${preset}" ${dis}>${preset.replace('x', '×')}</button>`).join('')}
                <button type="button" class="btn-sm ${proj.answers.A01 === 'custom' ? 'btn-primary' : 'btn-gold'}" data-bd-preset-a="custom" ${dis}>⚡ 自訂格數</button>
              </div>
              <div style="display:flex;gap:0.75rem;flex-wrap:wrap;align-items:center;">
                <div style="display:flex;align-items:center;gap:4px;">
                  <strong style="font-size:var(--detail);">欄數（寬）：</strong>
                  <button type="button" class="btn-sm" data-bd-adj="cols" data-bd-d="-1" style="min-height:44px;padding:0 10px;" ${(readOnly || bc.cols <= 3) ? 'disabled' : ''}>－</button>
                  <strong style="min-width:26px;text-align:center;">${bc.cols}</strong>
                  <button type="button" class="btn-sm btn-primary" data-bd-adj="cols" data-bd-d="1" style="min-height:44px;padding:0 10px;" ${(readOnly || bc.cols >= 8) ? 'disabled' : ''}>＋</button>
                </div>
                <div style="display:flex;align-items:center;gap:4px;">
                  <strong style="font-size:var(--detail);">列數（高）：</strong>
                  <button type="button" class="btn-sm" data-bd-adj="rows" data-bd-d="-1" style="min-height:44px;padding:0 10px;" ${(readOnly || bc.rows <= 3) ? 'disabled' : ''}>－</button>
                  <strong style="min-width:26px;text-align:center;">${bc.rows}</strong>
                  <button type="button" class="btn-sm btn-primary" data-bd-adj="rows" data-bd-d="1" style="min-height:44px;padding:0 10px;" ${(readOnly || bc.rows >= 8) ? 'disabled' : ''}>＋</button>
                </div>
              </div>
              <div style="font-size:var(--detail);color:${cellMin < 3.0 ? 'var(--danger)' : 'var(--muted)'};margin-top:0.35rem;">
                📏 換算單格約 <strong>${cellCmW} × ${cellCmH} cm</strong>${cellMin < 3.0 ? '（⚠️ 格子偏小，建議把棋盤改大成 A3 或減少格數）' : '（空間充裕，好放動物棋子！）'}
              </div>` : `
              <div style="font-size:var(--detail);font-weight:700;margin-bottom:0.35rem;">1. 冒險地圖總格數（可自由設定 12～48 格）：</div>
              <div style="display:flex;gap:0.4rem;flex-wrap:wrap;margin-bottom:0.5rem;">
                ${['20', '24', '30'].map(preset => `<button type="button" class="btn-sm ${proj.answers.B02 === preset ? 'btn-primary' : ''}" data-bd-preset-b="${preset}" ${dis}>${preset} 格</button>`).join('')}
                <button type="button" class="btn-sm ${proj.answers.B02 === 'custom' ? 'btn-primary' : 'btn-gold'}" data-bd-preset-b="custom" ${dis}>⚡ 自訂格數</button>
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <strong style="font-size:var(--detail);">總格數：</strong>
                <button type="button" class="btn-sm" data-bd-adj="tiles" data-bd-d="-2" style="min-height:44px;padding:0 10px;" ${(readOnly || bc.mapTilesCount <= 12) ? 'disabled' : ''}>－2</button>
                <button type="button" class="btn-sm" data-bd-adj="tiles" data-bd-d="-1" style="min-height:44px;padding:0 10px;" ${(readOnly || bc.mapTilesCount <= 12) ? 'disabled' : ''}>－1</button>
                <input type="number" id="bd-tiles-input" min="12" max="48" value="${bc.mapTilesCount}" style="width:5rem;min-height:44px;padding:0.25rem;text-align:center;font-weight:800;" ${dis}>
                <button type="button" class="btn-sm btn-primary" data-bd-adj="tiles" data-bd-d="1" style="min-height:44px;padding:0 10px;" ${(readOnly || bc.mapTilesCount >= 48) ? 'disabled' : ''}>＋1</button>
                <button type="button" class="btn-sm btn-primary" data-bd-adj="tiles" data-bd-d="2" style="min-height:44px;padding:0 10px;" ${(readOnly || bc.mapTilesCount >= 48) ? 'disabled' : ''}>＋2</button>
              </div>`}
          </div>

          <div>
            <div style="font-size:var(--detail);font-weight:700;margin-bottom:0.35rem;">2. 棋盤實體印刷大小：</div>
            <div style="display:flex;gap:0.4rem;flex-wrap:wrap;margin-bottom:0.5rem;">
              <button type="button" class="btn-sm ${bc.boardSizeMode === 'A4' ? 'btn-primary' : ''}" data-bd-size="A4" ${dis}>A4 (21×29.7cm)</button>
              <button type="button" class="btn-sm ${bc.boardSizeMode === 'A3' ? 'btn-primary' : ''}" data-bd-size="A3" ${dis}>A3 (29.7×42cm)</button>
              <button type="button" class="btn-sm ${bc.boardSizeMode === 'CUSTOM' ? 'btn-primary' : 'btn-gold'}" data-bd-size="CUSTOM" ${dis}>📐 自訂公分大小</button>
            </div>
            ${bc.boardSizeMode === 'CUSTOM' ? `
              <div style="display:flex;gap:0.5rem;align-items:center;flex-wrap:wrap;">
                <label style="font-size:var(--detail);display:inline-flex;align-items:center;gap:4px;">寬度(cm)：
                  <input type="number" id="bd-cm-w" min="12" max="42" step="1" value="${bc.widthCm}" style="width:5rem;min-height:44px;padding:0.25rem;text-align:center;" ${dis}>
                </label>
                <span>×</span>
                <label style="font-size:var(--detail);display:inline-flex;align-items:center;gap:4px;">高度(cm)：
                  <input type="number" id="bd-cm-h" min="12" max="42" step="1" value="${bc.heightCm}" style="width:5rem;min-height:44px;padding:0.25rem;text-align:center;" ${dis}>
                </label>
              </div>
              <div style="font-size:var(--detail);color:var(--teal);margin-top:4px;">
                🖨️ 送印 PDF 會依精準尺寸 <strong>${bc.widthCm}×${bc.heightCm} cm</strong> 輸出（可排入 <strong>${bc.printSheetTier}</strong> 厚紙裁切，範圍 12～42 cm）。
              </div>` : `<div style="font-size:var(--detail);color:var(--muted);">目前使用標準 ${esc(bc.sizeLabel)}；若想做正方形（例如 25×25 cm）或特定尺寸，點「📐 自訂公分大小」即可設定！</div>`}
          </div>
        </div>
      </div>`;
  }

  // --- STEP 03: 設計遊戲機制 (Dynamic Branching A01~E07) ---
  function renderStep3(proj, settings, readOnly) {
    const tpl = Rules.getTemplate(proj.templateId);
    const a = proj.answers || {};
    return `
      <div class="alert alert-info">
        <strong>目前設計分支：${tpl.icon} 模板 ${tpl.id}「${esc(tpl.name)}」</strong>｜系統會自動檢查前後選項相容性，不合適的選項會自動鎖定並說明原因。
      </div>
      ${tpl.questions.map(q => {
        const cur = a[q.id];
        return `<div class="q-block" data-rule-block="${esc(q.id)}">
          <div class="q-header">
            <div><span class="q-code">${esc(q.id)}</span> <strong>${esc(q.title)}</strong></div>
            <span class="badge badge-info">${q.type === 'multi' ? '可複選' : '單選'}</span>
          </div>
          <div class="q-hint">💡 ${esc(q.studentHint)} <span style="display:block;font-size:var(--detail);margin-top:2px;">📦 配件影響：${esc(q.componentImpact)} ｜ 💰 預算影響：${esc(q.budgetImpact)}</span></div>
          <div class="opt-cards">
            ${q.options.map(opt => {
              const chk = Rules.isOptionAllowed(tpl, q, opt, a, settings);
              const isSel = Array.isArray(cur) ? cur.includes(opt.value) : cur === opt.value;
              return `<button type="button" class="opt-choice ${isSel ? 'selected' : ''} ${!chk.allowed ? 'locked' : ''}"
                data-qid="${esc(q.id)}" data-oval="${esc(opt.value)}" data-qtype="${q.type}" ${(!chk.allowed || readOnly) ? 'disabled' : ''}>
                <div style="display:flex;justify-content:space-between;gap:4px;">
                  <span class="opt-title">${isSel ? '☑ ' : '☐ '}${esc(opt.label)}</span>
                  ${opt.isAdvanced ? '<span class="badge badge-adv">進階</span>' : ''}
                </div>
                <span class="opt-eff">${esc(opt.effect)}</span>
                ${opt.scienceTip ? `<span class="badge badge-warn" style="white-space:normal;text-align:left;">🔬 ${esc(opt.scienceTip)}</span>` : ''}
                ${!chk.allowed ? `<span class="badge badge-err">🔒 ${esc(chk.reason)}</span>` : ''}
              </button>`;
            }).join('')}
          </div>
          ${(q.id === 'A01' && cur === 'custom') || (q.id === 'B02' && cur === 'custom') ? renderBoardSizeCustomizer(proj, readOnly, { inStep3: true }) : ''}
        </div>`;
      }).join('')}
      <div class="q-block">
        <div class="q-header"><div><span class="q-code">10% 自由創作</span> <strong>自訂規則補充說明（若有勾選自訂項目，須經老師核可）</strong></div></div>
        <textarea id="custom-rule-notes" placeholder="如果你有提出新的特殊能力、地形或事件，請清楚寫下：什麼時候觸發？有什麼效果？" ${readOnly ? 'disabled' : ''}>${esc(proj.customRuleNotes || '')}</textarea>
      </div>`;
  }

  // --- STEP 04: 設計遊戲配件 (Visual Editors per Template!) ---
  function renderStep4(proj, readOnly) {
    const dis = readOnly ? 'disabled' : '';
    const a = proj.answers || {};

    if (proj.templateId === 'A') {
      const rA = Rules.getTemplateARosters(proj);
      const bc = Rules.getBoardConfig(proj);
      const pieces = proj.components.pieces || [];
      const cols = bc.cols, rows = bc.rows;
      const extended = a.A03 === 'extended_2step' || a.A03 === 'jump_move';
      const dirKeys3 = ['NW', 'N', 'NE', 'W', 'C', 'E', 'SW', 'S', 'SE'];
      const dirSyms = { NW: '↖', N: '↑', NE: '↗', W: '←', C: '★', E: '→', SW: '↙', S: '↓', SE: '↘', N2: '↑↑', S2: '↓↓', W2: '←←', E2: '→→' };
      const tMap = {};
      (proj.components.terrainCells || []).forEach(tc => { tMap[`${tc.r},${tc.c}`] = tc.type; });

      const visiblePieces = rA.isAsymmetric ? pieces : pieces.slice(0, Number(a.A02 || 4));
      const countIn = (ids, pid) => ids.filter(id => id === pid).length;

      const asymRosterBoard = rA.isAsymmetric ? `
        <div class="grid-2" style="margin-bottom:0.9rem;">
          <div class="q-block" style="border-color:#2563eb;background:#f0f7ff;margin-bottom:0;">
            <div class="q-header">
              <strong style="color:#1d4ed8;">🔵 藍方陣營（下方先攻）</strong>
              <span class="badge ${rA.bluePieces.length >= 1 && rA.bluePieces.length <= rA.maxPerSide ? 'badge-ok' : 'badge-err'}">目前 ${rA.bluePieces.length} / 上限 ${rA.maxPerSide} 枚</span>
            </div>
            <div style="margin-bottom:0.5rem;">
              <label style="font-size:var(--detail);">藍方陣營名稱：</label>
              <input type="text" id="a-camp-blue-name" value="${esc(rA.campNames.blue)}" placeholder="例：藍方 或 臺灣原生隊" style="min-height:44px;padding:4px 8px;" ${dis}>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:5px;">
              ${rA.bluePieces.map((bp, bi) => `
                <span style="display:inline-flex;align-items:center;gap:4px;background:#fff;border:1.5px solid #2563eb;border-radius:99px;padding:3px 9px;font-size:var(--detail);font-weight:700;">
                  ${bp.isLeader ? '👑' : '♟️'} ${esc(bp.name)}
                  ${!readOnly ? `<button type="button" class="btn-sm btn-danger" data-rem-camp="blue" data-rem-i="${bi}" style="min-height:44px;padding:0 6px;font-size:var(--detail);border-radius:99px;" title="從藍方移除">✕</button>` : ''}
                </span>`).join('') || '<span style="color:var(--danger);font-size:var(--detail);">⚠️ 尚未加入任何棋子，請在下方角色庫按「＋」加入藍方！</span>'}
            </div>
          </div>

          <div class="q-block" style="border-color:#ea580c;background:#fff7ed;margin-bottom:0;">
            <div class="q-header">
              <strong style="color:#c2410c;">🟠 橘方陣營（上方對手）</strong>
              <span class="badge ${rA.orangePieces.length >= 1 && rA.orangePieces.length <= rA.maxPerSide ? 'badge-ok' : 'badge-err'}">目前 ${rA.orangePieces.length} / 上限 ${rA.maxPerSide} 枚</span>
            </div>
            <div style="margin-bottom:0.5rem;">
              <label style="font-size:var(--detail);">橘方陣營名稱：</label>
              <input type="text" id="a-camp-orange-name" value="${esc(rA.campNames.orange)}" placeholder="例：橘方 或 外來種軍團" style="min-height:44px;padding:4px 8px;" ${dis}>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:5px;">
              ${rA.orangePieces.map((op, oi) => `
                <span style="display:inline-flex;align-items:center;gap:4px;background:#fff;border:1.5px solid #ea580c;border-radius:99px;padding:3px 9px;font-size:var(--detail);font-weight:700;">
                  ${op.isLeader ? '👑' : '♟️'} ${esc(op.name)}
                  ${!readOnly ? `<button type="button" class="btn-sm btn-danger" data-rem-camp="orange" data-rem-i="${oi}" style="min-height:44px;padding:0 6px;font-size:var(--detail);border-radius:99px;" title="從橘方移除">✕</button>` : ''}
                </span>`).join('') || '<span style="color:var(--danger);font-size:var(--detail);">⚠️ 尚未加入任何棋子，請在下方角色庫按「＋」加入橘方！</span>'}
            </div>
          </div>
        </div>` : '';

      return `
        ${renderBoardSizeCustomizer(proj, readOnly)}
        <div class="q-block" style="background:var(--hint);margin-bottom:0.85rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.55rem;">
            <div>
              <strong>⚖️ 陣營棋子配置模式：</strong>
              <span style="font-size:var(--detail);color:var(--muted);">目前為「<strong>${rA.isAsymmetric ? `⚡ 非對稱自由配置（${esc(rA.campNames.blue)} ${rA.bluePieces.length} 枚 vs ${esc(rA.campNames.orange)} ${rA.orangePieces.length} 枚）` : `對稱模式（雙方各 ${rA.bluePieces.length} 枚相同）`}</strong>」</span>
            </div>
            ${!readOnly ? `<div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
              <button type="button" class="btn-sm ${!rA.isAsymmetric ? 'btn-primary' : ''}" id="a-mode-sym">⚖️ 對稱模式</button>
              <button type="button" class="btn-sm ${rA.isAsymmetric ? 'btn-primary' : 'btn-gold'}" id="a-mode-asym">⚡ 非對稱自由配置（自訂誰在藍／橘方與幾枚！）</button>
            </div>` : ''}
          </div>
          ${rA.isAsymmetric ? `<div style="font-size:var(--detail);color:var(--pine);margin-top:0.4rem;">💡 <strong>非對稱玩法小點子：</strong>你可以設計「1 隻強大猛獸 vs 4 隻森林小隊」、或「藍方原生動物 vs 橘方外來入侵種」，也能讓同一種小兵在同一陣營放多枚！</div>` : ''}
        </div>

        ${asymRosterBoard}

        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.6rem;">
          <h3 style="margin:0;">🐾 ${rA.isAsymmetric ? `動物角色設計庫（共 ${pieces.length} 種動物；點選「＋／－」決定藍方與橘方各有幾枚！）` : `動物棋子設計表（目前啟用 ${visiblePieces.length} 枚；點選方向格，右側動物面板會即時顯示選定方向！）`}</h3>
          ${rA.isAsymmetric && !readOnly && pieces.length < 8 ? '<button type="button" class="btn-primary btn-sm" id="a-add-piece-btn">➕ 新增一種動物角色</button>' : ''}
        </div>
        <div class="grid-2">
          ${visiblePieces.map((p, idx) => {
            const artThumb = proj.artAssets?.[p.id]?.thumbDataUrl || '';
            const bCnt = countIn(rA.blueIds, p.id);
            const oCnt = countIn(rA.orangeIds, p.id);
            const previewCampCls = (rA.isAsymmetric && oCnt > 0 && bCnt === 0) ? 'p1' : 'p0';
            return `<div class="q-block" style="${rA.isAsymmetric && bCnt === 0 && oCnt === 0 ? 'opacity:0.72;' : ''}">
              <div class="q-header">
                <strong>${esc(p.id)}・${esc(p.roleType || '自訂角色')}</strong>
                <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
                  ${rA.isAsymmetric || (!readOnly && rA.bluePieces.filter(x=>x.isLeader).length!==1)
                    ? `<label style="display:inline-flex;align-items:center;gap:3px;font-size:var(--detail);cursor:pointer;background:var(--amber-bg);padding:2px 7px;border-radius:99px;font-weight:700;">
                        <input type="checkbox" data-pa-leader="${idx}" ${p.isLeader ? 'checked' : ''} style="width:15px;min-height:15px;" ${dis}> 👑 首領
                      </label>`
                    : (p.isLeader ? '<span class="badge badge-warn">👑 首領</span>' : '')}
                  <span class="badge badge-ok">方向：${esc(formatDirsArrows(p.dirs))}</span>
                  ${rA.isAsymmetric && !readOnly && idx >= 4 ? `<button type="button" class="btn-sm btn-danger" data-del-piece="${idx}" style="min-height:44px;padding:0 8px;">🗑️ 刪除</button>` : ''}
                </div>
              </div>

              ${rA.isAsymmetric ? `
                <div style="display:flex;gap:0.6rem;flex-wrap:wrap;background:#f4faf6;border:1.5px solid var(--line);border-radius:10px;padding:0.45rem 0.6rem;margin-bottom:0.55rem;align-items:center;justify-content:space-between;">
                  <div style="display:flex;align-items:center;gap:5px;">
                    <strong style="color:#1d4ed8;font-size:var(--detail);">🔵 ${esc(rA.campNames.blue)}：</strong>
                    <button type="button" class="btn-sm" data-camp-adj="blue" data-piece-index="${idx}" data-camp-pid="${esc(p.id)}" data-camp-d="-1" style="min-height:44px;padding:0 10px;" ${(readOnly || bCnt <= 0) ? 'disabled' : ''}>－</button>
                    <strong style="min-width:20px;text-align:center;">${bCnt}</strong>
                    <button type="button" class="btn-sm btn-primary" data-camp-adj="blue" data-piece-index="${idx}" data-camp-pid="${esc(p.id)}" data-camp-d="1" style="min-height:44px;padding:0 10px;" ${(readOnly || rA.bluePieces.length >= rA.maxPerSide) ? 'disabled' : ''}>＋</button>
                  </div>
                  <div style="display:flex;align-items:center;gap:5px;">
                    <strong style="color:#c2410c;font-size:var(--detail);">🟠 ${esc(rA.campNames.orange)}：</strong>
                    <button type="button" class="btn-sm" data-camp-adj="orange" data-piece-index="${idx}" data-camp-pid="${esc(p.id)}" data-camp-d="-1" style="min-height:44px;padding:0 10px;" ${(readOnly || oCnt <= 0) ? 'disabled' : ''}>－</button>
                    <strong style="min-width:20px;text-align:center;">${oCnt}</strong>
                    <button type="button" class="btn-sm btn-gold" data-camp-adj="orange" data-piece-index="${idx}" data-camp-pid="${esc(p.id)}" data-camp-d="1" style="min-height:44px;padding:0 10px;" ${(readOnly || rA.orangePieces.length >= rA.maxPerSide) ? 'disabled' : ''}>＋</button>
                  </div>
                </div>` : ''}

              <div class="grid-2" style="margin-bottom:0.5rem;">
                <div><label style="font-size:var(--detail);">角色名稱</label><input type="text" data-pa-idx="${idx}" data-pa-f="name" value="${esc(p.name)}" ${dis}></div>
                <div><label style="font-size:var(--detail);">動物／生物種類</label><input type="text" data-pa-idx="${idx}" data-pa-f="species" value="${esc(p.species)}" ${dis}></div>
              </div>
              <div style="display:flex;gap:0.9rem;align-items:center;flex-wrap:wrap;margin-bottom:0.5rem;">
                <div>
                  <div style="font-size:var(--detail);font-weight:700;margin-bottom:3px;">點選 3×3 移動方向：</div>
                  <div class="dir-picker">
                    ${dirKeys3.map(dk => dk === 'C'
                      ? '<button type="button" class="dir-cell center" disabled>★</button>'
                      : `<button type="button" class="dir-cell ${(p.dirs || []).includes(dk) ? 'active' : ''}" data-dir-idx="${idx}" data-dir-k="${dk}" ${dis}>${dirSyms[dk]}</button>`).join('')}
                  </div>
                </div>
                <div style="text-align:center;">
                  <div style="font-size:var(--detail);font-weight:700;color:var(--pine);margin-bottom:3px;">動物棋片面板預覽：</div>
                  <div class="piece-token-preview ${previewCampCls}" style="margin:0 auto;">
                    ${renderPieceDirDots(p.dirs)}
                    ${artThumb ? `<img src="${artThumb}" alt="${esc(p.name)}">` : `<div style="font-size:1.4rem;line-height:1;">${p.isLeader ? '👑' : '🐾'}</div>`}
                    <strong data-pa-preview-name="${idx}" style="font-size:var(--detail);line-height:1.15;">${esc(p.name || '未命名')}</strong>
                  </div>
                </div>
                ${extended ? `<div>
                  <div style="font-size:var(--detail);font-weight:700;margin-bottom:3px;">進階 2 格延伸：</div>
                  <div style="display:flex;gap:4px;flex-wrap:wrap;">
                    ${['N2', 'S2', 'W2', 'E2'].map(dk => `<button type="button" class="btn-sm ${(p.dirs || []).includes(dk) ? 'btn-primary' : ''}" data-dir-idx="${idx}" data-dir-k="${dk}" ${dis}>${dirSyms[dk]}</button>`).join('')}
                  </div>
                </div>` : ''}
              </div>
              <label style="font-size:var(--detail);">設計理由與生態特色：</label>
              <input type="text" data-pa-idx="${idx}" data-pa-f="reason" value="${esc(p.reason || '')}" ${dis}>
            </div>`;
          }).join('')}
        </div>
        ${a.A07 && a.A07 !== 'none' ? `
          <div class="q-block">
            <h4>🏞️ 棋盤特殊地形放置器（${bc.gridLabel}，點選格子切換「${esc(Rules.terrainName(a.A07))}」地形，建議勿封死通道）</h4>
            <div class="board-scroll" tabindex="0" aria-label="棋盤地形，可左右捲動">
            <div class="play-grid terrain-grid" style="--cols:${cols};">
              ${Array.from({ length: rows * cols }).map((_, i) => {
                const r = Math.floor(i / cols), c = i % cols;
                const has = tMap[`${r},${c}`];
                return `<button type="button" class="play-cell ${has ? 'terrain-' + esc(has) : ''}" data-terr-r="${r}" data-terr-c="${c}" ${dis}>
                  ${has ? `<strong>${esc(Rules.terrainName(has))}</strong>` : `<span style="color:#89a;">(${r + 1},${c + 1})</span>`}
                </button>`;
              }).join('')}
            </div></div>
          </div>` : ''}`;
    }

    if (proj.templateId === 'B') {
      const bc = Rules.getBoardConfig(proj);
      const size = bc.mapTilesCount;
      const tiles = proj.components.mapTiles || [];
      while (tiles.length < size) tiles.push({ index: tiles.length + 1, type: 'normal', label: `生態格 ${tiles.length + 1}`, desc: '平安前進' });
      const events = proj.components.events || [];
      return `
        ${renderBoardSizeCustomizer(proj, readOnly)}
        <h3>🗺️ 互動地圖格子編輯器（目前 ${size} 格；點選中間格子可循環切換類型！）</h3>
        <div class="map-editor-grid" style="margin-bottom:1rem;">
          ${tiles.slice(0, size).map((t, i) => `
            <button type="button" class="map-tile-btn t-${esc(t.type)}" data-map-idx="${i}" ${(readOnly || i === 0 || (i === size - 1 && a.B01 !== 'loop')) ? 'disabled' : ''}>
              <strong>#${i + 1} ${esc(t.type)}</strong>
              <span>${esc(t.label)}</span>
            </button>`).join('')}
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.5rem;">
          <h3>🎴 生態事件卡設計表（目前 ${events.length} 張，建議 6～12 張）</h3>
          ${!readOnly && events.length < 12 ? '<button type="button" class="btn-sm btn-primary" id="btn-add-event">➕ 新增事件卡</button>' : ''}
        </div>
        <div class="grid-2">
          ${events.map((ev, idx) => `
            <div class="q-block">
              <div class="q-header"><strong>${esc(ev.id)}</strong>${!readOnly && events.length > 6 ? `<button type="button" class="btn-sm btn-danger" data-del-ev="${idx}">刪除</button>` : ''}</div>
              <div class="grid-2" style="margin-bottom:0.4rem;">
                <div><label style="font-size:var(--detail);">事件名稱</label><input type="text" data-ev-i="${idx}" data-ev-f="name" value="${esc(ev.name)}" ${dis}></div>
                <div><label style="font-size:var(--detail);">效果類型</label>
                  <select data-ev-i="${idx}" data-ev-f="effectType" ${dis}>
                    ${[['gain_resource', '獲得資源'], ['lose_resource', '失去資源'], ['move_forward', '前進格數'], ['move_backward', '後退格數'], ['roll_again', '再擲一次'], ['help_player', '互助共享']].map(([v, l]) => `<option value="${v}" ${ev.effectType === v ? 'selected' : ''}>${l}</option>`).join('')}
                  </select>
                </div>
              </div>
              <label style="font-size:var(--detail);">發生什麼事情？</label>
              <input type="text" data-ev-i="${idx}" data-ev-f="story" value="${esc(ev.story)}" ${dis}>
              <div class="grid-2" style="margin-top:0.4rem;">
                <div><label style="font-size:var(--detail);">遊戲效果文字</label><input type="text" data-ev-i="${idx}" data-ev-f="effectText" value="${esc(ev.effectText)}" ${dis}></div>
                <div><label style="font-size:var(--detail);">生態意義</label><input type="text" data-ev-i="${idx}" data-ev-f="ecoMeaning" value="${esc(ev.ecoMeaning)}" ${dis}></div>
              </div>
            </div>`).join('')}
        </div>`;
    }

    if (proj.templateId === 'C') {
      const roles = Number(a.C01 || 3);
      const budgetPts = Number(a.C04 || 10);
      const tpl = Rules.getTemplate('C');
      const attrOpt = Rules.getOption(tpl, 'C02', a.C02 || 'none');
      const attrTags = (attrOpt && attrOpt.tags && attrOpt.tags.length) ? attrOpt.tags : ['無屬性'];
      const cards = proj.components.cards || [];

      return `
        <h3>⚔️ 動物戰鬥角色卡與「互動式 ${budgetPts} 點能力分配器」</h3>
        <div class="grid-2">
          ${cards.slice(0, roles).map((c, idx) => {
            const sum = Number(c.atk) + Number(c.def) + Number(c.spd);
            const rem = budgetPts - sum;
            return `<div class="q-block">
              <div class="q-header">
                <strong>${esc(c.id)}</strong>
                <span class="badge ${rem === 0 ? 'badge-ok' : 'badge-err'}">總和 ${sum}/${budgetPts}（剩餘 ${rem} 點）</span>
              </div>
              <div class="grid-2" style="margin-bottom:0.5rem;">
                <div><label style="font-size:var(--detail);">角色名稱</label><input type="text" data-cc-i="${idx}" data-cc-f="name" value="${esc(c.name)}" ${dis}></div>
                <div><label style="font-size:var(--detail);">屬性</label>
                  <select data-cc-i="${idx}" data-cc-f="attr" ${dis}>
                    ${attrTags.map(tg => `<option value="${esc(tg)}" ${c.attr === tg ? 'selected' : ''}>${esc(tg)}</option>`).join('')}
                  </select>
                </div>
              </div>
              ${[['atk', '⚔️ 攻擊'], ['def', '🛡️ 防禦'], ['spd', '⚡ 速度']].map(([k, lbl]) => `
                <div class="stat-row">
                  <label>${lbl}</label>
                  <button type="button" class="btn-sm" data-stat-i="${idx}" data-stat-k="${k}" data-stat-d="-1" ${(readOnly || c[k] <= 1) ? 'disabled' : ''}>－</button>
                  <span class="stat-val">${c[k]}</span>
                  <button type="button" class="btn-sm" data-stat-i="${idx}" data-stat-k="${k}" data-stat-d="1" ${(readOnly || rem <= 0) ? 'disabled' : ''}>＋</button>
                  <input type="range" min="1" max="${budgetPts - 2}" value="${c[k]}" data-stat-range-i="${idx}" data-stat-range-k="${k}" ${dis}>
                </div>`).join('')}
              <div class="grid-2" style="margin-top:0.5rem;">
                <div><label style="font-size:var(--detail);">技能名稱</label><input type="text" data-cc-i="${idx}" data-cc-f="skillName" value="${esc(c.skillName || '')}" ${dis}></div>
                <div><label style="font-size:var(--detail);">生態特性理由</label><input type="text" data-cc-i="${idx}" data-cc-f="ecoNote" value="${esc(c.ecoNote || '')}" ${dis}></div>
              </div>
            </div>`;
          }).join('')}
        </div>`;
    }

    if (proj.templateId === 'D') {
      const count = Number(a.D03 || 6);
      const tpl = Rules.getTemplate('D');
      const catOpt = Rules.getOption(tpl, 'D02', a.D02 || 'habitat');
      const cats = (catOpt && catOpt.categories) || ['分類一', '分類二', '分類三'];
      const cards = proj.components.cards || [];
      return `
        <h3>🌿 生態收藏卡設計表（目前 ${count} 種生物，請平均分進 3 大類別）</h3>
        ${a.D05 === 'food_chain' ? '<div class="alert alert-warn">🔬 <strong>食物鏈科學檢查：</strong>請確認類別 1 為「生產者（植物/藻類）」、類別 2 為「初級消費者（草食）」、類別 3 為「次級消費者（肉食）或分解者」！</div>' : ''}
        <div class="grid-2">
          ${cards.slice(0, count).map((c, idx) => `
            <div class="q-block">
              <div class="q-header"><strong>${esc(c.id)}</strong><span class="badge badge-info">${esc(c.category)}</span></div>
              <div class="grid-2" style="margin-bottom:0.4rem;">
                <div><label style="font-size:var(--detail);">生物名稱</label><input type="text" data-dc-i="${idx}" data-dc-f="name" value="${esc(c.name)}" ${dis}></div>
                <div><label style="font-size:var(--detail);">所屬類別</label>
                  <select data-dc-i="${idx}" data-dc-f="category" ${dis}>
                    ${cats.map(ct => `<option value="${esc(ct)}" ${c.category === ct ? 'selected' : ''}>${esc(ct)}</option>`).join('')}
                  </select>
                </div>
              </div>
              <div class="grid-2">
                <div><label style="font-size:var(--detail);">棲地</label><input type="text" data-dc-i="${idx}" data-dc-f="habitat" value="${esc(c.habitat || '')}" ${dis}></div>
                <div><label style="font-size:var(--detail);">生態特性</label><input type="text" data-dc-i="${idx}" data-dc-f="ecoNote" value="${esc(c.ecoNote || '')}" ${dis}></div>
              </div>
            </div>`).join('')}
        </div>`;
    }

    // Template E
    return `
      <h3 id="rescue-roles">🛡️ 救援角色卡（${(proj.components.roles || []).length} 位）</h3>
      <div class="grid-2">
        ${(proj.components.roles || []).map((r, idx) => `
          <div class="q-block">
            <div class="q-header"><strong>${esc(r.id)}</strong></div>
            <label style="font-size:var(--detail);">角色名稱</label>
            <input type="text" data-er-i="${idx}" data-er-f="name" value="${esc(r.name)}" ${dis}>
            <label style="font-size:var(--detail);margin-top:0.35rem;display:block;">特殊能力</label>
            <input type="text" data-er-i="${idx}" data-er-f="ability" value="${esc(r.ability)}" ${dis}>
          </div>`).join('')}
      </div>
      <h3 style="margin-top:0.8rem;">⚠️ 生態危機卡（${(proj.components.crises || []).length} 張；建議總解除成本 12～16 資源）</h3>
      <div class="grid-2">
        ${(proj.components.crises || []).map((cr, idx) => `
          <div class="q-block">
            <div class="q-header"><strong>${esc(cr.id)}</strong><span class="badge badge-warn">解除需 ${cr.resolveCost} 資源</span></div>
            <div class="grid-2">
              <div><label style="font-size:var(--detail);">危機名稱</label><input type="text" data-ec-i="${idx}" data-ec-f="name" value="${esc(cr.name)}" ${dis}></div>
              <div><label style="font-size:var(--detail);">解除資源數 (1–4)</label><input type="number" min="1" max="4" data-ec-i="${idx}" data-ec-f="resolveCost" value="${cr.resolveCost}" ${dis}></div>
            </div>
            <label style="font-size:var(--detail);margin-top:0.35rem;display:block;">登場影響與生態衝擊</label>
            ${Number(cr.healthPenalty)>=4 ? `<label>危機扣血數<input type="number" min="0" data-ec-i="${idx}" data-ec-f="healthPenalty" value="${Number(cr.healthPenalty)}" ${dis}></label>` : ''}
            <input type="text" data-ec-i="${idx}" data-ec-f="immediateEffect"  value="${esc(cr.immediateEffect)}" ${dis}>
          </div>`).join('')}
      </div>`;
  }

  // --- STEP 05: 試玩與修正 + 規則檢查器 + 規則書 + V1/V2/V3 版本管理 ---
  function ruleChecks(proj,check) {
    return `
        <div class="q-header">
          <strong>🔎 規則檢查器（通過 ${check.summary.pass} ／ 建議修改 ${check.summary.warn} ／ 必須修正 ${check.summary.error}）</strong>
          <span class="badge ${check.summary.error ? 'badge-err' : 'badge-ok'}">${check.summary.error ? '有必改項目' : '可進入試玩！'}</span>
        </div>
        ${fixLinks(check,proj)}
        <details><summary>已通過的項目（${check.summary.pass}）</summary>
          ${check.checks.filter(c=>c.level==='pass').map(c=>`<div><span class="badge badge-ok">✔ 通過</span>
            <strong>${esc(c.category)}</strong> ${esc(c.message)}</div>`).join('')}
        </details>
    `;
  }
  function renderStep5(proj, settings, readOnly) {
    if (!state.playSession) state.playSession = Play.createSession(proj);
    const check = Rules.checkRules(proj, settings);
    const rb = Rules.generateRulebook(proj);
    const dis = readOnly ? 'disabled' : '';

    return `
      <div class="q-block" id="rule-checks">${ruleChecks(proj,check)}
      </div>

      <div class="q-block" style="background:#f4faf6;">
        <div class="q-header">
          <strong>🎮 即時動態試玩區（載入你目前的規則與數值！）</strong>
          <div style="display:flex;gap:0.4rem;">
            <button type="button" class="btn-sm" id="btn-reset-play">🔄 重新開局</button>
            <button type="button" class="btn-sm btn-gold" id="btn-proto-from-s5">✂️ 列印紙本試玩原型</button>
          </div>
        </div>
        <div id="playtest-stage">${Play.renderHtml(state.playSession)}</div>
      </div>

      <div class="grid-2">
        <div class="q-block">
          <h3>📝 填寫試玩紀錄與五分量表（對應學習單 05）</h3>
          <div class="grid-2" style="margin-bottom:0.4rem;">
            <div><label style="font-size:var(--detail);">試玩同學</label><input type="text" id="pt-tester" placeholder="例如：設計師 03 號" ${dis}></div>
            <div><label style="font-size:var(--detail);">遊玩時間（分鐘）</label><input type="number" id="pt-mins" value="10" ${dis}></div>
          </div>
          <div class="grid-4" style="margin-bottom:0.4rem;">
            <div><label style="font-size:var(--detail);">規則清楚(1-5)</label><input type="number" min="1" max="5" id="pt-s1" value="4" ${dis}></div>
            <div><label style="font-size:var(--detail);">有趣程度(1-5)</label><input type="number" min="1" max="5" id="pt-s2" value="5" ${dis}></div>
            <div><label style="font-size:var(--detail);">公平程度(1-5)</label><input type="number" min="1" max="5" id="pt-s3" value="4" ${dis}></div>
            <div><label style="font-size:var(--detail);">想再玩(1-5)</label><input type="number" min="1" max="5" id="pt-s4" value="5" ${dis}></div>
          </div>
          <label style="font-size:var(--detail);">最好玩與最不清楚的地方／同學建議：</label>
          <textarea id="pt-suggest" placeholder="記下同學試玩時卡住的地方或建議..." ${dis}></textarea>
          <label style="font-size:var(--detail);">我的反思與 V1→V2 修改內容（必填）：</label>
          <textarea id="pt-reflect" placeholder="我決定修改什麼規則或數值？為什麼？" ${dis}></textarea>
          <div style="display:flex;gap:0.5rem;margin-top:0.5rem;flex-wrap:wrap;">
            <button type="button" class="btn-primary btn-sm" id="btn-add-playtest" ${dis}>💾 儲存試玩紀錄</button>
            <button type="button" class="btn-gold btn-sm" id="btn-bump-version" ${dis}>⬆️ 儲存目前修改並升級版本 (${proj.version === 'V1' ? 'V1→V2' : 'V2→V3'})</button>
          </div>
        </div>

        <div class="q-block">
          <h3>📜 版本演進歷史（目前：${esc(proj.version || 'V1')}）</h3>
          ${(proj.versions || []).map(v => `<div style="border-left:3px solid var(--teal);padding-left:8px;margin-bottom:6px;font-size:var(--detail);">
            <strong>${esc(v.version)}</strong>（${esc(v.date)}）：${esc(v.summary)}
          </div>`).join('')}
          <h4 style="margin-top:0.8rem;">已紀錄的試玩回饋（${(proj.playtests || []).length} 筆）</h4>
          ${(proj.playtests || []).map(pt => `<div style="background:var(--hint);padding:6px 8px;border-radius:8px;margin-bottom:5px;font-size:var(--detail);">
            <strong>${esc(pt.date)}｜${esc(pt.tester)}（${esc(pt.version)}・${pt.minutes}分）</strong>
            ｜ 清楚${pt.scores?.clarity} 有趣${pt.scores?.fun} 公平${pt.scores?.fairness} 再玩${pt.scores?.replay}<br>
            反思修改：${esc(pt.reflection)}
          </div>`).join('') || '<p style="font-size:var(--detail);color:var(--muted);">尚未紀錄試玩，快找同學一起試玩吧！</p>'}
        </div>
      </div>

      <details class="q-block">
        <summary style="cursor:pointer;font-weight:800;">📖 展開自動整理完成的 19 項完整遊戲規則書</summary>
        <div style="margin-top:0.6rem;font-size:0.9rem;">
          ${rb.sections.map(s => `<div style="margin-bottom:6px;"><strong>${s.num}. ${esc(s.title)}：</strong><div style="white-space:pre-line;padding-left:1rem;">${esc(s.content)}</div></div>`).join('')}
        </div>
      </details>`;
  }

  // --- Art Lightbox Preview Modal & iPad/Tablet Touch-Friendly Crop Editor Modal ---
  function renderArtModals(proj, readOnly) {
    const assets = Rules.getRequiredArtAssets(proj);
    let html = '';

    // 1. Click-to-Preview Photo Lightbox Modal
    if (state.previewArtId) {
      const aid = state.previewArtId;
      const meta = assets.find(a => a.id === aid) || { id: aid, name: aid, prompt: '' };
      const up = proj.artAssets?.[aid];
      if (up) {
        const dimTxt = (up.naturalWidth && up.naturalHeight) ? `${up.naturalWidth} × ${up.naturalHeight} px` : '手繪原稿';
        html += `
          <div class="art-modal-backdrop" id="art-lightbox-backdrop" role="dialog" aria-modal="true">
            <div class="art-modal-dialog" style="max-width:600px;">
              <div class="art-modal-header">
                <div>
                  <span class="badge badge-ok">${esc(aid)}</span>
                  <h3 style="margin:0.15rem 0 0;">🖼️ ${esc(meta.name)}（照片預覽）</h3>
                </div>
                <button type="button" class="btn-sm" id="art-lb-close">✕ 關閉</button>
              </div>
              <div class="lightbox-img-frame">
                <img id="art-lb-img" src="${up.thumbDataUrl || ''}" alt="${esc(meta.name)}">
                <div id="art-lb-loading" style="font-size:var(--detail);color:var(--muted);margin-top:4px;">⏳ 載入高解析圖片中...</div>
              </div>
              <div style="font-size:var(--detail);color:var(--muted);margin-bottom:0.75rem;">
                檔案：${esc(up.fileName || aid)} ｜ 原圖尺寸：${esc(dimTxt)} ｜ 更新時間：${esc(Store.formatTime(up.updatedAt))}
              </div>
              <div style="display:flex;gap:0.5rem;flex-wrap:wrap;justify-content:space-between;align-items:center;">
                <button type="button" class="btn-sm" id="art-lb-toggle-orig">
                  ${state.previewArtShowOriginal ? '✂️ 切換看「裁切微調後」效果' : '🖼️ 切換看「未裁切原始拍照圖」'}
                </button>
                <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
                  ${!readOnly ? `<button type="button" class="btn-gold btn-sm" id="art-lb-goto-edit">✂️ 進入裁切微調</button>` : ''}
                  <button type="button" class="btn-primary btn-sm" id="art-lb-close-2">完成關閉</button>
                </div>
              </div>
            </div>
          </div>`;
      }
    }

    // 2. Touch-Friendly Modal Crop & Adjust Editor (works smoothly on iPad / Tablet / Phone / Desktop)
    if (state.editingArtId && !readOnly) {
      const aid = state.editingArtId;
      const meta = assets.find(a => a.id === aid) || { id: aid, name: aid };
      const p = state.editingArtParams || { rotate: 0, zoom: 1, offsetX: 0, offsetY: 0, brightness: 100, contrast: 100, cleanPaperBg: false };
      const thumb = proj.artAssets?.[aid]?.thumbDataUrl || '';
      html += `
        <div class="art-modal-backdrop" id="art-crop-backdrop" role="dialog" aria-modal="true">
          <div class="art-modal-dialog">
            <div class="art-modal-header">
              <div>
                <span class="badge badge-warn">保留高解析原稿・隨時可還原</span>
                <h3 style="margin:0.15rem 0 0;">✂️ 裁切與微調：${esc(aid)}（${esc(meta.name)}）</h3>
              </div>
              <button type="button" class="btn-sm" id="art-edit-close">✕ 取消</button>
            </div>
            <div class="grid-2" style="align-items:start;">
              <div style="text-align:center;">
                <div class="crop-stage-wrap" id="art-crop-stage">
                  <img id="art-edit-preview" src="${thumb}" alt="裁切預覽">
                  <div class="crop-grid-overlay"></div>
                </div>
                <div id="art-crop-status" style="font-size:var(--detail);color:var(--teal);font-weight:700;margin-bottom:0.45rem;">
                  👆 可直接在圖片上用手指拖曳位置，或用右側滑桿微調！
                </div>
                <div style="display:flex;gap:0.4rem;justify-content:center;flex-wrap:wrap;">
                  <button type="button" class="btn-sm" id="art-rot-l">↺ 左轉 90°</button>
                  <button type="button" class="btn-sm" id="art-rot-r">↻ 右轉 90°</button>
                  <button type="button" class="btn-sm" id="art-zoom-out">➖ 縮小</button>
                  <button type="button" class="btn-sm" id="art-zoom-in">➕ 放大</button>
                  <button type="button" class="btn-sm" id="art-revert">↩️ 還原原稿</button>
                </div>
              </div>
              <div>
                <div class="crop-control-row">
                  <div class="crop-ctrl-top"><span>🔍 縮放裁切</span><span id="art-val-zoom">${Math.round(p.zoom * 100)}%</span></div>
                  <input type="range" id="art-zoom" min="0.8" max="2.4" step="0.05" value="${p.zoom}">
                </div>
                <div class="crop-control-row">
                  <div class="crop-ctrl-top"><span>↔️ 水平移動</span><span id="art-val-ox">${p.offsetX}%</span></div>
                  <input type="range" id="art-ox" min="-40" max="40" step="2" value="${p.offsetX}">
                </div>
                <div class="crop-control-row">
                  <div class="crop-ctrl-top"><span>↕️ 垂直移動</span><span id="art-val-oy">${p.offsetY}%</span></div>
                  <input type="range" id="art-oy" min="-40" max="40" step="2" value="${p.offsetY}">
                </div>
                <div class="crop-control-row">
                  <div class="crop-ctrl-top"><span>☀️ 亮度調整</span><span id="art-val-bri">${p.brightness}%</span></div>
                  <input type="range" id="art-bri" min="70" max="140" step="5" value="${p.brightness}">
                </div>
                <div class="crop-control-row">
                  <div class="crop-ctrl-top"><span>🌓 對比度</span><span id="art-val-con">${p.contrast}%</span></div>
                  <input type="range" id="art-con" min="70" max="150" step="5" value="${p.contrast}">
                </div>
                <label style="display:flex;align-items:center;gap:0.5rem;margin:0.55rem 0 0.8rem;cursor:pointer;font-size:0.9rem;">
                  <input type="checkbox" id="art-clean" style="width:22px;min-height:22px;" ${p.cleanPaperBg ? 'checked' : ''}> 輕度去除紙張灰影背景（不改變筆觸）
                </label>
                <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
                  <button type="button" class="btn-primary" id="art-edit-save" style="flex:1;">✅ 套用並儲存調整</button>
                  <button type="button" id="art-edit-cancel-2">取消</button>
                </div>
              </div>
            </div>
          </div>
        </div>`;
    }
    return html;
  }

  // --- STEP 06: 手繪美術素材管理與裁切 ---
  function renderStep6(proj, readOnly) {
    const assets = Rules.getRequiredArtAssets(proj);
    const doneCount = assets.filter(a => proj.artAssets && proj.artAssets[a.id]).length;

    return `
      <div class="alert alert-ok">
        <strong>🎨 手繪原創約定：</strong>所有角色、地圖、事件與封面插畫都必須由你親手繪製（色鉛筆、彩色筆、水彩、蠟筆或平板手繪皆可），本系統<strong>不提供 AI 生成圖片</strong>，完整保留你獨一無二的創作！
      </div>

      <div class="q-block">
        <div class="q-header">
          <strong>📄 第一步：產生你的個人化 A4 手繪學習單（已自動填入角色名稱與數值！）</strong>
        </div>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
          <button type="button" class="btn-primary btn-sm" data-art-ws="grid-4">🖨️ A4 四格大型插畫單（推薦）</button>
          <button type="button" class="btn-sm" data-art-ws="grid-1">🖨️ A4 單張全頁大圖單（封面／棋盤）</button>
          <button type="button" class="btn-sm" data-art-ws="grid-6">🖨️ A4 六格標準插畫單</button>
          <button type="button" class="btn-sm" data-art-ws="grid-9">🖨️ A4 九格小型圖示單</button>
        </div>
      </div>

      <div class="q-block">
        <div class="q-header">
          <strong>🖼️ 第二步：專屬美術素材管理區（已完成 ${doneCount} / ${assets.length} 張；點擊已上傳照片即可放大預覽！）</strong>
          ${!readOnly ? `<label class="btn btn-sm btn-gold" style="margin:0;">📤 多檔批次上傳 (依序填入未完成項目)<input type="file" id="art-batch-upload" accept="image/png,image/jpeg" multiple style="display:none;"></label>` : ''}
        </div>
        <div class="grid-3">
          ${assets.map(a => {
            const up = proj.artAssets && proj.artAssets[a.id];
            const hasImg = !!(up && up.thumbDataUrl);
            return `<div class="panel" data-art-slot="${esc(a.id)}" style="padding:0.75rem;margin:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                <strong>${esc(a.id)}</strong>
                <span class="badge ${up ? 'badge-ok' : 'badge-warn'}">${up ? '✔ 已上傳' : '待繪製'}</span>
              </div>
              <div style="font-weight:700;font-size:0.94rem;">${esc(a.name)}</div>
              <div style="font-size:var(--detail);color:var(--muted);margin-bottom:6px;">${esc(a.prompt)}</div>
              <div class="preview-art-box ${hasImg ? 'clickable' : ''}" ${hasImg ? `data-art-preview="${esc(a.id)}" role="button" tabindex="0" title="點擊放大預覽照片"` : ''} style="height:122px;margin-bottom:6px;">
                ${hasImg ? `<img src="${up.thumbDataUrl}" alt="${esc(a.name)}"><span class="preview-zoom-hint">🔍 點擊預覽</span>` : `<span>尚未上傳手繪原稿<br>（${esc(a.sizeHint)}）</span>`}
              </div>
              ${!readOnly ? `<div style="display:flex;gap:0.35rem;flex-wrap:wrap;">
                <label class="btn btn-sm btn-primary" style="flex:1;margin:0;">📷 拍照/上傳<input type="file" class="art-single-up" data-aid="${esc(a.id)}" accept="image/png,image/jpeg,application/pdf" style="display:none;"></label>
                ${up ? `<button type="button" class="btn-sm btn-gold" data-art-edit="${esc(a.id)}">✂️ 裁切微調</button>` : ''}
              </div>` : ''}
            </div>`;
          }).join('')}
        </div>
      </div>`;
  }

  // --- STEP 07: 完成我的桌遊（成品視覺預覽 + 預算控制）---
  function renderStep7(proj, settings) {
    const budget = Budget.calculate(proj, settings);
    const cards = Exporter.buildCardListForProject(proj);
    const rb = Rules.generateRulebook(proj);
    const po = proj.printOptions || {};
    const readOnly = isReadOnly(proj);
    const dis = readOnly ? 'disabled' : '';

    return `
      <div class="grid-2">
        <div class="q-block" id="budget-settings">
          <h3>💰 出版預算即時試算（目標 ≤ \$${budget.limit} 元）</h3>
          <p style="font-size:var(--detail);color:var(--muted);">${esc(budget.disclaimer)}</p>
          <div style="display:flex;gap:0.6rem;flex-wrap:wrap;margin-bottom:0.7rem;">
            ${budget.specs.boardNeeded ? (() => {
              const bc = Rules.getBoardConfig(proj);
              return `<label style="font-size:var(--detail);">棋盤尺寸：
                <select id="po-board" style="width:auto;min-height:44px;padding:2px 8px;" ${dis}>
                  <option value="A4" ${bc.boardSizeMode === 'A4' ? 'selected' : ''}>A4 (21×29.7cm, \$${settings.unitPrices.boardA4})</option>
                  <option value="A3" ${bc.boardSizeMode === 'A3' ? 'selected' : ''}>A3 (29.7×42cm, \$${settings.unitPrices.boardA3})</option>
                  <option value="CUSTOM" ${bc.boardSizeMode === 'CUSTOM' ? 'selected' : ''}>自訂公分 (${bc.widthCm}×${bc.heightCm}cm)</option>
                </select></label>
                ${bc.boardSizeMode === 'CUSTOM' ? `<span style="display:inline-flex;align-items:center;gap:4px;font-size:var(--detail);">
                  寬 <input type="number" id="po-cm-w" min="12" max="42" value="${bc.widthCm}" style="width:5rem;min-height:44px;padding:0.25rem;text-align:center;" ${dis}> ×
                  高 <input type="number" id="po-cm-h" min="12" max="42" value="${bc.heightCm}" style="width:5rem;min-height:44px;padding:0.25rem;text-align:center;" ${dis}> cm
                </span>` : ''}`;
            })() : ''}
            ${budget.specs.cardCount > 0 ? `<label style="font-size:var(--detail);display:inline-flex;align-items:center;gap:4px;">
              <input type="checkbox" id="po-corner" style="width:18px;min-height:18px;" ${po.cornerRounding ? 'checked' : ''} ${dis}> 卡牌導圓角加工
            </label>` : ''}
          </div>
          <table class="data-table">
            <thead><tr><th>出版品項</th><th style="text-align:right;">預估費用</th></tr></thead>
            <tbody>
              ${budget.items.map(it => `<tr><td>${esc(it.name)}</td><td style="text-align:right;">\$${it.cost}</td></tr>`).join('')}
              <tr style="background:${budget.overBudget ? 'var(--danger-bg)' : 'var(--ok-bg)'};font-weight:800;">
                <td>合計（單套預估）</td>
                <td style="text-align:right;font-size:1.15rem;">\$${budget.total} 元</td>
              </tr>
            </tbody>
          </table>
          ${budget.overBudget ? `<div class="alert alert-err" style="margin-top:0.6rem;"><strong>⚠️ 超出預算建議調整：</strong><ul style="margin:4px 0 0;padding-left:1.2rem;">${budget.suggestions.map(s => `<li>${esc(s)}</li>`).join('')}</ul></div>`
            : `<div class="alert alert-ok" style="margin-top:0.6rem;">✅ 很棒！目前還有 \$${budget.remaining} 元的預算安全空間！</div>`}
        </div>

        <div class="q-block">
          <h3>📦 遊戲盒封面預覽</h3>
          <div style="border:4px solid var(--pine);border-radius:14px;padding:1rem;background:var(--paper);text-align:center;">
            <div style="font-size:var(--detail);color:var(--teal);font-weight:700;">${esc(DATA.common.course.courseName)}</div>
            <h2 style="font-size:1.5rem;margin:0.2rem 0;">${esc(proj.world?.gameName || '我的生態桌遊')}</h2>
            <p style="font-size:var(--detail);color:var(--muted);">${esc(proj.world?.tagline || proj.world?.ecoTopic || '')}</p>
            <div class="preview-art-box ${proj.artAssets?.[`${proj.templateId}-COVER-01`]?.thumbDataUrl ? 'clickable' : ''}" ${proj.artAssets?.[`${proj.templateId}-COVER-01`]?.thumbDataUrl ? `data-art-preview="${esc(proj.templateId + '-COVER-01')}" role="button" tabindex="0"` : ''} style="height:170px;margin:0.6rem 0;">
              ${proj.artAssets?.[`${proj.templateId}-COVER-01`]?.thumbDataUrl
                ? `<img src="${proj.artAssets[`${proj.templateId}-COVER-01`].thumbDataUrl}"><span class="preview-zoom-hint">🔍 點擊預覽</span>`
                : '<span>[封面手繪原稿待上傳：COVER-01]</span>'}
            </div>
            <div style="font-size:var(--detail);font-weight:700;">設計師：${esc(Store.designers(proj))} ｜ ${esc(Rules.getTemplate(proj.templateId).players)} ｜ ${esc(proj.version || 'V1')}</div>
          </div>
        </div>
      </div>

      <div class="q-block">
        <h3>🎴 卡牌與配件成品預覽（${cards.length > 0 ? `顯示前 6 張，全套共 ${cards.length} 張` : '純棋類棋片預覽'}）</h3>
        <div style="display:flex;flex-wrap:wrap;gap:0.85rem;">
          ${cards.length > 0 ? cards.slice(0, 6).map(c => {
            const thumb = proj.artAssets?.[c.assetId]?.thumbDataUrl;
            return `<div class="preview-card-shell" style="border-color:${c.accent};">
              <div style="background:${c.accent};color:#fff;padding:3px 7px;border-radius:6px;font-size:var(--detail);font-weight:700;">${esc(c.badge)}</div>
              <div style="font-weight:800;font-size:1.05rem;margin-top:4px;">${esc(c.title)}</div>
              <div class="preview-art-box ${thumb ? 'clickable' : ''}" ${thumb ? `data-art-preview="${esc(c.assetId)}" role="button" tabindex="0"` : ''}>${thumb ? `<img src="${thumb}"><span class="preview-zoom-hint">🔍</span>` : `<span>[待手繪 ${esc(c.assetId)}]</span>`}</div>
              <div style="font-size:var(--detail);font-weight:700;">${esc(c.subtitle)}</div>
              <div style="font-size:var(--detail);color:var(--teal);">${esc(c.footer)}</div>
            </div>`;
          }).join('') : (() => {
            const rA = Rules.getTemplateARosters(proj);
            const renderTokenCard = (p, campCls, campLbl) => {
              const thumb = proj.artAssets?.[p.id]?.thumbDataUrl;
              return `<div class="preview-card-shell" style="width:185px;min-height:225px;align-items:center;text-align:center;border-color:${campCls === 'p1' ? '#c2410c' : '#1d4ed8'};">
                <strong style="font-size:0.9rem;">${esc(campLbl)}・${p.isLeader ? '👑' : ''}${esc(p.name)}</strong>
                <div class="piece-token-preview ${campCls} ${thumb ? 'clickable' : ''}" ${thumb ? `data-art-preview="${esc(p.id)}" role="button" tabindex="0" style="cursor:zoom-in;" title="點擊放大預覽原稿"` : ''}>
                  ${renderPieceDirDots(p.dirs)}
                  ${thumb ? `<img src="${thumb}" alt="${esc(p.name)}">` : `<div style="font-size:1.45rem;">${p.isLeader ? '👑' : '🐾'}</div>`}
                  <strong style="font-size:var(--detail);">${esc(p.name)}</strong>
                </div>
                <div style="display:flex;align-items:center;gap:6px;margin-top:4px;">
                  ${renderMiniDirGrid(p.dirs)}
                  <div style="font-size:var(--detail);text-align:left;color:var(--teal);font-weight:700;">方向：<br>${esc(formatDirsArrows(p.dirs))}</div>
                </div>
              </div>`;
            };
            if (!rA.isAsymmetric) {
              return rA.bluePieces.map(p => renderTokenCard(p, 'p0', '雙陣營')).join('');
            }
            return [
              ...rA.bluePieces.map(p => renderTokenCard(p, 'p0', rA.campNames.blue)),
              ...rA.orangePieces.map(p => renderTokenCard(p, 'p1', rA.campNames.orange))
            ].join('');
          })()}
        </div>
      </div>

      <details class="q-block">
        <summary style="cursor:pointer;font-weight:800;">📖 規則書最終預覽（共 19 項）</summary>
        <div style="margin-top:0.6rem;font-size:0.9rem;">
          ${rb.sections.map(s => `<div style="margin-bottom:5px;"><strong>${s.num}. ${esc(s.title)}：</strong><span style="white-space:pre-line;">${esc(s.content)}</span></div>`).join('')}
        </div>
      </details>`;
  }

  // Only code-defined targets are used. A child's answer is never treated
  // as a selector. Indexed checks point at the first affected piece/card.
  function fixTarget(c,proj) {
    const i=Number(c.item)||0;
    const question=id=>[3,'[data-rule-block="'+id+'"]'];
    const targets={
      基本資料:[2,'[data-w-field="gameName"]'], 遊戲目標:[2,'[data-w-field="playerGoal"]'],
      生態連結:[2,'[data-w-field="ecoConnection"]'], 個人特色:[2,'[data-feat="diffFromTemplate"]'],
      規則缺漏:question(c.item), 規則矛盾:question(c.item), 屬性用途:question('C06'),
      非對稱陣容:[4,'[data-camp-adj="'+(c.item==='orange'?'orange':'blue')+'"][data-camp-d="1"]'],
      棋盤空間:question('A01'), 首領配置:[4,'[data-pa-leader="'+i+'"]'],
      非對稱平衡:[4,'#a-camp-blue-name'], 角色配置:[4,'[data-pa-leader]'],
      平衡檢查:[4,'[data-dir-idx="'+i+'"]'], 地形檢查:[4,'.terrain-grid'],
      事件卡數量:[4,'#btn-add-event'], 事件比例:[4,proj.components.events?.length ? '[data-ev-f="effectType"]' : '#btn-add-event'],
      節奏檢查:[4,'[data-map-idx="'+i+'"]'],
      數值總和:[4,'[data-stat-range-i="'+i+'"]'], 數值下限:[4,'[data-stat-range-i="'+i+'"]'],
      分類均衡:[4,'[data-dc-f="category"]'], 開局必敗檢查:[4,'[data-ec-i="'+i+'"][data-ec-f="healthPenalty"]'],
      資源供給檢查:[4,'[data-ec-f="resolveCost"]'], 隊員陣容:[4,'#rescue-roles'],
      出版配件上限:question(({B:'B03',C:'C01',D:'D06',E:'E01'})[proj.templateId] || 'A02'),
      出版預算檢查:[7,'#budget-settings'], 試玩驗證:[5,'#pt-tester'], 自訂規則審核:[3,'#custom-rule-notes']
    };
    return targets[c.category];
  }
  function fixLinks(check,proj,includeArt=false) {
    const issues=check.checks.filter(c=>c.level!=='pass').sort((a,b)=>Number(b.level==='error')-Number(a.level==='error'));
    if (includeArt) {
      const missing=Rules.getRequiredArtAssets(proj).filter(a=>!proj.artAssets?.[a.id]);
      if (missing.length) issues.push({level:'warn',category:'手繪圖',
        message:'還有 '+missing.length+' 張待上傳，先看看「'+missing[0].name+'」。', art:missing[0].id});
    }
    if (!issues.length) return '';
    return `<div class="fix-list" aria-label="修改提醒">
      <strong>點紅字或黃字，就能到要修改的地方。</strong>
      ${issues.map(c=>{
        const [step,target]=c.art ? [6,'[data-art-slot="'+CSS.escape(c.art)+'"]'] : fixTarget(c,proj);
        return `<button type="button" class="fix-link fix-${c.level}" data-fix-step="${step}" data-fix-target="${esc(target)}">
          <span><b>${c.level==='error'?'必改':'建議'} · ${esc(c.category)}</b>　${esc(c.message)}</span>
          <span class="fix-arrow">第 ${step} 關 →</span></button>`;
      }).join('')}
    </div>`;
  }
  let returnStep=0, playNotes=null;
  function pointTo(target) {
    document.querySelectorAll('.fix-focus').forEach(el=>el.classList.remove('fix-focus'));
    if (!target) return;
    target.closest('details')?.setAttribute('open','');
    if (!target.matches('input,textarea,select,button,a')) target.tabIndex=-1;
    target.classList.add('fix-focus');
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  }
  function bindFixLinks(root) {
    const body=root.querySelector('#wizard-step-body');
    if (state.step===5 && playNotes) {
      for (const [id,value] of playNotes) {
        const field=document.getElementById(id);
        if (field) field.value=value;
      }
      playNotes=null;
    }
    function visit(step,selector) {
      if (state.step!==step) {
        if (state.step===5) playNotes=Array.from(body.querySelectorAll('input[id^="pt-"],textarea[id^="pt-"]'),el=>[el.id,el.value]);
        state.step=step;
        state.playSession=null;
        state.impactAlert=[];
        render();
      }
      const destination=document.getElementById('wizard-step-body');
      pointTo(destination.querySelector(selector)||destination);
    }
    body.querySelectorAll('[data-fix-step]').forEach(btn=>{
      btn.onclick=()=>{
        const step=Number(btn.dataset.fixStep);
        if (step!==state.step) returnStep=state.step;
        visit(step,btn.dataset.fixTarget);
      };
    });
    const back=root.querySelector('#fix-back');
    if (back) back.onclick=()=>{
      const step=returnStep;
      returnStep=0;
      visit(step,'.fix-list, .q-header');
    };
  }
  // --- STEP 08: 出版與送印 ---
  function renderStep8(proj, settings, readOnly) {
    const check = Rules.checkRules(proj, settings);
    const imp = Exporter.computeImposition(state.printSheet, state.printBleed, 4, 8, 63, 88);
    const specs = Rules.getComponentSpecs(proj);

    return `
      <div class="grid-2">
        <div class="q-block">
          <h3>✅ 出版審核提交</h3>
          <p>目前狀態：<strong>${proj.status === 'approved' ? '🎉 老師已核准出版！' : (proj.status === 'submitted' ? '⏳ 已送交老師審核中' : '📝 設計草稿')}</strong></p>
          ${proj.teacherReview?.feedback ? `<div class="alert alert-info"><strong>👩‍🏫 老師回饋：</strong>${esc(proj.teacherReview.feedback)}</div>` : ''}
          <p>必改 ${check.summary.error} 項　規則建議 ${check.summary.warn} 項　卡牌 ${specs.cardCount} 張</p>
          ${fixLinks(check,proj,true) || '<div class="alert alert-ok">已完成工坊檢查，請和老師一起確認作品。</div>'}
          ${!readOnly ? `<button type="button" class="btn-primary" id="btn-submit-review" ${check.summary.error > 0 ? 'disabled' : ''}>📮 提交給老師進行出版審核</button>` : ''}
        </div>

        <div class="q-block">
          <h3>🖨️ 精準毫米 300 DPI 送印 PDF 輸出</h3>
          <div class="alert alert-warn" style="font-size:var(--detail);">${esc(DATA.pricing.printSpecs.colorSpaceWarning)}</div>
          <div class="grid-2" style="margin-bottom:0.6rem;">
            <div>
              <label style="font-size:var(--detail);"><strong>拼版紙張：</strong></label>
              <select id="s8-sheet">
                <option value="A4" ${state.printSheet === 'A4' ? 'selected' : ''}>A4 (210×297 mm)</option>
                <option value="A3" ${state.printSheet === 'A3' ? 'selected' : ''}>A3 (297×420 mm)</option>
                <option value="SRA3" ${state.printSheet === 'SRA3' ? 'selected' : ''}>SRA3 (320×450 mm)</option>
              </select>
            </div>
            <div>
              <label style="font-size:var(--detail);"><strong>四周出血 (mm)：</strong></label>
              <input type="number" id="s8-bleed" min="0" max="5" value="${state.printBleed}">
            </div>
          </div>
          <p style="font-size:var(--detail);color:var(--teal);font-weight:700;">📐 拼版試算：每張 ${imp.sheetKey} 可精準排入 ${imp.cols}×${imp.rows}＝${imp.perSheet} 張 63×88mm 卡牌（含裁切線與 ${imp.bleedMm}mm 出血；${imp.uprightNote}）。</p>
          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
            ${specs.cardCount > 0 ? `<button type="button" class="btn-primary btn-sm" data-s8-pdf="cards_front">🎴 遊戲卡牌正面 PDF</button>
            <button type="button" class="btn-sm" data-s8-pdf="cards_back">🔁 卡牌背面 PDF（鏡射）</button>` : ''}
            ${specs.boardNeeded ? `<button type="button" class="btn-primary btn-sm" data-s8-pdf="board">🗺️ 棋盤／地圖 PDF</button>` : ''}
            ${Exporter.usesCardMat(proj) ? '<button type="button" class="btn-sm" data-s8-pdf="playmat">A4 放牌墊 PDF（選用）</button>' : ''}
            ${proj.templateId === 'A' ? `<button type="button" class="btn-primary btn-sm" data-s8-pdf="tokens">♟️ 棋片 PDF</button>` : ''}
            <button type="button" class="btn-sm" data-s8-pdf="rulebook">📖 遊戲規則書 PDF</button>
            <button type="button" class="btn-sm" data-s8-pdf="cover">📦 遊戲盒封面 PDF</button>
            <button type="button" class="btn-gold btn-sm" id="btn-s8-backup">💾 匯出完整作品資料包 (JSON)</button>
          </div>
        </div>
      </div>`;
  }

  // ========================================================
  // Bind interactive events per Wizard step
  // ========================================================
  function bindStepEvents(root, proj, settings, readOnly) {
    // STEP 1: preview rules, playtest base template, or select template
    const applyTemplateChoice = (nextTid, advanceToStep2) => {
      if (readOnly) return;
      if (nextTid !== proj.templateId) {
        if (!confirm(`確定要切換為「模板 ${nextTid}」嗎？系統會把你目前的設計備份起來，再載入新模板的預設規則。`)) return;
        proj.componentBackups = proj.componentBackups || {};
        proj.componentBackups[proj.templateId] = { answers: Store.deepClone(proj.answers), components: Store.deepClone(proj.components) };
        const tpl = Rules.getTemplate(nextTid);
        proj.templateId = nextTid;
        if (proj.componentBackups[nextTid]) {
          proj.answers = Store.deepClone(proj.componentBackups[nextTid].answers);
          proj.components = Store.deepClone(proj.componentBackups[nextTid].components);
        } else {
          proj.answers = {};
          tpl.questions.forEach(q => { proj.answers[q.id] = Store.deepClone(q.defaultValue); });
          proj.components = Store.deepClone(tpl.defaultComponents);
        }
        state.impactAlert = [`已切換至模板 ${nextTid}（原本模板內容已安全備份，隨時可切回）。`];
      }
      if (advanceToStep2) {
        state.step = 2;
        if ((proj.currentStep || 1) < 2) proj.currentStep = 2;
      }
      autoSave(proj);
      render();
    };

    root.querySelectorAll('[data-s1-rules]').forEach(btn => {
      btn.onclick = () => {
        openTemplatePreview(btn.dataset.s1Rules, 'rules');
        render();
        setTimeout(() => document.getElementById('tpl-preview-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
      };
    });
    root.querySelectorAll('[data-s1-play]').forEach(btn => {
      btn.onclick = () => {
        openTemplatePreview(btn.dataset.s1Play, 'play');
        render();
        setTimeout(() => document.getElementById('tpl-preview-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
      };
    });
    root.querySelectorAll('[data-pick-tpl]').forEach(btn => {
      btn.onclick = () => applyTemplateChoice(btn.dataset.pickTpl, false);
    });
    if (state.step === 1) {
      bindTemplatePreviewEvents(root, tid => applyTemplateChoice(tid, true));
    }

    // STEP 2
    root.querySelectorAll('[data-w-field]').forEach(el => {
      el.oninput = () => { proj.world[el.dataset.wField] = el.value; autoSave(proj); };
    });
    root.querySelectorAll('[data-w-pill]').forEach(btn => {
      btn.onclick = () => {
        if (readOnly) return;
        proj.world[btn.dataset.wPill] = btn.dataset.val;
        autoSave(proj);
        render();
      };
    });
    root.querySelectorAll('[data-story]').forEach(el => {
      el.oninput = () => { proj.world.story = proj.world.story || {}; proj.world.story[el.dataset.story] = el.value; autoSave(proj); };
    });
    root.querySelectorAll('[data-feat]').forEach(el => {
      el.oninput = () => { proj.world.features = proj.world.features || {}; proj.world.features[el.dataset.feat] = el.value; autoSave(proj); };
    });

    // STEP 3
    root.querySelectorAll('[data-qid]').forEach(btn => {
      btn.onclick = () => {
        if (readOnly) return;
        const qid = btn.dataset.qid, val = btn.dataset.oval, qtype = btn.dataset.qtype;
        let nextVal = val;
        if (qtype === 'multi') {
          const cur = Array.isArray(proj.answers[qid]) ? proj.answers[qid].slice() : [];
          if (val === 'none') nextVal = ['none'];
          else {
            const withoutNone = cur.filter(x => x !== 'none');
            const idx = withoutNone.indexOf(val);
            if (idx >= 0) withoutNone.splice(idx, 1);
            else withoutNone.push(val);
            nextVal = withoutNone.length ? withoutNone : ['none'];
          }
        }
        const impacts = Rules.analyzeChangeImpact(proj, qid, nextVal);
        proj.answers[qid] = nextVal;
        const autoFixes = Rules.applySafeCompatibilityFix(proj);
        state.impactAlert = [...impacts, ...autoFixes];
        autoSave(proj);
        render();
      };
    });
    const crn = document.getElementById('custom-rule-notes');
    if (crn) crn.oninput = () => { proj.customRuleNotes = crn.value; autoSave(proj); };

    // STEP 3 & STEP 4: Custom Board Grid & Physical Size Controls
    const ensureCustomBoard = () => {
      const bc = Rules.getBoardConfig(proj);
      proj.components.customBoard = proj.components.customBoard || { cols: bc.cols, rows: bc.rows, tiles: bc.mapTilesCount, widthCm: bc.widthCm || 25, heightCm: bc.heightCm || 25 };
      proj.printOptions = proj.printOptions || {};
    };
    root.querySelectorAll('[data-bd-preset-a]').forEach(btn => {
      btn.onclick = () => {
        if (readOnly) return;
        const val = btn.dataset.bdPresetA;
        proj.answers.A01 = val;
        if (val === 'custom') ensureCustomBoard();
        const fixes = Rules.applySafeCompatibilityFix(proj);
        if (fixes.length) state.impactAlert = fixes;
        autoSave(proj); render();
      };
    });
    root.querySelectorAll('[data-bd-preset-b]').forEach(btn => {
      btn.onclick = () => {
        if (readOnly) return;
        const val = btn.dataset.bdPresetB;
        proj.answers.B02 = val;
        if (val === 'custom') ensureCustomBoard();
        autoSave(proj); render();
      };
    });
    root.querySelectorAll('[data-bd-adj]').forEach(btn => {
      btn.onclick = () => {
        if (readOnly) return;
        ensureCustomBoard();
        const k = btn.dataset.bdAdj, d = Number(btn.dataset.bdD);
        if (k === 'cols' || k === 'rows') {
          proj.answers.A01 = 'custom';
          const bc = Rules.getBoardConfig(proj);
          const cur = k === 'cols' ? bc.cols : bc.rows;
          proj.components.customBoard[k] = Math.max(3, Math.min(8, cur + d));
        } else if (k === 'tiles') {
          proj.answers.B02 = 'custom';
          const bc = Rules.getBoardConfig(proj);
          proj.components.customBoard.tiles = Math.max(12, Math.min(48, bc.mapTilesCount + d));
        }
        autoSave(proj); render();
      };
    });
    const tilesInp = document.getElementById('bd-tiles-input');
    if (tilesInp) tilesInp.onchange = () => {
      if (readOnly) return;
      ensureCustomBoard();
      proj.answers.B02 = 'custom';
      proj.components.customBoard.tiles = Math.max(12, Math.min(48, Number(tilesInp.value || 24)));
      autoSave(proj); render();
    };
    root.querySelectorAll('[data-bd-size]').forEach(btn => {
      btn.onclick = () => {
        if (readOnly) return;
        ensureCustomBoard();
        const mode = btn.dataset.bdSize;
        proj.printOptions.boardSize = mode;
        if (mode === 'CUSTOM') {
          proj.printOptions.customWidthCm = proj.printOptions.customWidthCm || 25;
          proj.printOptions.customHeightCm = proj.printOptions.customHeightCm || 25;
        }
        autoSave(proj); render();
      };
    });
    const bindCmPair = (idW, idH) => {
      const wEl = document.getElementById(idW), hEl = document.getElementById(idH);
      const apply = () => {
        if (readOnly) return;
        ensureCustomBoard();
        proj.printOptions.boardSize = 'CUSTOM';
        if (wEl) {
          const v = Math.max(12, Math.min(42, Number(wEl.value || 25)));
          proj.printOptions.customWidthCm = v;
          proj.components.customBoard.widthCm = v;
        }
        if (hEl) {
          const v = Math.max(12, Math.min(42, Number(hEl.value || 25)));
          proj.printOptions.customHeightCm = v;
          proj.components.customBoard.heightCm = v;
        }
        autoSave(proj); render();
      };
      if (wEl) wEl.onchange = apply;
      if (hEl) hEl.onchange = apply;
    };
    bindCmPair('bd-cm-w', 'bd-cm-h');
    bindCmPair('po-cm-w', 'po-cm-h');

    // STEP 4: Template A (Symmetric & Asymmetric Camp Roster Controls)
    const ensureCampRosters = () => {
      proj.components.campNames = proj.components.campNames || { blue: '藍方', orange: '橘方' };
      if (!proj.components.campRosters || !Array.isArray(proj.components.campRosters.blue)) {
        const curN = Math.min((proj.components.pieces || []).length, Math.max(1, Number(proj.answers.A02) || 4));
        const initIds = (proj.components.pieces || []).slice(0, curN).map(p => p.id);
        proj.components.campRosters = { blue: initIds.slice(), orange: initIds.slice() };
      }
    };
    const btnSym = document.getElementById('a-mode-sym');
    if (btnSym) btnSym.onclick = () => {
      if (readOnly) return;
      proj.answers.A02 = '4';
      autoSave(proj); render();
    };
    const btnAsym = document.getElementById('a-mode-asym');
    if (btnAsym) btnAsym.onclick = () => {
      if (readOnly) return;
      ensureCampRosters();
      proj.answers.A02 = 'asymmetric';
      autoSave(proj); render();
    };
    const campBlueInp = document.getElementById('a-camp-blue-name');
    if (campBlueInp) campBlueInp.oninput = () => {
      ensureCampRosters();
      proj.components.campNames.blue = campBlueInp.value;
      autoSave(proj);
    };
    const campOrangeInp = document.getElementById('a-camp-orange-name');
    if (campOrangeInp) campOrangeInp.oninput = () => {
      ensureCampRosters();
      proj.components.campNames.orange = campOrangeInp.value;
      autoSave(proj);
    };
    root.querySelectorAll('[data-camp-adj]').forEach(btn => {
      btn.onclick = () => {
        if (readOnly) return;
        ensureCampRosters();
        const side = btn.dataset.campAdj;
        const pid = btn.dataset.campPid;
        const delta = Number(btn.dataset.campD);
        const rA = Rules.getTemplateARosters(proj);
        const arr = proj.components.campRosters[side];
        if (delta > 0) {
          if (arr.length >= rA.maxPerSide) return;
          arr.push(pid);
        } else {
          const rmIdx = arr.lastIndexOf(pid);
          if (rmIdx >= 0) arr.splice(rmIdx, 1);
        }
        autoSave(proj); render();
      };
    });
    root.querySelectorAll('[data-rem-camp]').forEach(btn => {
      btn.onclick = () => {
        if (readOnly) return;
        ensureCampRosters();
        const side = btn.dataset.remCamp;
        const i = Number(btn.dataset.remI);
        proj.components.campRosters[side].splice(i, 1);
        autoSave(proj); render();
      };
    });
    root.querySelectorAll('[data-pa-leader]').forEach(cb => {
      cb.onchange = () => {
        if (readOnly) return;
        proj.components.pieces[Number(cb.dataset.paLeader)].isLeader = cb.checked;
        autoSave(proj); render();
      };
    });
    const addPieceBtn = document.getElementById('a-add-piece-btn');
    if (addPieceBtn) addPieceBtn.onclick = () => {
      if (readOnly) return;
      const list = proj.components.pieces || [];
      if (list.length >= 8) return;
      let nextNum = list.length + 1;
      const existing = new Set(list.map(p => p.id));
      while (existing.has(`A-CHAR-${String(nextNum).padStart(2, '0')}`)) nextNum++;
      list.push({
        id: `A-CHAR-${String(nextNum).padStart(2, '0')}`,
        roleType: '自訂角色',
        name: `新動物 ${nextNum}`,
        species: '自訂生態物種',
        isLeader: false,
        dirs: ['N', 'NW', 'NE'],
        ability: '',
        reason: ''
      });
      autoSave(proj); render();
    };
    root.querySelectorAll('[data-del-piece]').forEach(btn => {
      btn.onclick = () => {
        if (readOnly) return;
        const idx = Number(btn.dataset.delPiece);
        const target = proj.components.pieces[idx];
        if (!target) return;
        if (!confirm(`確定要刪除動物角色「${target.name}」嗎？（會同時從藍／橘方陣容移除）`)) return;
        proj.components.pieces.splice(idx, 1);
        if (proj.components.campRosters) {
          proj.components.campRosters.blue = (proj.components.campRosters.blue || []).filter(id => id !== target.id);
          proj.components.campRosters.orange = (proj.components.campRosters.orange || []).filter(id => id !== target.id);
        }
        autoSave(proj); render();
      };
    });
    root.querySelectorAll('[data-pa-idx]').forEach(el => {
      el.oninput = () => {
        const idx = Number(el.dataset.paIdx);
        proj.components.pieces[idx][el.dataset.paF] = el.value;
        if (el.dataset.paF === 'name') {
          const pn = root.querySelector(`[data-pa-preview-name="${idx}"]`);
          if (pn) pn.textContent = el.value || '未命名';
        }
        autoSave(proj);
      };
    });
    root.querySelectorAll('[data-dir-idx]').forEach(btn => {
      btn.onclick = () => {
        if (readOnly) return;
        const p = proj.components.pieces[Number(btn.dataset.dirIdx)];
        p.dirs = p.dirs || [];
        const k = btn.dataset.dirK;
        const i = p.dirs.indexOf(k);
        if (i >= 0) p.dirs.splice(i, 1); else p.dirs.push(k);
        autoSave(proj);
        render();
      };
    });
    root.querySelectorAll('[data-terr-r]').forEach(btn => {
      btn.onclick = () => {
        if (readOnly) return;
        const r = Number(btn.dataset.terrR), c = Number(btn.dataset.terrC);
        proj.components.terrainCells = proj.components.terrainCells || [];
        const idx = proj.components.terrainCells.findIndex(tc => tc.r === r && tc.c === c);
        if (idx >= 0) proj.components.terrainCells.splice(idx, 1);
        else proj.components.terrainCells.push({ r, c, type: proj.answers.A07 });
        autoSave(proj);
        render();
      };
    });

    // STEP 4: Template B
    const cycleMapTypes = [
      ['normal', '林間小徑', '平安前進'],
      ['resource', '生態採集點', '獲得 1 個資源'],
      ['event', '生態事件', '抽 1 張事件卡'],
      ['forward', '生態廊道', '順風前進 2 格'],
      ['backward', '泥濘路段', '後退 2 格'],
      ['reward', '保育補給站', '獲得 2 個資源'],
      ['crisis', '污染危機區', '失 1 資源或退 1 格'],
      ['rest', '賞鳥休息屋', '觀察生態休息 1 回合']
    ];
    root.querySelectorAll('[data-map-idx]').forEach(btn => {
      btn.onclick = () => {
        if (readOnly) return;
        const tile = proj.components.mapTiles[Number(btn.dataset.mapIdx)];
        const curIdx = cycleMapTypes.findIndex(x => x[0] === tile.type);
        const nxt = cycleMapTypes[(curIdx + 1) % cycleMapTypes.length];
        tile.type = nxt[0]; tile.label = nxt[1]; tile.desc = nxt[2];
        autoSave(proj);
        render();
      };
    });
    root.querySelectorAll('[data-ev-i]').forEach(el => {
      const handler = () => { proj.components.events[Number(el.dataset.evI)][el.dataset.evF] = el.value; autoSave(proj); };
      el.oninput = handler; el.onchange = handler;
    });
    const addEv = document.getElementById('btn-add-event');
    if (addEv) addEv.onclick = () => {
      const n = proj.components.events.length + 1;
      proj.components.events.push({ id: `B-EVENT-${String(n).padStart(2, '0')}`, name: `新事件 ${n}`, story: '', effectType: 'gain_resource', effectValue: 1, effectText: '獲得 1 個資源', ecoMeaning: '' });
      autoSave(proj); render();
    };
    root.querySelectorAll('[data-del-ev]').forEach(btn => {
      btn.onclick = () => { proj.components.events.splice(Number(btn.dataset.delEv), 1); autoSave(proj); render(); };
    });

    // STEP 4: Template C (Stat allocator enforcing budget!)
    root.querySelectorAll('[data-cc-i]').forEach(el => {
      const h = () => { proj.components.cards[Number(el.dataset.ccI)][el.dataset.ccF] = el.value; autoSave(proj); };
      el.oninput = h; el.onchange = h;
    });
    const budgetPtsC = Number(proj.answers.C04 || 10);
    root.querySelectorAll('[data-stat-i]').forEach(btn => {
      btn.onclick = () => {
        if (readOnly) return;
        const c = proj.components.cards[Number(btn.dataset.statI)];
        const k = btn.dataset.statK, d = Number(btn.dataset.statD);
        const sum = Number(c.atk) + Number(c.def) + Number(c.spd);
        if (d > 0 && sum >= budgetPtsC) return;
        if (d < 0 && c[k] <= 1) return;
        c[k] = Number(c[k]) + d;
        autoSave(proj); render();
      };
    });
    root.querySelectorAll('[data-stat-range-i]').forEach(inp => {
      inp.oninput = () => {
        const c = proj.components.cards[Number(inp.dataset.statRangeI)];
        const k = inp.dataset.statRangeK;
        const others = (k !== 'atk' ? Number(c.atk) : 0) + (k !== 'def' ? Number(c.def) : 0) + (k !== 'spd' ? Number(c.spd) : 0);
        const maxAllowed = Math.max(1, budgetPtsC - others);
        c[k] = Math.min(maxAllowed, Math.max(1, Number(inp.value)));
        autoSave(proj); render();
      };
    });

    // STEP 4: Template D & E
    root.querySelectorAll('[data-dc-i]').forEach(el => {
      const h = () => { proj.components.cards[Number(el.dataset.dcI)][el.dataset.dcF] = el.value; autoSave(proj); };
      el.oninput = h; el.onchange = h;
    });
    root.querySelectorAll('[data-er-i]').forEach(el => {
      el.oninput = () => { proj.components.roles[Number(el.dataset.erI)][el.dataset.erF] = el.value; autoSave(proj); };
    });
    root.querySelectorAll('[data-ec-i]').forEach(el => {
      el.oninput = () => {
        const v = ['resolveCost','healthPenalty'].includes(el.dataset.ecF) ? Number(el.value || 2) : el.value;
        proj.components.crises[Number(el.dataset.ecI)][el.dataset.ecF] = v;
        autoSave(proj);
      };
    });

    // STEP 5: Playtest interactions
    const stage = document.getElementById('playtest-stage');
    if (stage) {
      stage.onclick = e => {
        const b = e.target.closest('[data-pt-act]');
        if (!b || b.disabled) return;
        Play.handleAction(state.playSession, b.dataset, () => {
          stage.innerHTML = Play.renderHtml(state.playSession);
          decorateBoard(proj);
        });
      };
    }
    const rstPlay = document.getElementById('btn-reset-play');
    if (rstPlay) rstPlay.onclick = () => { state.playSession = Play.createSession(proj); render(); };
    const proto5 = document.getElementById('btn-proto-from-s5');
    if (proto5) proto5.onclick = () => Art.printPersonalizedPrototype(proj);

    const addPt = document.getElementById('btn-add-playtest');
    if (addPt) addPt.onclick = () => {
      const tester = document.getElementById('pt-tester').value.trim();
      const reflect = document.getElementById('pt-reflect').value.trim();
      if (!tester || !reflect) { alert('請至少填寫「試玩同學」與「我的反思與修改內容」！'); return; }
      proj.playtests = proj.playtests || [];
      proj.playtests.unshift({
        date: new Date().toISOString().slice(0, 10),
        tester,
        version: proj.version || 'V1',
        minutes: Number(document.getElementById('pt-mins').value || 10),
        suggestions: document.getElementById('pt-suggest').value.trim(),
        reflection: reflect,
        scores: {
          clarity: Number(document.getElementById('pt-s1').value || 4),
          fun: Number(document.getElementById('pt-s2').value || 4),
          fairness: Number(document.getElementById('pt-s3').value || 4),
          replay: Number(document.getElementById('pt-s4').value || 4)
        }
      });
      autoSave(proj);
      alert('已儲存試玩與修改紀錄！');
      render();
    };
    const bumpBtn = document.getElementById('btn-bump-version');
    if (bumpBtn) bumpBtn.onclick = () => {
      const nxt = proj.version === 'V1' ? 'V2' : 'V3';
      const note = prompt(`請簡短寫下升級到 ${nxt} 修改了什麼：`, '依同學試玩回饋微調規則與數值');
      if (!note) return;
      Store.recordVersionSnapshot(proj, nxt, note);
      autoSave(proj);
      render();
    };

    // STEP 6: Art worksheets & uploads & crop editor
    root.querySelectorAll('[data-art-ws]').forEach(btn => {
      btn.onclick = () => Art.printPersonalizedArtWorksheet(proj, btn.dataset.artWs);
    });
    root.querySelectorAll('.art-single-up').forEach(inp => {
      inp.onchange = async () => {
        const f = inp.files[0];
        if (!f) return;
        try {
          await Art.uploadAssetFile(proj, inp.dataset.aid, f, state.session);
          render();
        } catch (err) { alert(err.message); }
      };
    });
    const batchUp = document.getElementById('art-batch-upload');
    if (batchUp) {
      batchUp.onchange = async () => {
        const files = Array.from(batchUp.files || []);
        const missing = Rules.getRequiredArtAssets(proj).filter(a => !proj.artAssets?.[a.id]);
        for (let i = 0; i < Math.min(files.length, missing.length); i++) {
          await Art.uploadAssetFile(proj, missing[i].id, files[i], state.session);
        }
        render();
      };
    }
    root.querySelectorAll('[data-art-preview]').forEach(el => {
      el.onclick = () => {
        state.previewArtId = el.dataset.artPreview;
        state.previewArtShowOriginal = false;
        render();
      };
    });
    root.querySelectorAll('[data-art-edit]').forEach(btn => {
      btn.onclick = () => {
        state.previewArtId = null;
        state.editingArtId = btn.dataset.artEdit;
        state.editingArtParams = Store.deepClone(proj.artAssets?.[state.editingArtId]?.editParams || { rotate: 0, zoom: 1, offsetX: 0, offsetY: 0, brightness: 100, contrast: 100, cleanPaperBg: false });
        render();
      };
    });

    // Bind Photo Lightbox Preview Modal
    if (state.previewArtId) {
      const aid = state.previewArtId;
      const closeLb = () => { state.previewArtId = null; state.previewArtShowOriginal = false; render(); };
      const bd = document.getElementById('art-lightbox-backdrop');
      if (bd) bd.onclick = e => { if (e.target === bd) closeLb(); };
      const c1 = document.getElementById('art-lb-close');
      const c2 = document.getElementById('art-lb-close-2');
      if (c1) c1.onclick = closeLb;
      if (c2) c2.onclick = closeLb;
      const togBtn = document.getElementById('art-lb-toggle-orig');
      if (togBtn) {
        togBtn.onclick = () => {
          state.previewArtShowOriginal = !state.previewArtShowOriginal;
          render();
        };
      }
      const goEdit = document.getElementById('art-lb-goto-edit');
      if (goEdit) {
        goEdit.onclick = () => {
          state.previewArtId = null;
          state.editingArtId = aid;
          state.editingArtParams = Store.deepClone(proj.artAssets?.[aid]?.editParams || { rotate: 0, zoom: 1, offsetX: 0, offsetY: 0, brightness: 100, contrast: 100, cleanPaperBg: false });
          render();
        };
      }
      // Upgrade lightbox image to full-resolution from IndexedDB or Google Drive
      (async () => {
        const loadingEl = document.getElementById('art-lb-loading');
        const imgEl = document.getElementById('art-lb-img');
        try {
          const rec = await Store.getArtBlob(proj.id, aid);
          if (state.previewArtId !== aid) return;
          const fullUrl = state.previewArtShowOriginal
            ? (rec && (rec.originalDataUrl || rec.editedDataUrl))
            : (rec && (rec.editedDataUrl || rec.originalDataUrl));
          if (fullUrl && imgEl) imgEl.src = fullUrl;
          if (loadingEl) loadingEl.textContent = fullUrl
            ? (state.previewArtShowOriginal ? '目前顯示：未裁切原始高解析照片' : '目前顯示：裁切微調後成品效果（高解析）')
            : '目前顯示：縮圖預覽（高解析原圖請重新上傳或連網同步）';
        } catch (_) {
          if (loadingEl) loadingEl.textContent = '目前顯示：縮圖預覽';
        }
      })();
    }

    // Bind iPad/Tablet Touch-Friendly Crop Editor Modal
    if (state.editingArtId) {
      const aid = state.editingArtId;
      let cachedSourceUrl = null;
      let renderTicket = 0;

      const updateLabels = () => {
        const p = state.editingArtParams;
        const setTxt = (id, t) => { const e = document.getElementById(id); if (e) e.textContent = t; };
        const setVal = (id, v) => { const e = document.getElementById(id); if (e) e.value = String(v); };
        setTxt('art-val-zoom', `${Math.round(p.zoom * 100)}%`);
        setTxt('art-val-ox', `${p.offsetX > 0 ? '+' : ''}${p.offsetX}%`);
        setTxt('art-val-oy', `${p.offsetY > 0 ? '+' : ''}${p.offsetY}%`);
        setTxt('art-val-bri', `${p.brightness}%`);
        setTxt('art-val-con', `${p.contrast}%`);
        setVal('art-zoom', p.zoom);
        setVal('art-ox', p.offsetX);
        setVal('art-oy', p.offsetY);
        setVal('art-bri', p.brightness);
        setVal('art-con', p.contrast);
      };

      const ensureSourceUrl = async () => {
        if (cachedSourceUrl) return cachedSourceUrl;
        const statusEl = document.getElementById('art-crop-status');
        if (statusEl) statusEl.textContent = '⏳ 正在載入高解析原稿...';
        const rec = await Store.getArtBlob(proj.id, aid);
        cachedSourceUrl = (rec && (rec.originalDataUrl || rec.editedDataUrl)) || proj.artAssets?.[aid]?.thumbDataUrl || '';
        if (statusEl) {
          statusEl.textContent = (rec && rec.originalDataUrl)
            ? '👆 可直接在圖片上用手指拖曳位置，或用右側滑桿微調！'
            : '⚠️ 目前以縮圖模式預覽微調（如需最高印刷畫質，建議重新拍照上傳）';
        }
        return cachedSourceUrl;
      };

      const updatePreviewLive = async () => {
        updateLabels();
        const myTicket = ++renderTicket;
        const srcUrl = await ensureSourceUrl();
        if (!srcUrl || state.editingArtId !== aid || myTicket !== renderTicket) return;
        try {
          const url = await Art.renderEditedImage(srcUrl, state.editingArtParams, 360, 360);
          if (myTicket !== renderTicket) return;
          const imgEl = document.getElementById('art-edit-preview');
          if (imgEl) imgEl.src = url;
        } catch (_) {}
      };

      const closeCrop = () => { state.editingArtId = null; render(); };
      const bd = document.getElementById('art-crop-backdrop');
      if (bd) bd.onclick = e => { if (e.target === bd) closeCrop(); };
      document.getElementById('art-edit-close').onclick = closeCrop;
      const c2 = document.getElementById('art-edit-cancel-2');
      if (c2) c2.onclick = closeCrop;

      document.getElementById('art-rot-l').onclick = () => { state.editingArtParams.rotate = (state.editingArtParams.rotate - 90) % 360; updatePreviewLive(); };
      document.getElementById('art-rot-r').onclick = () => { state.editingArtParams.rotate = (state.editingArtParams.rotate + 90) % 360; updatePreviewLive(); };
      document.getElementById('art-zoom-out').onclick = () => {
        state.editingArtParams.zoom = Math.max(0.8, Math.round((state.editingArtParams.zoom - 0.15) * 100) / 100);
        updatePreviewLive();
      };
      document.getElementById('art-zoom-in').onclick = () => {
        state.editingArtParams.zoom = Math.min(2.4, Math.round((state.editingArtParams.zoom + 0.15) * 100) / 100);
        updatePreviewLive();
      };
      document.getElementById('art-revert').onclick = () => {
        state.editingArtParams = { rotate: 0, zoom: 1, offsetX: 0, offsetY: 0, brightness: 100, contrast: 100, cleanPaperBg: false };
        const clEl = document.getElementById('art-clean');
        if (clEl) clEl.checked = false;
        updatePreviewLive();
      };

      const bindRange = (id, key, isFloat) => {
        const el = document.getElementById(id);
        if (el) {
          const onChange = () => { state.editingArtParams[key] = isFloat ? parseFloat(el.value) : Number(el.value); updatePreviewLive(); };
          el.oninput = onChange;
          el.onchange = onChange;
        }
      };
      bindRange('art-zoom', 'zoom', true); bindRange('art-ox', 'offsetX'); bindRange('art-oy', 'offsetY'); bindRange('art-bri', 'brightness'); bindRange('art-con', 'contrast');
      const cl = document.getElementById('art-clean');
      if (cl) cl.onchange = () => { state.editingArtParams.cleanPaperBg = cl.checked; updatePreviewLive(); };

      // Direct finger/mouse drag-to-pan on the preview box for iPad!
      const stageEl = document.getElementById('art-crop-stage');
      if (stageEl) {
        let dragging = false, startX = 0, startY = 0, baseOX = 0, baseOY = 0;
        stageEl.onpointerdown = e => {
          dragging = true;
          startX = e.clientX; startY = e.clientY;
          baseOX = state.editingArtParams.offsetX || 0;
          baseOY = state.editingArtParams.offsetY || 0;
          try { stageEl.setPointerCapture(e.pointerId); } catch (_) {}
        };
        stageEl.onpointermove = e => {
          if (!dragging) return;
          const rect = stageEl.getBoundingClientRect();
          const dx = Math.round(((e.clientX - startX) / rect.width) * 100);
          const dy = Math.round(((e.clientY - startY) / rect.height) * 100);
          state.editingArtParams.offsetX = Math.max(-40, Math.min(40, baseOX + dx));
          state.editingArtParams.offsetY = Math.max(-40, Math.min(40, baseOY + dy));
          updatePreviewLive();
        };
        const stopDrag = () => { dragging = false; };
        stageEl.onpointerup = stopDrag;
        stageEl.onpointercancel = stopDrag;
      }

      const saveBtn = document.getElementById('art-edit-save');
      saveBtn.onclick = async () => {
        saveBtn.disabled = true;
        saveBtn.textContent = '⏳ 正在套用並儲存...';
        try {
          await Art.updateAssetEdits(proj, aid, state.editingArtParams, state.session);
          state.editingArtId = null;
          render();
        } catch (err) {
          alert('套用調整失敗：' + (err && err.message ? err.message : String(err)));
          saveBtn.disabled = false;
          saveBtn.textContent = '✅ 套用並儲存調整';
        }
      };

      // Immediately render live preview on modal open
      updatePreviewLive();
    }

    // STEP 7: Print options
    const poBoard = document.getElementById('po-board');
    if (poBoard) poBoard.onchange = () => {
      proj.printOptions = proj.printOptions || {};
      proj.printOptions.boardSize = poBoard.value;
      if (poBoard.value === 'CUSTOM') {
        proj.printOptions.customWidthCm = proj.printOptions.customWidthCm || 25;
        proj.printOptions.customHeightCm = proj.printOptions.customHeightCm || 25;
      }
      autoSave(proj); render();
    };
    const poCorner = document.getElementById('po-corner');
    if (poCorner) poCorner.onchange = () => { proj.printOptions = proj.printOptions || {}; proj.printOptions.cornerRounding = poCorner.checked; autoSave(proj); render(); };

    // STEP 8: Submit & PDF Export
    const subBtn = document.getElementById('btn-submit-review');
    if (subBtn) subBtn.onclick = () => {
      proj.status = 'submitted';
      proj.teacherReview = proj.teacherReview || { history: [] };
      proj.teacherReview.status = 'submitted';
      autoSave(proj);
      alert('🎉 已送交給老師審核！老師可以在教師管理後台查看你的完整設計與成品預覽。');
      render();
    };
    const s8s = document.getElementById('s8-sheet');
    if (s8s) s8s.onchange = () => { state.printSheet = s8s.value; render(); };
    const s8b = document.getElementById('s8-bleed');
    if (s8b) s8b.onchange = () => { state.printBleed = Number(s8b.value || 3); render(); };
    root.querySelectorAll('[data-s8-pdf]').forEach(btn => {
      btn.onclick = async () => {
        btn.disabled = true;
        const orig = btn.textContent;
        btn.textContent = '⏳ 產生 300 DPI PDF 中...';
        try {
          await Exporter.exportPdf(btn.dataset.s8Pdf, proj, { sheetKey: state.printSheet, bleedMm: state.printBleed });
        } finally { btn.disabled = false; btn.textContent = orig; }
      };
    });
    const bkBtn = document.getElementById('btn-s8-backup');
    if (bkBtn) bkBtn.onclick = async () => {
      const bundle = await Store.exportProjectBundle(proj);
      Exporter.triggerDownload(new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }), `${proj.studentCode}_${proj.world?.gameName || '桌遊'}_完整備份.json`);
    };
  }

  document.getElementById('brand-home').onclick = () => go('home');
  document.getElementById('brand-home').onkeydown = event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      go('home');
    }
  };
  if (Cloud) {
    Cloud.absorbUrlParam();
    Cloud.onStatusChange(() => {
      const el = document.getElementById('top-cloud-badge');
      if (el) {
        const tmp = document.createElement('div');
        tmp.innerHTML = renderCloudPillHtml();
        if (tmp.firstElementChild) el.replaceWith(tmp.firstElementChild);
      }
    });
  }
  render();
  if (Cloud && Cloud.isConfigured()) {
    if (state.session && state.session.role === 'teacher') {
      const tpin = Store.loadTeacherSettings().teacherPin || 'admin';
      Cloud.teacherLoadAll(tpin).then(res => {
        if (res && res.ok) render();
      });
    } else {
      Cloud.bootstrapPublic().then(res => {
        if (res && res.ok && (state.view === 'login' || state.view === 'home')) {
          render();
        }
        Cloud.flushPendingQueue();
      });
    }
  }
})();
