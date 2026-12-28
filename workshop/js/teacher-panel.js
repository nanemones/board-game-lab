'use strict';
/**
 * teacher-panel.js — 獨立教師管理後台
 * 1. 全班學生進度總覽（支援班別篩選）
 * 2. 班別與學生名單管理（新增班別、新增學生、線上編輯代號/姓名/密碼/班別、CSV/Excel 批次匯入與匯出）
 * 3. 作品審核（檢視規則、試玩、美術原稿、回饋、退回、核可自訂規則、改錯字留紀錄、核准出版）
 * 4. 模板與設計自由度設定
 * 5. 出版預算與廠商單價設定
 * 6. 全班統計、CSV 匯出與批次／合併送印 PDF
 */
(function () {
  const DATA = window.WORKSHOP_DATA;
  const PRECREATED_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1dMInAWVEr-g_SIysUxznJbCM1Qp4qFWWtf0A682fsEg/edit';
  let activeTab = 'overview';
  let reviewingId = null;
  let filterClass = 'ALL';
  let showTrash = false;
  let rosterClassFilter = 'ALL';
  let exportClassFilter = 'ALL';
  let batchSheet = 'A3';
  let batchBleed = 3;
  let selectedForPrint = null;

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function statusBadge(st) {
    const map = {
      draft: '<span class="badge badge-info">設計中</span>',
      submitted: '<span class="badge badge-warn">待老師審核</span>',
      revision: '<span class="badge badge-err">退回修改</span>',
      approved: '<span class="badge badge-ok">已核准出版</span>'
    };
    return map[st] || map.draft;
  }

  function render(container, session, onExit) {
    const settings = window.WorkshopStore.loadTeacherSettings();
    const records = window.WorkshopStore.loadAllProjects();
    const allProjects = records.filter(p=>!window.WorkshopStore.isTrashed(p));
    const trash = records.filter(window.WorkshopStore.isTrashed);
    trash.forEach(p=>selectedForPrint?.delete(p.id));

    const tabBtns = [
      ['overview', '📋 學生進度總覽'],
      ['collaboration', '🤝 共同創作'],
      ['roster', '👥 班別與學生名單'],
      ['cloud', '☁️ 雲端同步設定'],
      ['review', '🔍 作品審核區'],
      ['templates', '🎛️ 模板與權限設定'],
      ['pricing', '💰 預算與單價設定'],
      ['export', '🖨️ 全班統計與批次送印']
    ].map(([id, lbl]) => `<button type="button" class="tab-btn ${activeTab === id ? 'active' : ''}" data-t-tab="${id}">${lbl}</button>`).join('');

    let body = '';
    if (activeTab === 'overview') body = renderOverview(allProjects, settings, trash);
    else if (activeTab === 'collaboration') body = '<section id="team-panel"></section>';
    else if (activeTab === 'roster') body = renderRosterManager(settings);
    else if (activeTab === 'cloud') body = renderCloudConfig(settings);
    else if (activeTab === 'review') body = renderReview(allProjects, settings);
    else if (activeTab === 'templates') body = renderTemplatesConfig(settings);
    else if (activeTab === 'pricing') body = renderPricingConfig(settings);
    else body = renderBatchExport(allProjects, settings);

    const Cloud = window.CloudSync;
    const cloudOn = Cloud && Cloud.isConfigured();

    container.innerHTML = `
      <div class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.6rem;margin-bottom:0.8rem;">
          <div>
            <span class="badge ${cloudOn ? 'badge-ok' : 'badge-warn'}">${cloudOn ? '☁️ Google 試算表雲端已連線' : '💾 本機離線模式（尚未跨裝置同步）'}</span>
            <h2 style="margin:0.2rem 0 0;">🏫 教師管理後台（${esc(DATA.common.course.courseName)}）</h2>
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            ${cloudOn ? '<button type="button" class="btn-primary btn-sm" id="t-cloud-refresh-btn">🔄 同步全班最新進度</button>' : '<button type="button" class="btn-gold btn-sm" id="t-goto-cloud-btn">☁️ 立即設定雲端同步（讓全班 iPad 看得到班別）</button>'}
            <button type="button" class="btn-sm" id="t-export-all-json">💾 匯出全班資料備份 JSON</button>
            <button type="button" class="btn-sm" id="t-exit-btn">← 返回首頁</button>
          </div>
        </div>
        ${cloudOn
          ? `<div class="alert alert-ok" style="font-size:var(--detail);">
              <strong>☁️ 雲端即時同步已啟用：</strong>您在此新增或編輯的班別、學生名單、審核結果會<strong>自動寫入您的私人 Google 試算表</strong>（不公開在 GitHub），全班 14 台 iPad 與其他瀏覽器皆可即時登入與同步作品！
            </div>`
          : `<div class="alert alert-warn" style="font-size:var(--detail);">
              <strong>⚠️ 目前僅儲存在這台瀏覽器本機空間：</strong>如果您要讓<strong>其他瀏覽器或全班 14 台學校 iPad</strong> 都看得到您新增的班別與學生帳號，請點上方「☁️ 雲端同步設定」完成 2 分鐘 Google 試算表串接！
            </div>`}
        <div class="tabs">${tabBtns}</div>
        <div id="teacher-tab-body">${body}</div>
      </div>`;

    bindEvents(container, session, settings, allProjects, onExit, trash);
  }

  function renderOverview(projects, settings, trash) {
    const classes = settings.classes || ['生態選修A班'];
    const filtered = showTrash ? trash : projects.filter(p => {
      if (filterClass === 'ALL') return true;
      if (filterClass === 'STUDENTS') return !p.isDemo;
      if (filterClass === 'DEMO') return !!p.isDemo;
      return !p.isDemo && (p.className || '生態選修A班') === filterClass;
    });

    const rows = filtered.map(p => {
      const check = window.RulesEngine.checkRules(p, settings);
      const artList = window.RulesEngine.getRequiredArtAssets(p);
      const artDone = artList.filter(a => p.artAssets && p.artAssets[a.id]).length;
      const budget = window.BudgetEngine.calculate(p, settings);
      const st = p.teacherReview?.status || p.status || 'draft';
      const clsLabel = p.isDemo ? '<span class="badge badge-adv">示範</span>' : `<span class="badge badge-info">${esc(p.className || '未分班')}</span>`;
      return `<tr>
        <td>${clsLabel}</td>
        <td><strong>${esc(p.studentCode)}</strong><br><span style="font-size:var(--detail);color:var(--muted);">${esc(window.WorkshopStore.designers(p))}</span></td>
        <td><strong>${esc(p.world?.gameName || '未命名')}</strong><br><span style="font-size:var(--detail);">版本 ${esc(p.version || 'V1')}</span></td>
        <td>模板 ${esc(p.templateId)}</td>
        <td>第 ${p.currentStep || 1} 關</td>
        <td data-heading="規則檢查"><span class="badge ${check.summary.error ? 'badge-err' : 'badge-ok'}">過${check.summary.pass}/警${check.summary.warn}/錯${check.summary.error}</span></td>
        <td data-heading="試玩">${(p.playtests || []).length} 次</td>
        <td data-heading="美術進度">${artDone} / ${artList.length}</td>
        <td data-heading="預估成本"><strong style="color:${budget.overBudget ? 'var(--danger)' : 'var(--ok)'};">\$${budget.total}</strong></td>
        <td>${statusBadge(st)}</td>
        <td data-heading="最後更新" style="font-size:var(--detail);">${esc(window.WorkshopStore.formatTime(p.updatedAt)).replace(' ','<br>')}</td>
        <td><div class="work-actions">
          ${showTrash ? `<button type="button" class="btn-sm btn-primary" data-restore-work="${esc(p.id)}">還原</button>` :
            `<button type="button" class="btn-sm btn-primary" data-review-id="${esc(p.id)}">審核</button>
            ${p.isDemo ? '' : `<button type="button" class="btn-sm btn-danger" data-trash-work="${esc(p.id)}">刪除</button>`}`}
        </div></td>
      </tr>`;
    }).join('');

    return `
      <div style="display:flex;align-items:center;gap:0.6rem;flex-wrap:wrap;margin-bottom:0.8rem;">
        ${showTrash ? `<strong>回收桶（${trash.length} 件）</strong>${trash.length ? '還原後，原作者和組員就能再次開啟作品。' : ''}` : `
        <label for="t-overview-class-filter" style="font-weight:700;">篩選班別</label>
        <select id="t-overview-class-filter" style="width:auto;min-width:180px;">
          <option value="ALL" ${filterClass === 'ALL' ? 'selected' : ''}>全部班別＋示範（${projects.length} 件）</option>
          <option value="STUDENTS" ${filterClass === 'STUDENTS' ? 'selected' : ''}>只看學生作品（${projects.filter(p=>!p.isDemo).length} 件）</option>
          ${classes.map(c => `<option value="${esc(c)}" ${filterClass === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          <option value="DEMO" ${filterClass === 'DEMO' ? 'selected' : ''}>僅顯示 5 份示範作品</option>
        </select>`}
        <button type="button" class="btn-sm" id="t-toggle-trash">${showTrash?'返回進度總覽':`回收桶（${trash.length} 件）`}</button>
      </div>
      <div id="t-work-notice" role="status"></div>
      <div class="table-scroll work-overview">
        <table class="data-table">
          <thead>
            <tr><th>班別</th><th>學生代號／姓名</th><th>桌遊名稱</th><th>模板</th><th>進度</th><th>規則檢查</th><th>試玩</th><th>美術進度</th><th>預估成本</th><th>審核狀態</th><th>最後更新</th><th>操作</th></tr>
          </thead>
          <tbody>${rows || `<tr><td colspan="12" style="text-align:center;color:var(--muted);">${showTrash?'回收桶是空的。':'此班別目前尚無學生建立作品。'}</td></tr>`}</tbody>
        </table>
      </div>`;
  }

  // ========================================================
  // 班別與學生名單管理（新增班別、編輯代號/姓名/密碼、新增學生、CSV/Excel 批次匯入）
  // ========================================================
  function renderRosterManager(settings) {
    const classes = settings.classes || ['生態選修A班'];
    const roster = settings.roster || [];
    const filteredIdx = roster
      .map((r, idx) => ({ r, idx }))
      .filter(({ r }) => rosterClassFilter === 'ALL' || (r.className || classes[0]) === rosterClassFilter);

    const classChips = classes.map(c => {
      const cnt = roster.filter(r => r.className === c).length;
      return `<span style="display:inline-flex;align-items:center;gap:6px;background:var(--hint);border:1.5px solid var(--line);border-radius:99px;padding:4px 10px;font-size:var(--detail);">
        <strong>${esc(c)}</strong>（${cnt} 人）
        ${classes.length > 1 ? `<button type="button" class="btn-sm btn-danger" style="min-height:44px;padding:0 7px;font-size:var(--detail);border-radius:99px;" data-del-class="${esc(c)}" title="刪除此班別">✕</button>` : ''}
      </span>`;
    }).join('');

    const rowsHtml = filteredIdx.map(({ r, idx }) => `
      <tr data-roster-row="${idx}">
        <td style="min-width:130px;">
          <select class="r-in-class" style="min-height:44px;padding:4px 6px;">
            ${classes.map(c => `<option value="${esc(c)}" ${r.className === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
        </td>
        <td style="min-width:105px;"><input type="text" class="r-in-code" value="${esc(r.code)}" style="min-height:44px;padding:4px 8px;"></td>
        <td style="min-width:135px;"><input type="text" class="r-in-name" value="${esc(r.displayName)}" style="min-height:44px;padding:4px 8px;"></td>
        <td style="min-width:110px;"><input type="text" class="r-in-pin" value="${esc(r.pin)}" style="min-height:44px;padding:4px 8px;"></td>
        <td style="width:72px;text-align:center;"><button type="button" class="btn-sm btn-danger" data-del-student="${idx}">刪除</button></td>
      </tr>`).join('');

    return `
      <div class="panel panel-tint">
        <h3>🏷️ 一、班別管理（目前共 ${classes.length} 個班別）</h3>
        <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">${classChips}</div>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center;">
          <input type="text" id="t-new-class-name" placeholder="輸入新班別名稱（例如：601班、602班、週三生態社）" style="max-width:340px;">
          <button type="button" class="btn-primary btn-sm" id="t-add-class-btn">➕ 新增班別</button>
        </div>
      </div>

      <div class="panel">
        <h3>➕ 二、新增單筆學生</h3>
        <div class="grid-4" style="align-items:end;">
          <div>
            <label style="font-size:var(--detail);"><strong>所屬班別</strong></label>
            <select id="t-add-st-class">
              ${classes.map(c => `<option value="${esc(c)}" ${rosterClassFilter === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label style="font-size:var(--detail);"><strong>學生代號（如 60101 或 S15）</strong></label>
            <input type="text" id="t-add-st-code" placeholder="例：S15 或 01">
          </div>
          <div>
            <label style="font-size:var(--detail);"><strong>學生姓名（輸入代號時顯示）</strong></label>
            <input type="text" id="t-add-st-name" placeholder="例：王小明">
          </div>
          <div>
            <label style="font-size:var(--detail);"><strong>登入密碼</strong></label>
            <input type="text" id="t-add-st-pin" placeholder="例：1115 或生日4碼">
          </div>
        </div>
        <button type="button" class="btn-primary btn-sm" id="t-add-st-btn" style="margin-top:0.65rem;">➕ 加入這位學生</button>
      </div>

      <div class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.6rem;margin-bottom:0.7rem;">
          <div>
            <h3 style="margin:0;">✏️ 三、編輯現有學生名單（共 ${roster.length} 人）</h3>
            <p style="font-size:var(--detail);color:var(--muted);margin:2px 0 0;">可直接修改任一學生的班別、代號、姓名或密碼，改完按右側「儲存名單變更」即立刻生效並同步既有作品。</p>
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center;">
            <select id="t-roster-class-filter" style="width:auto;min-height:44px;">
              <option value="ALL" ${rosterClassFilter === 'ALL' ? 'selected' : ''}>顯示全部班別（${roster.length}人）</option>
              ${classes.map(c => `<option value="${esc(c)}" ${rosterClassFilter === c ? 'selected' : ''}>僅顯示：${esc(c)}</option>`).join('')}
            </select>
            <button type="button" class="btn-primary btn-sm" id="t-save-roster-btn">💾 儲存名單變更</button>
            <button type="button" class="btn-sm" id="t-export-roster-csv">📤 匯出名單 CSV</button>
          </div>
        </div>
        <div class="table-scroll" style="max-height:380px;overflow:auto;">
          <table class="data-table">
            <thead><tr><th>班別</th><th>學生代號</th><th>學生姓名（登入時顯示）</th><th>登入密碼</th><th>操作</th></tr></thead>
            <tbody>${rowsHtml || '<tr><td colspan="5" style="text-align:center;color:var(--muted);">目前此班別沒有學生。</td></tr>'}</tbody>
          </table>
        </div>
      </div>

      <div class="panel panel-tint">
        <h3>📥 四、批次匯入正確學生名單（CSV 上傳 或 Excel 直接複製貼上）</h3>
        <p style="font-size:var(--detail);color:var(--muted);">
          欄位順序為 <strong>「班別, 學生代號, 學生姓名, 登入密碼」</strong>（也支援 3 欄「代號, 姓名, 密碼」會自動套用上方所選班別）。匯入名單中若有新班別名稱，系統會自動建立班別！
        </p>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.7rem;">
          <button type="button" class="btn-sm" id="t-dl-roster-template">📄 下載匯入用 CSV 範本</button>
          <label class="btn btn-sm btn-gold" style="margin:0;">📂 選擇 CSV 檔案匯入<input type="file" id="t-import-roster-file" accept=".csv,.txt" style="display:none;"></label>
        </div>
        <label style="font-size:var(--detail);"><strong>或直接從 Excel / Google 試算表複製 4 欄貼到下方框框：</strong></label>
        <textarea id="t-import-roster-text" placeholder="範例（可直接貼上 Excel 表格或逗號分隔）：
601班,01,王小明,1101
601班,02,林小美,1102
602班,01,陳大文,2101" style="min-height:110px;font-size:var(--detail);"></textarea>
        <div style="display:flex;gap:0.6rem;flex-wrap:wrap;align-items:center;margin-top:0.6rem;">
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:var(--detail);cursor:pointer;">
            <input type="radio" name="import-mode" value="merge" checked style="width:16px;min-height:16px;"> 合併新增／更新同班同代號學生
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:var(--detail);cursor:pointer;">
            <input type="radio" name="import-mode" value="replace" style="width:16px;min-height:16px;"> 取代全部舊名單（匯入正式名單推薦）
          </label>
          <button type="button" class="btn-primary btn-sm" id="t-run-roster-import">🚀 立即匯入名單</button>
        </div>
      </div>`;
  }

  // ========================================================
  // 雲端同步設定（Google 試算表 ＋ Google 雲端硬碟 Apps Script）
  // ========================================================
  function renderCloudConfig(settings) {
    const Cloud = window.CloudSync;
    const ep = Cloud ? Cloud.getEndpoint() : '';
    const shareUrl = Cloud ? Cloud.getShareableLink() : '';
    const st = Cloud ? Cloud.getStatus() : { configured: false, message: '未啟用' };

    return `
      <div class="panel panel-tint">
        <h3>☁️ 一、連線您的 Google 試算表雲端資料庫</h3>
        <p style="font-size:0.9rem;color:var(--muted);">
          貼上 Google Apps Script 部署後的「網頁應用程式網址」（結尾 <code>/exec</code>），本機已新增的 <strong>${(settings.classes || []).length} 個班別／${(settings.roster || []).length} 位學生</strong> 會自動保留並同步上傳至您的 Google 試算表！
        </p>
        <div style="margin-bottom:0.65rem;">
          <label><strong>Google Apps Script 網頁應用程式網址：</strong></label>
          <input type="url" id="t-cloud-url" value="${esc(ep)}" placeholder="https://script.google.com/macros/s/AKfycb.../exec">
        </div>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;">
          <button type="button" class="btn-primary btn-sm" id="t-cloud-save-test">🧪 測試並啟用雲端同步</button>
          ${ep ? `
            <button type="button" class="btn-gold btn-sm" id="t-cloud-push-local">⬆️ 將目前本機班別與名單上傳覆蓋至雲端</button>
            <button type="button" class="btn-sm" id="t-cloud-pull-now">🔄 從雲端重新下載全班資料</button>
            <button type="button" class="btn-danger btn-sm" id="t-cloud-disconnect">🔌 停用雲端（改回本機模式）</button>
          ` : ''}
        </div>
        <div id="t-cloud-test-msg" class="alert ${st.configured ? 'alert-ok' : 'alert-info'}" style="font-size:var(--detail);margin:0;">
          目前狀態：<strong>${esc(st.message)}</strong>
        </div>
      </div>

      ${shareUrl ? `
        <div class="panel" style="border:2px solid var(--teal);">
          <h3>🔗 二、全班 iPad／其他瀏覽器專用連線網址（開一次就永久記住！）</h3>
          <p style="font-size:var(--detail);color:var(--muted);">
            把下方網址傳給學生（或做成教室 QR Code），<strong>其他瀏覽器或學校 iPad 只要點開一次</strong>就會自動連上您的 Google 試算表並看到最新班別，以後開原本網址也能直接同步！（您也可以把上方 <code>/exec</code> 網址交給系統管理員寫入預設值，連這個參數都不需要）
          </p>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center;">
            <input type="text" id="t-cloud-share-url" value="${esc(shareUrl)}" readonly style="flex:1;min-width:240px;font-size:var(--detail);background:#f4faf6;">
            <button type="button" class="btn-primary btn-sm" id="t-copy-share-url">📋 複製學生連線網址</button>
          </div>
        </div>` : ''}

      <div class="panel">
        <h3>📖 Google 試算表 3 步驟快速設定（試算表已為您建好！）</h3>
        <ol style="font-size:0.92rem;line-height:1.75;padding-left:1.3rem;">
          <li>
            <strong>打開已經幫您建好 4 個工作表的 Google 試算表：</strong><br>
            <a class="btn btn-sm btn-gold" href="${PRECREATED_SHEET_URL}" target="_blank" rel="noopener" style="margin:6px 0;">📊 開啟「115冬生態好好玩_桌遊出版計劃_雲端資料庫」↗</a>
          </li>
          <li>
            <strong>貼上同步程式碼：</strong>在試算表上方選單點 <strong>「擴充功能」→「Apps Script」</strong>，清空編輯器內原有文字，點下方按鈕複製完整程式碼貼上後按「儲存（💾）」。<br>
            <button type="button" class="btn-primary btn-sm" id="t-copy-gas-code" style="margin:6px 0;">📋 一鍵複製 Google Apps Script 程式碼</button>
          </li>
          <li>
            <strong>按下部署並取得網址：</strong>點右上角藍色 <strong>「部署」→「新增部署作業」</strong> → 左側齒輪選 <strong>「網頁應用程式」</strong> → 執行身分選 <strong>「我」</strong>、誰可以存取選 <strong>「所有人」</strong> → 按「部署」完成 Google 授權 → 複製產生的 <strong>網頁應用程式網址（<code>/exec</code>）</strong> 貼到本頁最上方即可！
          </li>
        </ol>
      </div>`;
  }

  function renderReview(projects, settings) {
    const target = projects.find(p => p.id === reviewingId) || projects[0];
    if (!target) return '<p>目前尚無作品。</p>';
    reviewingId = target.id;
    const rb = window.RulesEngine.generateRulebook(target);
    const check = window.RulesEngine.checkRules(target, settings);
    const budget = window.BudgetEngine.calculate(target, settings);
    const artList = window.RulesEngine.getRequiredArtAssets(target);
    const rev = target.teacherReview || { status: target.status, feedback: '', customRuleApproved: false, history: [] };

    return `
      <div style="margin-bottom:0.8rem;">
        <label><strong>選擇要審核的學生作品：</strong></label>
        <select id="t-review-select">
          ${projects.map(p => `<option value="${esc(p.id)}" ${p.id === target.id ? 'selected' : ''}>[${esc(p.isDemo ? '示範' : (p.className || '未分班'))}・${esc(p.studentCode)} ${esc(window.WorkshopStore.designers(p))}] ${esc(p.world?.gameName || '未命名')}（模板${esc(p.templateId)}）</option>`).join('')}
        </select>
      </div>

      <div class="grid-2">
        <div class="panel panel-tint">
          <h3>📖 規則書與檢查摘要</h3>
          <div style="margin-bottom:0.6rem;">
            ${statusBadge(rev.status || target.status)}
            <span class="badge badge-info">版本 ${esc(target.version || 'V1')}</span>
            <span class="badge ${budget.overBudget ? 'badge-err' : 'badge-ok'}">預估費用 \$${budget.total} / \$${budget.limit}</span>
          </div>
          <div style="max-height:240px;overflow:auto;background:#fff;border:1px solid var(--line);border-radius:8px;padding:8px;font-size:var(--detail);">
            ${rb.sections.map(s => `<div style="margin-bottom:5px;"><strong>${s.num}. ${esc(s.title)}：</strong><span style="white-space:pre-line;">${esc(s.content)}</span></div>`).join('')}
          </div>
          <h4 style="margin-top:0.8rem;">🔎 自動檢查結果（通過 ${check.summary.pass}／建議 ${check.summary.warn}／必改 ${check.summary.error}）</h4>
          <ul style="margin:0;padding-left:1.2rem;font-size:var(--detail);">
            ${check.checks.filter(c => c.level !== 'pass').map(c => `<li><strong>[${c.level === 'error' ? '必須修正' : '建議修改'}]</strong> ${esc(c.message)}</li>`).join('') || '<li>所有檢核項目皆已通過！</li>'}
          </ul>
          <h4 style="margin-top:0.8rem;">🧪 試玩紀錄（${(target.playtests || []).length} 筆）</h4>
          ${(target.playtests || []).map(pt => `<div style="background:#fff;border:1px solid var(--line);border-radius:8px;padding:6px 8px;margin-bottom:4px;font-size:var(--detail);">
            <strong>${esc(pt.date)}｜試玩者：${esc(pt.tester)}（${esc(pt.version)}・${pt.minutes}分）</strong><br>
            反思修改：${esc(pt.reflection)}
          </div>`).join('') || '<p style="font-size:var(--detail);color:var(--muted);">尚未填寫試玩紀錄。</p>'}
        </div>

        <div class="panel">
          <h3>✍️ 教師審核、協助改錯字與回饋</h3>
          <div style="margin-bottom:0.6rem;">
            <label><strong>協助修正桌遊名稱錯字（會留修改紀錄）：</strong></label>
            <input type="text" id="t-fix-name" value="${esc(target.world?.gameName || '')}">
          </div>
          <div style="margin-bottom:0.6rem;">
            <label><strong>協助修正遊戲目標錯字：</strong></label>
            <textarea id="t-fix-goal">${esc(target.world?.playerGoal || '')}</textarea>
          </div>
          <div style="margin-bottom:0.6rem;">
            <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer;">
              <input type="checkbox" id="t-approve-custom" style="width:20px;min-height:44px;" ${rev.customRuleApproved ? 'checked' : ''}>
              <strong>核准此作品的進階／自訂規則</strong>
            </label>
          </div>
          <div style="margin-bottom:0.6rem;">
            <label><strong>給學生的具體回饋與鼓勵：</strong></label>
            <textarea id="t-feedback">${esc(rev.feedback || '')}</textarea>
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.9rem;">
            <button type="button" class="btn-primary" id="t-btn-approve">✅ 核准正式出版</button>
            <button type="button" class="btn-danger" id="t-btn-revision">↩️ 退回學生修改</button>
            <button type="button" id="t-btn-save-edit">💾 儲存錯字微調並留紀錄</button>
          </div>

          <h4>🎨 美術原稿檢視（${artList.filter(a => target.artAssets && target.artAssets[a.id]).length}/${artList.length} 已上傳；點擊圖片可放大檢視）</h4>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;max-height:170px;overflow:auto;">
            ${artList.map(a => {
              const up = target.artAssets && target.artAssets[a.id];
              return `<div style="border:1px solid var(--line);border-radius:6px;padding:4px;font-size:var(--detail);text-align:center;">
                <div style="font-weight:700;">${esc(a.id)}</div>
                ${up && up.thumbDataUrl ? `<img src="${up.thumbDataUrl}" data-t-art-preview="${esc(a.id)}" data-t-art-name="${esc(a.name)}" data-t-proj-id="${esc(target.id)}" style="width:100%;height:54px;object-fit:cover;border-radius:4px;cursor:zoom-in;" title="點擊放大預覽原稿">` : '<div style="height:54px;display:grid;place-items:center;color:#789;background:#f5f7f6;">未上傳</div>'}
                <div>${esc(a.name)}</div>
              </div>`;
            }).join('')}
          </div>

          <h4 style="margin-top:0.8rem;">📜 教師修改與審核紀錄</h4>
          <ul style="margin:0;padding-left:1.2rem;font-size:var(--detail);">
            ${(rev.history || []).map(h => `<li>${esc(h.date)}｜<strong>${esc(h.action)}</strong>：${esc(h.note)}</li>`).join('') || '<li>尚無審核紀錄</li>'}
          </ul>
        </div>
      </div>`;
  }

  function renderTemplatesConfig(settings) {
    return `
      <div class="grid-2">
        <div class="panel panel-tint">
          <h3>🎛️ 開放的桌遊模板與設計自由度</h3>
          ${DATA.templates.map(t => `
            <label style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.5rem;cursor:pointer;">
              <input type="checkbox" class="t-tpl-toggle" data-tid="${t.id}" style="width:20px;min-height:44px;" ${settings.enabledTemplates[t.id] !== false ? 'checked' : ''}>
              <strong>${t.icon} 模板 ${t.id}：${esc(t.name)}</strong>（${esc(t.players)}）
            </label>`).join('')}
          <hr style="border:none;border-top:1px solid var(--line);margin:0.8rem 0;">
          <label style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.5rem;cursor:pointer;">
            <input type="checkbox" id="t-allow-adv" style="width:20px;min-height:44px;" ${settings.allowAdvancedOptions ? 'checked' : ''}>
            <strong>開放「★進階選項」</strong>（理解基礎規則後開放）
          </label>
          <label style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.5rem;cursor:pointer;">
            <input type="checkbox" id="t-allow-custom" style="width:20px;min-height:44px;" ${settings.allowCustomRules ? 'checked' : ''}>
            <strong>開放「10% 自訂創作選項」</strong>（仍須教師核可）
          </label>
          <div style="margin-top:0.7rem;">
            <label><strong>課程繳交截止日期：</strong></label>
            <input type="date" id="t-deadline" value="${esc(settings.deadline || '')}">
          </div>
          <div style="margin-top:0.7rem;">
            <label><strong>教師後台本機切換密碼（PIN）：</strong></label>
            <input type="text" id="t-pin" value="${esc(settings.teacherPin || 'admin')}">
          </div>
          <button type="button" class="btn-primary" id="t-save-tpl-cfg" style="margin-top:0.8rem;">💾 儲存模板與自由度設定</button>
        </div>

        <div class="panel">
          <h3>👥 班別與學生名單摘要</h3>
          <p style="font-size:0.9rem;color:var(--muted);">目前共設定 <strong>${(settings.classes || []).length} 個班別</strong>、<strong>${(settings.roster || []).length} 位學生</strong>。</p>
          <p style="font-size:var(--detail);">若要新增班別、新增學生、編輯代號與登入密碼，或批次匯入正式學生名單，請點擊下方按鈕前往管理頁：</p>
          <button type="button" class="btn-gold" id="t-goto-roster-btn">👥 前往「班別與學生名單」管理 →</button>
        </div>
      </div>`;
  }

  function renderPricingConfig(settings) {
    const u = settings.unitPrices;
    const fields = [
      ['cardDoubleSidedPerCard', '雙面厚紙卡單張費用（元）'],
      ['cardSingleSidedPerCard', '單面厚紙卡單張費用（元）'],
      ['cardCuttingAndCornerBase', '卡牌裁切＋導圓角（每套元）'],
      ['cardCuttingNoCornerBase', '卡牌純裁切無圓角（每套元）'],
      ['boardA3', 'A3 棋盤厚紙輸出（元）'],
      ['boardA4', 'A4 棋盤厚紙輸出（元）'],
      ['tokenSheetPaper', '厚紙棋片／立牌（元）'],
      ['genericComponentsPack', '公版零配件上限包（元）'],
      ['rulebookA4', '遊戲規則書 A4（元）'],
      ['genericBox', '公版紙盒（元）'],
      ['coverSticker', '客製化封面貼紙（元）'],
      ['miscAndReserve', '其他加工與預備金（元）'],
      ['sharedSetupFee', '全班共同開機／拼版費（總額元）'],
      ['sharedShippingFee', '全班共同運費（總額元）'],
      ['taxRatePercent', '稅率（%，如未稅填 0，含稅填 5）']
    ];
    return `
      <div class="alert alert-warn">${esc(DATA.pricing.disclaimer)}</div>
      <div class="grid-3">
        <div>
          <label><strong>單生目標預算上限（元）：</strong></label>
          <input type="number" id="p-target-budget" value="${settings.studentTargetBudget}">
        </div>
        <div>
          <label><strong>規劃班級人數：</strong></label>
          <input type="number" id="p-class-size" value="${settings.classSize}">
        </div>
        <div>
          <label><strong>每套卡牌上限（張）：</strong></label>
          <input type="number" id="p-max-cards" value="${settings.printSpecs.maxCardsPerSet}">
        </div>
      </div>
      <div class="grid-3" style="margin-top:0.8rem;">
        ${fields.map(([k, lbl]) => `<div><label style="font-size:var(--detail);"><strong>${lbl}</strong></label><input type="number" step="0.01" class="p-unit-input" data-pk="${k}" value="${u[k]}"></div>`).join('')}
      </div>
      <button type="button" class="btn-primary" id="t-save-pricing" style="margin-top:0.9rem;">💾 更新單價並重算全班預算</button>`;
  }

  function renderBatchExport(projects, settings) {
    const classes = settings.classes || ['生態選修A班'];
    const stats = window.BudgetEngine.summarizeClass(projects, settings, exportClassFilter);
    const imp = window.PrintExporter.computeImposition(batchSheet, batchBleed, 4, 8, 63, 88);
    const a3CardSheets = stats.totalCards > 0 ? Math.ceil(stats.totalCards / 12) : 0;
    const sra3CardSheets = stats.totalCards > 0 ? Math.ceil(stats.totalCards / 18) : 0;
    if (!selectedForPrint) selectedForPrint=new Set(projects.map(p=>p.id));

    return `
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:0.6rem;margin-bottom:0.8rem;">
        <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
          <label style="font-weight:700;">統計與採買班別：</label>
          <select id="t-export-class-filter" style="width:auto;min-width:190px;">
            <option value="ALL" ${exportClassFilter === 'ALL' ? 'selected' : ''}>全部學生作品</option>
            ${classes.map(c => `<option value="${esc(c)}" ${exportClassFilter === c ? 'selected' : ''}>僅統計：${esc(c)}</option>`).join('')}
            <option value="DEMO" ${exportClassFilter === 'DEMO' ? 'selected' : ''}>預覽 5 份示範作品</option>
          </select>
        </div>
        <button type="button" class="btn-gold" id="t-download-csv">📥 匯出全班採購與印刷清單 (Excel CSV)</button>
      </div>

      ${stats.isUsingDemoFallback ? '<div class="alert alert-info">目前尚無學生正式作品，以下先以 5 份示範作品預覽採買統整表；當學生開始建立作品後會自動切換為統計真實學生作品！</div>' : ''}

      <div class="grid-4" style="margin-bottom:0.9rem;">
        <div class="panel panel-tint"><strong>統計套數 / 已核准</strong><div style="font-size:1.45rem;font-weight:800;">${stats.count} 套 / ${stats.approvedCount} 核准</div></div>
        <div class="panel panel-tint"><strong>卡牌與動物棋片</strong><div style="font-size:0.95rem;font-weight:700;">卡牌：<strong>${stats.totalCards}</strong> 張<br>動物棋片：<strong>${stats.totalPieces}</strong> 枚（${stats.tokenSheetsA4} 張 A4）</div></div>
        <div class="panel panel-tint"><strong>公版採買零配件</strong><div style="font-size:0.9rem;font-weight:700;">紙盒：${stats.totalBoxes} ｜ 骰子：${stats.totalDice}<br>米寶：${stats.totalMeeples} ｜ 方塊：${stats.totalCubes}</div></div>
        <div class="panel panel-tint"><strong>預估總費 / 班級上限</strong><div style="font-size:1.38rem;font-weight:800;color:${stats.totalCost > stats.classBudgetLimit ? 'var(--danger)' : 'var(--ok)'};">\$${stats.totalCost} / \$${stats.classBudgetLimit}</div></div>
      </div>

      <div class="grid-2" style="margin-bottom:0.9rem;">
        <div class="panel">
          <h3>🛒 教師採購清單（實體現貨零配件）</h3>
          <table class="data-table">
            <thead><tr><th>採購品項</th><th style="text-align:right;">全班總需求</th><th>備註</th></tr></thead>
            <tbody>
              <tr><td><strong>📦 公版紙盒（推薦 A5 飛機盒）</strong></td><td style="text-align:right;"><strong>${stats.totalBoxes} 個</strong></td><td>每人 1 個裝成品</td></tr>
              <tr><td><strong>🎲 六面骰（16 mm）</strong></td><td style="text-align:right;"><strong>${stats.totalDice} 顆</strong></td><td>選用骰子移動／危機者</td></tr>
              <tr><td><strong>🧍 公版木製米寶</strong></td><td style="text-align:right;"><strong>${stats.totalMeeples} 個</strong></td><td>冒險島(4個/套)、救援隊(2個/套)</td></tr>
              <tr><td><strong>🟦 木製資源方塊／計分指示物</strong></td><td style="text-align:right;"><strong>${stats.totalCubes} 個</strong></td><td>資源／勝分／血量追蹤</td></tr>
              <tr><td><strong>🛡️ 65×90 mm 卡套（選配）</strong></td><td style="text-align:right;">${stats.totalCards} 張</td><td>約需 ${Math.ceil(stats.totalCards / 100)} 包（100入）</td></tr>
            </tbody>
          </table>
        </div>

        <div class="panel">
          <h3>🖨️ 影印店／印刷廠輸出總量</h3>
          <table class="data-table">
            <thead><tr><th>印刷品項</th><th style="text-align:right;">總數量</th><th>預估大張數</th></tr></thead>
            <tbody>
              <tr><td><strong>🎴 63×88 mm 雙面彩色卡牌</strong></td><td style="text-align:right;"><strong>${stats.totalCards} 張</strong></td><td>A3 約 ${a3CardSheets} 張／SRA3 約 ${sra3CardSheets} 張</td></tr>
              <tr><td><strong>🗺️ 棋盤／冒險地圖（單面厚紙）</strong></td><td style="text-align:right;"><strong>A3:${stats.boardsA3} / A4:${stats.boardsA4}</strong></td><td>依各生尺寸設定</td></tr>
              <tr><td><strong>♟️ 動物棋片（40×40 mm 雙陣營）</strong></td><td style="text-align:right;"><strong>${stats.totalPieces} 枚</strong></td><td>A4 厚紙 ${stats.tokenSheetsA4} 張</td></tr>
              <tr><td><strong>🏷️ 遊戲盒封面彩色貼紙</strong></td><td style="text-align:right;"><strong>${stats.totalCovers} 張</strong></td><td>A5 盒可 2 人共印 1 張 A4</td></tr>
              <tr><td><strong>📖 官方遊戲規則書</strong></td><td style="text-align:right;"><strong>${stats.totalRulebooks} 份</strong></td><td>A4 雙面（校內影印即可）</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <h3>📋 全班逐人配件需求明細表（各模板分布：A:${stats.byTemplate.A} / B:${stats.byTemplate.B} / C:${stats.byTemplate.C} / D:${stats.byTemplate.D} / E:${stats.byTemplate.E}）</h3>
        <div class="table-scroll" style="max-height:320px;overflow:auto;">
          <table class="data-table">
            <thead>
              <tr><th>班別</th><th>代號／姓名</th><th>桌遊名稱</th><th>模板</th><th>卡牌(張)</th><th>棋盤</th><th>動物棋片(枚)</th><th>六面骰</th><th>米寶</th><th>方塊</th><th>紙盒</th><th>預估費</th></tr>
            </thead>
            <tbody>
              ${stats.rows.map(r => `<tr>
                <td>${esc(r.className)}</td>
                <td><strong>${esc(r.studentCode)}</strong> ${esc(r.designerName)}</td>
                <td>${esc(r.gameName)}</td>
                <td>模板${esc(r.templateId)}</td>
                <td style="text-align:right;">${r.cards}</td>
                <td>${esc(r.board === 'NONE' ? '—' : r.board)}</td>
                <td style="text-align:right;">${r.pieces || '—'}</td>
                <td style="text-align:right;">${r.dice || '—'}</td>
                <td style="text-align:right;">${r.meeples || '—'}</td>
                <td style="text-align:right;">${r.cubes || '—'}</td>
                <td style="text-align:right;">${r.box}</td>
                <td style="text-align:right;"><strong>\$${r.cost}</strong></td>
              </tr>`).join('') || '<tr><td colspan="12" style="text-align:center;color:var(--muted);">此篩選範圍內尚無作品。</td></tr>'}
              ${stats.rows.length ? `<tr style="background:var(--hint);font-weight:800;">
                <td colspan="4">全班合計（${stats.count} 套）</td>
                <td style="text-align:right;">${stats.totalCards}</td>
                <td>A3:${stats.boardsA3} A4:${stats.boardsA4}</td>
                <td style="text-align:right;">${stats.totalPieces}</td>
                <td style="text-align:right;">${stats.totalDice}</td>
                <td style="text-align:right;">${stats.totalMeeples}</td>
                <td style="text-align:right;">${stats.totalCubes}</td>
                <td style="text-align:right;">${stats.totalBoxes}</td>
                <td style="text-align:right;">\$${stats.totalCost}</td>
              </tr>` : ''}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <h3>🖨️ 全班合併送印拼版與 PDF 輸出</h3>
        <div class="alert alert-warn" style="font-size:var(--detail);">
          <strong>⚠️ 印刷廠規範透明說明：</strong>${esc(DATA.pricing.printSpecs.colorSpaceWarning)}
        </div>
        <div class="grid-3" style="margin-bottom:0.8rem;">
          <div>
            <label><strong>拼版紙張尺寸：</strong></label>
            <select id="t-batch-sheet">
              <option value="A4" ${batchSheet === 'A4' ? 'selected' : ''}>A4 (210×297 mm)</option>
              <option value="A3" ${batchSheet === 'A3' ? 'selected' : ''}>A3 (297×420 mm) 推薦合拼</option>
              <option value="SRA3" ${batchSheet === 'SRA3' ? 'selected' : ''}>SRA3 (320×450 mm) 數位廠常用</option>
            </select>
          </div>
          <div>
            <label><strong>出血設定 (mm)：</strong></label>
            <input type="number" id="t-batch-bleed" min="0" max="5" value="${batchBleed}">
          </div>
          <div class="alert alert-info" style="margin:0;font-size:var(--detail);">
            <strong>自動拼版試算：</strong>每張 ${imp.sheetKey} 可排 <strong>${imp.cols}×${imp.rows}＝${imp.perSheet} 張</strong> 63×88mm 卡牌（${imp.rotated ? '90°橫排最佳化' : '直排'}；${imp.uprightNote}）
          </div>
        </div>

        <div style="margin-bottom:0.7rem;">
          <strong>勾選要納入本次批次送印的作品：</strong>
          <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-top:0.35rem;">
            ${projects.map(p => `<label style="border:1px solid var(--line);border-radius:8px;padding:4px 8px;font-size:var(--detail);cursor:pointer;">
              <input type="checkbox" class="t-print-pick" value="${esc(p.id)}" ${selectedForPrint.has(p.id) ? 'checked' : ''} style="width:16px;min-height:16px;"> [${esc(p.isDemo ? '示範' : (p.className || '未分班'))}・${esc(p.studentCode)}] ${esc(p.world?.gameName || '未命名')}
            </label>`).join('')}
          </div>
        </div>

        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
          <button type="button" class="btn-primary" data-batch-pdf="cards_front">🎴 合併輸出卡牌正面 PDF</button>
          <button type="button" class="btn-primary" data-batch-pdf="cards_back">🔁 合併輸出卡牌背面 PDF（鏡射對位）</button>
          <button type="button" data-batch-pdf="board">🗺️ 批次輸出棋盤 PDF</button>
          <button type="button" data-batch-pdf="tokens">♟️ 批次輸出動物棋片 PDF</button>
          <button type="button" data-batch-pdf="cover">📦 批次輸出封面 PDF</button>
          <button type="button" data-batch-pdf="rulebook">📖 批次輸出規則書 PDF</button>
          <button type="button" class="btn-gold" data-batch-pdf="all">📚 匯出完整出版 PDF 合輯</button>
        </div>
      </div>`;
  }

  function bindEvents(container, session, settings, allProjects, onExit, trash) {
    const Store = window.WorkshopStore;
    const Cloud = window.CloudSync;
    if (activeTab === 'collaboration') window.WorkshopTeams.mount(container.querySelector('#team-panel'), settings, allProjects, PRECREATED_SHEET_URL);
    const syncSettingsToCloud = async (prevPin) => {
      if (Cloud && Cloud.isConfigured()) {
        await Cloud.teacherSaveSettings(settings, prevPin);
      }
    };

    container.querySelector('#t-exit-btn').onclick = onExit;
    container.querySelector('#t-export-all-json').onclick = () => {
      const payload = { exportedAt: Store.nowIso(), settings, projects: allProjects.concat(trash) };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      window.PrintExporter.triggerDownload(blob, `全班桌遊工坊備份_${new Date().toISOString().slice(0, 10)}.json`);
    };

    const gotoCloudBtn = container.querySelector('#t-goto-cloud-btn');
    if (gotoCloudBtn) gotoCloudBtn.onclick = () => { activeTab = 'cloud'; render(container, session, onExit); };

    const cloudRefreshBtn = container.querySelector('#t-cloud-refresh-btn');
    if (cloudRefreshBtn && Cloud) {
      cloudRefreshBtn.onclick = async () => {
        cloudRefreshBtn.disabled = true;
        cloudRefreshBtn.textContent = '⏳ 正在同步...';
        const res = await Cloud.teacherLoadAll();
        if (!res.ok) alert('雲端同步失敗：' + (res.error || '請檢查網路連線'));
        render(container, session, onExit);
      };
    }

    // --- Cloud Sync Config events ---
    const cloudSaveTest = container.querySelector('#t-cloud-save-test');
    if (cloudSaveTest && Cloud) {
      cloudSaveTest.onclick = async () => {
        const urlVal = (container.querySelector('#t-cloud-url').value || '').trim();
        const msgEl = container.querySelector('#t-cloud-test-msg');
        if (!urlVal) { alert('請先貼上 Google Apps Script 部署後的 /exec 網址！'); return; }
        cloudSaveTest.disabled = true;
        cloudSaveTest.textContent = '⏳ 正在連線測試...';
        try {
          const clean = Cloud.setEndpoint(urlVal);
          const pingRes = await Cloud.ping(clean);
          if (!pingRes.ok) {
            msgEl.className = 'alert alert-err';
            msgEl.innerHTML = `❌ 連線失敗：${esc(pingRes.error || '請確認部署權限已設為「所有人」')}`;
            return;
          }
          const auth = Cloud.getAuthSecret();
          const tpin = (auth && auth.role === 'teacher' ? auth.teacherPin : '') || settings.teacherPin || 'admin';
          if (pingRes.isEmptyCloud) {
            // Brand-new sheet: immediately push teacher's current local classes & roster so nothing is lost!
            const pushRes = await Cloud.teacherSaveSettings(settings, tpin);
            if (pushRes && pushRes.ok) {
              alert(`🎉 連線成功！偵測到這是全新試算表，已自動將您本機的 ${settings.classes.length} 個班別與 ${settings.roster.length} 位學生上傳至「${pingRes.spreadsheetName}」！`);
            }
          } else {
            const loadRes = await Cloud.teacherLoadAll(tpin);
            if (loadRes.ok) {
              alert(`🎉 連線成功！已同步「${pingRes.spreadsheetName}」（${pingRes.classesCount} 個班別、${pingRes.rosterCount} 位學生、${pingRes.projectsCount} 件作品）。`);
            } else {
              alert(`⚠️ 已連線到試算表，但密碼驗證提示：${loadRes.error}（若本機要覆蓋雲端，可按「將目前本機班別與名單上傳覆蓋至雲端」）。`);
            }
          }
          render(container, session, onExit);
        } catch (err) {
          msgEl.className = 'alert alert-err';
          msgEl.textContent = '❌ ' + (err.message || String(err));
        } finally {
          cloudSaveTest.disabled = false;
          cloudSaveTest.textContent = '🧪 測試並啟用雲端同步';
        }
      };
    }

    const cloudPushLocal = container.querySelector('#t-cloud-push-local');
    if (cloudPushLocal && Cloud) {
      cloudPushLocal.onclick = async () => {
        if (!confirm(`確定要將本機目前的 ${settings.classes.length} 個班別與 ${settings.roster.length} 位學生名單上傳覆蓋到 Google 試算表嗎？`)) return;
        cloudPushLocal.disabled = true;
        cloudPushLocal.textContent = '⏳ 上傳中...';
        const res = await Cloud.teacherSaveSettings(settings);
        if (res && res.ok) alert(`✅ 已成功上傳 ${res.classesCount} 個班別、${res.rosterCount} 位學生至 Google 試算表！`);
        else alert('❌ 上傳失敗：' + (res?.error || '請確認教師密碼與網路連線'));
        render(container, session, onExit);
      };
    }

    const cloudPullNow = container.querySelector('#t-cloud-pull-now');
    if (cloudPullNow && Cloud) {
      cloudPullNow.onclick = async () => {
        cloudPullNow.disabled = true;
        cloudPullNow.textContent = '⏳ 下載中...';
        const res = await Cloud.teacherLoadAll();
        if (res && res.ok) alert('✅ 已從 Google 試算表載入最新班別、名單與全班作品！');
        else alert('❌ 下載失敗：' + (res?.error || '請確認網路連線'));
        render(container, session, onExit);
      };
    }

    const cloudDisconnect = container.querySelector('#t-cloud-disconnect');
    if (cloudDisconnect && Cloud) {
      cloudDisconnect.onclick = () => {
        if (!confirm('確定要停用這台裝置的雲端同步並切回單機本機模式嗎？（Google 試算表裡的資料不會被刪除）')) return;
        Cloud.setEndpoint('');
        render(container, session, onExit);
      };
    }

    const copyShareBtn = container.querySelector('#t-copy-share-url');
    if (copyShareBtn) {
      copyShareBtn.onclick = async () => {
        const inp = container.querySelector('#t-cloud-share-url');
        try {
          await navigator.clipboard.writeText(inp.value);
          copyShareBtn.textContent = '✅ 已複製連線網址！';
          setTimeout(() => { copyShareBtn.textContent = '📋 複製學生連線網址'; }, 2200);
        } catch (_) {
          inp.select();
          document.execCommand('copy');
          alert('已選取並複製學生連線網址！');
        }
      };
    }

    const copyGasBtn = container.querySelector('#t-copy-gas-code');
    if (copyGasBtn) {
      copyGasBtn.onclick = async () => {
        copyGasBtn.disabled = true;
        copyGasBtn.textContent = '⏳ 讀取程式碼中...';
        try {
          const resp = await fetch('./gas-code.txt?v=20261228f');
          if (!resp.ok) throw new Error('無法讀取 gas-code.txt');
          const code = await resp.text();
          await navigator.clipboard.writeText(code);
          copyGasBtn.textContent = '✅ 已複製完整 Apps Script 程式碼！請去試算表貼上';
          setTimeout(() => { copyGasBtn.textContent = '📋 一鍵複製 Google Apps Script 程式碼'; }, 3500);
        } catch (err) {
          alert('無法自動複製，請直接開啟 ./gas-code.txt 複製程式碼。（' + err.message + '）');
          copyGasBtn.textContent = '📋 一鍵複製 Google Apps Script 程式碼';
        } finally {
          copyGasBtn.disabled = false;
        }
      };
    }

    container.querySelectorAll('[data-t-tab]').forEach(btn => {
      btn.onclick = () => { activeTab = btn.dataset.tTab; showTrash=false; render(container, session, onExit); };
    });

    const ovFilter = container.querySelector('#t-overview-class-filter');
    if (ovFilter) ovFilter.onchange = () => { filterClass = ovFilter.value; render(container, session, onExit); };

    const toggleTrash = container.querySelector('#t-toggle-trash');
    if (toggleTrash) toggleTrash.onclick=()=>{
      showTrash=!showTrash;
      render(container,session,onExit);
      container.querySelector('#t-toggle-trash').focus();
    };
    container.querySelectorAll('[data-trash-work],[data-restore-work]').forEach(btn=>{
      btn.onclick=()=>{
        const removing=btn.hasAttribute('data-trash-work');
        const id=removing ? btn.dataset.trashWork : btn.dataset.restoreWork;
        const work=(removing?allProjects:trash).find(p=>p.id===id);
        if (session?.role!=='teacher' || !work || work.isDemo) return;
        const endpoint=Cloud.getEndpoint();
        const title=work.world?.gameName || '未命名';
        const action=removing?'刪除':'還原';
        const dialog=document.createElement('dialog');
        dialog.className='work-confirm';
        dialog.setAttribute('aria-labelledby','work-question');
        dialog.innerHTML=`
          <h3 id="work-question">確定要${action}《${esc(title)}》嗎？</h3>
          <p>${esc(work.className || '未分班')}　${esc(work.studentCode)}　${esc(Store.designers(work))}<br>
            模板 ${esc(work.templateId)}　${esc(work.version || 'V1')}　${statusBadge(work.teacherReview?.status || work.status)}<br>
            最後更新　${esc(Store.formatTime(work.updatedAt))}</p>
          <p>${removing ? '作品將移到回收桶，從學生清單、審核及送印清單移除。原稿和審核紀錄會保留，老師可以還原。' :
            '還原後，學生可以重新開啟作品。若要送印，請重新核對勾選清單。'}</p>
          ${Store.shared(work) ? '<p class="alert alert-warn">這是共同作品，操作會影響所有組員。</p>' : ''}
          <p>${endpoint ? (removing?'請先讓學生同步並關閉這份作品，再確認刪除。':'同步後，原作者和組員就能看見作品。'):'目前是單機模式，只會更新這台裝置。'}</p>
          <div role="alert" hidden></div>
          <div class="work-confirm-buttons">
            <button type="button" data-cancel-work autofocus>取消</button>
            <button type="button" class="${removing?'btn-danger':'btn-primary'}" data-confirm-work>確認${action}</button>
          </div>`;
        const cancel=dialog.querySelector('[data-cancel-work]');
        const submit=dialog.querySelector('[data-confirm-work]');
        const error=dialog.querySelector('[role=alert]');
        dialog.onclose=()=>dialog.remove();
        dialog.oncancel=e=>{if(cancel.disabled)e.preventDefault();};
        cancel.onclick=()=>dialog.close();
        submit.onclick=async()=>{
          if (submit.disabled || !btn.isConnected) return;
          cancel.disabled=submit.disabled=true;
          submit.textContent='正在處理…';
          try {
            await Cloud.setProjectTrashed(work,removing,endpoint);
          } catch (err) {
            error.hidden=false;
            error.textContent=err.message || '操作未完成，請同步最新進度。';
            cancel.disabled=false;
            cancel.textContent='關閉';
            submit.hidden=true;
            cancel.focus();
            return;
          }
          dialog.close();
          if (reviewingId===id) reviewingId=null;
          selectedForPrint?.delete(id);
          if (!btn.isConnected || Store.getSession()?.role!=='teacher') return;
          const scroll=container.querySelector('.work-overview').scrollLeft;
          render(container,session,onExit);
          container.querySelector('.work-overview').scrollLeft=scroll;
          const notice=container.querySelector('#t-work-notice');
          notice.textContent=`《${title}》已${removing?'移至回收桶，可在回收桶還原。':'還原至學生進度總覽。'}`;
          notice.className='alert alert-ok';
        };
        container.append(dialog);
        dialog.showModal();
      };
    });

    const gotoRoster = container.querySelector('#t-goto-roster-btn');
    if (gotoRoster) gotoRoster.onclick = () => { activeTab = 'roster'; render(container, session, onExit); };

    // --- Roster & Class Manager events ---
    const addClassBtn = container.querySelector('#t-add-class-btn');
    if (addClassBtn) {
      addClassBtn.onclick = () => {
        const inp = container.querySelector('#t-new-class-name');
        const name = (inp.value || '').trim();
        if (!name) { alert('請輸入要新增的班別名稱！'); return; }
        if (settings.classes.includes(name)) { alert(`班別「${name}」已經存在囉！`); return; }
        settings.classes.push(name);
        Store.saveTeacherSettings(settings);
        syncSettingsToCloud();
        rosterClassFilter = name;
        render(container, session, onExit);
      };
    }

    container.querySelectorAll('[data-del-class]').forEach(btn => {
      btn.onclick = () => {
        const cls = btn.dataset.delClass;
        const countInClass = settings.roster.filter(r => r.className === cls).length;
        if (countInClass > 0) {
          alert(`「${cls}」目前還有 ${countInClass} 位學生，請先將學生移至其他班別或刪除學生後再刪除班別。`);
          return;
        }
        if (!confirm(`確定要刪除空白班別「${cls}」嗎？`)) return;
        settings.classes = settings.classes.filter(c => c !== cls);
        if (rosterClassFilter === cls) rosterClassFilter = 'ALL';
        Store.saveTeacherSettings(settings);
        syncSettingsToCloud();
        render(container, session, onExit);
      };
    });

    const rClassFilter = container.querySelector('#t-roster-class-filter');
    if (rClassFilter) rClassFilter.onchange = () => { rosterClassFilter = rClassFilter.value; render(container, session, onExit); };

    const addStBtn = container.querySelector('#t-add-st-btn');
    if (addStBtn) {
      addStBtn.onclick = () => {
        const cls = container.querySelector('#t-add-st-class').value.trim();
        const code = container.querySelector('#t-add-st-code').value.trim();
        const name = container.querySelector('#t-add-st-name').value.trim();
        const pin = container.querySelector('#t-add-st-pin').value.trim();
        if (!code || !name || !pin) { alert('請完整填寫「學生代號」、「學生姓名」與「登入密碼」！'); return; }
        const dup = settings.roster.find(r => r.className === cls && r.code.toUpperCase() === code.toUpperCase());
        if (dup) { alert(`「${cls}」已經有相同代號「${code}」的學生（${dup.displayName}），請使用不同代號！`); return; }
        settings.roster.push({ className: cls, code, displayName: name, pin });
        settings.classSize = settings.roster.length;
        Store.saveTeacherSettings(settings);
        syncSettingsToCloud();
        render(container, session, onExit);
      };
    }

    const saveRosterBtn = container.querySelector('#t-save-roster-btn');
    if (saveRosterBtn) {
      saveRosterBtn.onclick = () => {
        const oldRoster = Store.deepClone(settings.roster);
        const newRoster = Store.deepClone(settings.roster);
        const seen = new Set();
        let errMsg = '';
        container.querySelectorAll('[data-roster-row]').forEach(tr => {
          const idx = Number(tr.dataset.rosterRow);
          const cls = tr.querySelector('.r-in-class').value.trim();
          const code = tr.querySelector('.r-in-code').value.trim();
          const name = tr.querySelector('.r-in-name').value.trim();
          const pin = tr.querySelector('.r-in-pin').value.trim();
          if (!code || !name || !pin) errMsg = '每位學生的代號、姓名與密碼皆不可空白！';
          newRoster[idx] = { className: cls, code, displayName: name, pin };
        });
        if (!errMsg) {
          for (const r of newRoster) {
            const k = `${r.className}::${r.code.toUpperCase()}`;
            if (seen.has(k)) { errMsg = `班別「${r.className}」中出現重複代號「${r.code}」，請修正後再儲存！`; break; }
            seen.add(k);
          }
        }
        if (errMsg) { alert(errMsg); return; }
        settings.roster = newRoster;
        settings.classSize = newRoster.length;
        Store.saveTeacherSettings(settings);
        Store.syncProjectsWithRoster(oldRoster, newRoster);
        syncSettingsToCloud();
        alert(`✅ 已儲存全部 ${newRoster.length} 位學生名單，並同步更新既有作品！`);
        render(container, session, onExit);
      };
    }

    container.querySelectorAll('[data-del-student]').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.delStudent);
        const st = settings.roster[idx];
        if (!st) return;
        if (!confirm(`確定要從名單移除「${st.className}・${st.code} ${st.displayName}」嗎？（已建立的作品檔案不會被刪除）`)) return;
        settings.roster.splice(idx, 1);
        settings.classSize = Math.max(1, settings.roster.length);
        Store.saveTeacherSettings(settings);
        syncSettingsToCloud();
        render(container, session, onExit);
      };
    });

    const expRosterBtn = container.querySelector('#t-export-roster-csv');
    if (expRosterBtn) {
      expRosterBtn.onclick = () => {
        const csv = Store.exportRosterCsv(settings.roster);
        window.PrintExporter.triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `學生登入名單_${new Date().toISOString().slice(0, 10)}.csv`);
      };
    }

    const dlTplBtn = container.querySelector('#t-dl-roster-template');
    if (dlTplBtn) {
      dlTplBtn.onclick = () => {
        const sample = '\uFEFF班別,學生代號,學生姓名,登入密碼\n601班,60101,王小明,1101\n601班,60102,林小美,1102\n602班,60201,陳大文,2101\n';
        window.PrintExporter.triggerDownload(new Blob([sample], { type: 'text/csv;charset=utf-8' }), '學生名單匯入範本.csv');
      };
    }

    const runImportText = (rawText) => {
      const defClass = rosterClassFilter !== 'ALL' ? rosterClassFilter : (settings.classes[0] || '生態選修A班');
      const { rows, errors } = Store.parseRosterText(rawText, defClass);
      if (errors.length) {
        alert('匯入格式有誤，請檢查以下行數：\n' + errors.slice(0, 8).join('\n'));
        return;
      }
      if (!rows.length) { alert('沒有解析到任何學生資料！'); return; }
      const modeEl = container.querySelector('input[name="import-mode"]:checked');
      const mode = modeEl ? modeEl.value : 'merge';
      if (mode === 'replace') {
        if (!confirm(`確定要以新匯入的 ${rows.length} 位學生「取代」原本的 ${settings.roster.length} 位名單嗎？`)) return;
        settings.roster = rows;
        settings.classes = Array.from(new Set(rows.map(r => r.className)));
      } else {
        rows.forEach(r => {
          if (!settings.classes.includes(r.className)) settings.classes.push(r.className);
          const hit = settings.roster.find(x => x.className === r.className && x.code.toUpperCase() === r.code.toUpperCase());
          if (hit) {
            hit.displayName = r.displayName;
            hit.pin = r.pin;
          } else {
            settings.roster.push(r);
          }
        });
      }
      settings.classSize = settings.roster.length;
      Store.saveTeacherSettings(settings);
      syncSettingsToCloud();
      alert(`🎉 匯入成功！目前共 ${settings.classes.length} 個班別、${settings.roster.length} 位學生。`);
      rosterClassFilter = 'ALL';
      render(container, session, onExit);
    };

    const runImpBtn = container.querySelector('#t-run-roster-import');
    if (runImpBtn) runImpBtn.onclick = () => runImportText(container.querySelector('#t-import-roster-text').value);

    const impFile = container.querySelector('#t-import-roster-file');
    if (impFile) {
      impFile.onchange = async () => {
        const f = impFile.files[0];
        if (!f) return;
        const text = await f.text();
        container.querySelector('#t-import-roster-text').value = text;
        runImportText(text);
      };
    }

    // --- Review, Template, Pricing, Export events ---
    container.querySelectorAll('[data-review-id]').forEach(btn => {
      btn.onclick = () => { reviewingId = btn.dataset.reviewId; activeTab = 'review'; render(container, session, onExit); };
    });

    const sel = container.querySelector('#t-review-select');
    if (sel) sel.onchange = () => { reviewingId = sel.value; render(container, session, onExit); };

    container.querySelectorAll('[data-t-art-preview]').forEach(img => {
      img.onclick = async () => {
        const aid = img.dataset.tArtPreview;
        const aname = img.dataset.tArtName || aid;
        const pid = img.dataset.tProjId;
        const modal = document.createElement('div');
        modal.className = 'art-modal-backdrop';
        modal.innerHTML = `<div class="art-modal-dialog" style="max-width:560px;">
          <div class="art-modal-header">
            <h3 style="margin:0;">🖼️ 手繪原稿預覽：${esc(aid)}（${esc(aname)}）</h3>
            <button type="button" class="btn-sm" data-close-m="1">✕ 關閉</button>
          </div>
          <div class="lightbox-img-frame">
            <img id="t-lb-img" src="${img.src}" alt="${esc(aname)}">
          </div>
          <div style="text-align:right;"><button type="button" class="btn-primary btn-sm" data-close-m="1">關閉預覽</button></div>
        </div>`;
        modal.onclick = e => { if (e.target === modal || e.target.closest('[data-close-m]')) modal.remove(); };
        document.body.appendChild(modal);
        const blob = await Store.getArtBlob(pid, aid);
        const big = blob && (blob.editedDataUrl || blob.originalDataUrl);
        const im = modal.querySelector('#t-lb-img');
        if (big && im) im.src = big;
      };
    });

    const applyReview = async (newStatus, actionLabel) => {
      const target = allProjects.find(p => p.id === reviewingId);
      if (!target) return;
      const newName = container.querySelector('#t-fix-name').value.trim();
      const newGoal = container.querySelector('#t-fix-goal').value.trim();
      const fb = container.querySelector('#t-feedback').value.trim();
      const customOk = container.querySelector('#t-approve-custom').checked;
      const changes = [];
      if (newName && newName !== target.world.gameName) {
        changes.push(`名稱「${target.world.gameName}」→「${newName}」`);
        target.world.gameName = newName;
      }
      if (newGoal && newGoal !== target.world.playerGoal) {
        changes.push('修正遊戲目標文字');
        target.world.playerGoal = newGoal;
      }
      target.teacherReview = target.teacherReview || { history: [] };
      target.teacherReview.feedback = fb;
      target.teacherReview.customRuleApproved = customOk;
      if (newStatus) {
        target.status = newStatus;
        target.teacherReview.status = newStatus;
      }
      target.teacherReview.history = target.teacherReview.history || [];
      target.teacherReview.history.unshift({
        date: new Date().toISOString().slice(0, 10),
        action: actionLabel,
        note: [changes.join('、'), fb || '無補充'].filter(Boolean).join('｜')
      });
      if (Cloud && Cloud.isConfigured() && target.team) {
        const result = await Cloud.teacherSaveProject(target);
        if (!result.ok) { alert(result.error || '同步失敗，請同步最新進度。'); return; }
      }
      Store.upsertProject(target, session);
      if (Cloud && Cloud.isConfigured() && !target.team) Cloud.teacherSaveProject(target);
      alert(`已儲存：${actionLabel}！`);
      render(container, session, onExit);
    };

    const btnApp = container.querySelector('#t-btn-approve');
    if (btnApp) btnApp.onclick = () => applyReview('approved', '核准正式出版');
    const btnRev = container.querySelector('#t-btn-revision');
    if (btnRev) btnRev.onclick = () => applyReview('revision', '退回學生修改');
    const btnFix = container.querySelector('#t-btn-save-edit');
    if (btnFix) btnFix.onclick = () => applyReview(null, '教師協助錯字微調');

    const saveTplBtn = container.querySelector('#t-save-tpl-cfg');
    if (saveTplBtn) {
      saveTplBtn.onclick = () => {
        const prevPin = settings.teacherPin || 'admin';
        container.querySelectorAll('.t-tpl-toggle').forEach(cb => { settings.enabledTemplates[cb.dataset.tid] = cb.checked; });
        settings.allowAdvancedOptions = container.querySelector('#t-allow-adv').checked;
        settings.allowCustomRules = container.querySelector('#t-allow-custom').checked;
        settings.deadline = container.querySelector('#t-deadline').value;
        settings.teacherPin = container.querySelector('#t-pin').value.trim() || 'admin';
        Store.saveTeacherSettings(settings);
        syncSettingsToCloud(prevPin);
        alert('模板與權限設定已儲存！');
        render(container, session, onExit);
      };
    }

    const savePriceBtn = container.querySelector('#t-save-pricing');
    if (savePriceBtn) {
      savePriceBtn.onclick = () => {
        settings.studentTargetBudget = Number(container.querySelector('#p-target-budget').value || 300);
        settings.classSize = Number(container.querySelector('#p-class-size').value || 14);
        settings.printSpecs.maxCardsPerSet = Number(container.querySelector('#p-max-cards').value || 27);
        container.querySelectorAll('.p-unit-input').forEach(inp => {
          settings.unitPrices[inp.dataset.pk] = Number(inp.value || 0);
        });
        Store.saveTeacherSettings(settings);
        syncSettingsToCloud();
        alert('印刷單價與預算參數已更新！');
        render(container, session, onExit);
      };
    }

    const expClassSel = container.querySelector('#t-export-class-filter');
    if (expClassSel) expClassSel.onchange = () => { exportClassFilter = expClassSel.value; render(container, session, onExit); };

    const csvBtn = container.querySelector('#t-download-csv');
    if (csvBtn) {
      csvBtn.onclick = () => {
        const csv = window.BudgetEngine.exportClassCsv(allProjects, settings, exportClassFilter);
        window.PrintExporter.triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `全班桌遊採購與印刷清單_${new Date().toISOString().slice(0, 10)}.csv`);
      };
    }

    const bSheet = container.querySelector('#t-batch-sheet');
    if (bSheet) bSheet.onchange = () => { batchSheet = bSheet.value; render(container, session, onExit); };
    const bBleed = container.querySelector('#t-batch-bleed');
    if (bBleed) bBleed.onchange = () => { batchBleed = Number(bBleed.value || 3); render(container, session, onExit); };
    container.querySelectorAll('.t-print-pick').forEach(cb => {
      cb.onchange = () => {
        if (cb.checked) selectedForPrint.add(cb.value);
        else selectedForPrint.delete(cb.value);
      };
    });
    container.querySelectorAll('[data-batch-pdf]').forEach(btn => {
      btn.onclick = async () => {
        const chosen = allProjects.filter(p => selectedForPrint.has(p.id));
        if (!chosen.length) { alert('請至少勾選一份作品！'); return; }
        btn.disabled = true;
        const orig = btn.textContent;
        btn.textContent = '⏳ 正在產生 300 DPI PDF...';
        try {
          await window.PrintExporter.exportPdf(btn.dataset.batchPdf, chosen, { sheetKey: batchSheet, bleedMm: batchBleed });
        } finally {
          btn.disabled = false;
          btn.textContent = orig;
        }
      };
    });
  }

  window.TeacherPanel = { render };
})();
