'use strict';
/**
 * teacher-panel.js — 獨立教師管理後台
 * 1. 全班學生進度總覽
 * 2. 作品審核（檢視規則、試玩、美術原稿、回饋、退回、核可自訂規則、改錯字留紀錄、核准出版）
 * 3. 模板與設計自由度設定
 * 4. 出版預算與廠商單價設定
 * 5. 全班統計、CSV 匯出與批次／合併送印 PDF
 */
(function () {
  const DATA = window.WORKSHOP_DATA;
  let activeTab = 'overview';
  let reviewingId = null;
  let batchSheet = 'A3';
  let batchBleed = 3;
  let selectedForPrint = new Set();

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
    const allProjects = window.WorkshopStore.loadAllProjects();

    const tabBtns = [
      ['overview', '📋 學生進度總覽'],
      ['review', '🔍 作品審核區'],
      ['templates', '🎛️ 模板與權限設定'],
      ['pricing', '💰 預算與單價設定'],
      ['export', '🖨️ 全班統計與批次送印']
    ].map(([id, lbl]) => `<button type="button" class="tab-btn ${activeTab === id ? 'active' : ''}" data-t-tab="${id}">${lbl}</button>`).join('');

    let body = '';
    if (activeTab === 'overview') body = renderOverview(allProjects, settings);
    else if (activeTab === 'review') body = renderReview(allProjects, settings);
    else if (activeTab === 'templates') body = renderTemplatesConfig(settings);
    else if (activeTab === 'pricing') body = renderPricingConfig(settings);
    else body = renderBatchExport(allProjects, settings);

    container.innerHTML = `
      <div class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.6rem;margin-bottom:0.8rem;">
          <div>
            <span class="badge badge-ok">教師管理模式</span>
            <h2 style="margin:0.2rem 0 0;">🏫 教師管理後台（${esc(DATA.common.course.courseName)}）</h2>
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <button type="button" class="btn-sm" id="t-export-all-json">💾 匯出全班資料備份 JSON</button>
            <button type="button" class="btn-sm" id="t-exit-btn">← 返回首頁</button>
          </div>
        </div>
        <div class="alert alert-info" style="font-size:0.88rem;">
          <strong>🔒 隱私與部署提醒：</strong>目前為純前端本機離線模式（資料存於此裝置瀏覽器），不會上傳學生姓名或圖片至公開網路。若需跨平板即時同步，請依 <code>docs/05-backend-and-backup-guide.md</code> 串接 Google Apps Script 或 Supabase。
        </div>
        <div class="tabs">${tabBtns}</div>
        <div id="teacher-tab-body">${body}</div>
      </div>`;

    bindEvents(container, session, settings, allProjects, onExit);
  }

  function renderOverview(projects, settings) {
    const rows = projects.map(p => {
      const check = window.RulesEngine.checkRules(p, settings);
      const artList = window.RulesEngine.getRequiredArtAssets(p);
      const artDone = artList.filter(a => p.artAssets && p.artAssets[a.id]).length;
      const budget = window.BudgetEngine.calculate(p, settings);
      const st = p.teacherReview?.status || p.status || 'draft';
      return `<tr>
        <td><strong>${esc(p.studentCode)}</strong>${p.isDemo ? ' <span class="badge badge-adv">示範</span>' : ''}<br><span style="font-size:0.82rem;color:var(--muted);">${esc(p.designerName)}</span></td>
        <td><strong>${esc(p.world?.gameName || '未命名')}</strong><br><span style="font-size:0.8rem;">版本 ${esc(p.version || 'V1')}</span></td>
        <td>模板 ${esc(p.templateId)}</td>
        <td>STEP 0${p.currentStep || 1}</td>
        <td><span class="badge ${check.summary.error ? 'badge-err' : 'badge-ok'}">過${check.summary.pass}/警${check.summary.warn}/錯${check.summary.error}</span></td>
        <td>${(p.playtests || []).length} 次</td>
        <td>${artDone} / ${artList.length}</td>
        <td><strong style="color:${budget.overBudget ? 'var(--danger)' : 'var(--ok)'};">\$${budget.total}</strong></td>
        <td>${statusBadge(st)}</td>
        <td style="font-size:0.8rem;">${esc(window.WorkshopStore.formatTime(p.updatedAt))}</td>
        <td><button type="button" class="btn-sm btn-primary" data-review-id="${esc(p.id)}">審核</button></td>
      </tr>`;
    }).join('');

    return `
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr><th>學生代號</th><th>桌遊名稱</th><th>模板</th><th>進度</th><th>規則檢查</th><th>試玩</th><th>美術進度</th><th>預估成本</th><th>審核狀態</th><th>最後更新</th><th>操作</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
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
          ${projects.map(p => `<option value="${esc(p.id)}" ${p.id === target.id ? 'selected' : ''}>[${esc(p.studentCode)}] ${esc(p.world?.gameName || '未命名')}（模板${esc(p.templateId)}・${p.isDemo ? '示範' : '學生'}）</option>`).join('')}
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
          <div style="max-height:240px;overflow:auto;background:#fff;border:1px solid var(--line);border-radius:8px;padding:8px;font-size:0.86rem;">
            ${rb.sections.map(s => `<div style="margin-bottom:5px;"><strong>${s.num}. ${esc(s.title)}：</strong><span style="white-space:pre-line;">${esc(s.content)}</span></div>`).join('')}
          </div>
          <h4 style="margin-top:0.8rem;">🔎 自動檢查結果（通過 ${check.summary.pass}／建議 ${check.summary.warn}／必改 ${check.summary.error}）</h4>
          <ul style="margin:0;padding-left:1.2rem;font-size:0.86rem;">
            ${check.checks.filter(c => c.level !== 'pass').map(c => `<li><strong>[${c.level === 'error' ? '必須修正' : '建議修改'}]</strong> ${esc(c.message)}</li>`).join('') || '<li>所有檢核項目皆已通過！</li>'}
          </ul>
          <h4 style="margin-top:0.8rem;">🧪 試玩紀錄（${(target.playtests || []).length} 筆）</h4>
          ${(target.playtests || []).map(pt => `<div style="background:#fff;border:1px solid var(--line);border-radius:8px;padding:6px 8px;margin-bottom:4px;font-size:0.84rem;">
            <strong>${esc(pt.date)}｜試玩者：${esc(pt.tester)}（${esc(pt.version)}・${pt.minutes}分）</strong><br>
            反思修改：${esc(pt.reflection)}
          </div>`).join('') || '<p style="font-size:0.86rem;color:var(--muted);">尚未填寫試玩紀錄。</p>'}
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
              <input type="checkbox" id="t-approve-custom" style="width:20px;min-height:20px;" ${rev.customRuleApproved ? 'checked' : ''}>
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

          <h4>🎨 美術原稿檢視（${artList.filter(a => target.artAssets && target.artAssets[a.id]).length}/${artList.length} 已上傳）</h4>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;max-height:170px;overflow:auto;">
            ${artList.map(a => {
              const up = target.artAssets && target.artAssets[a.id];
              return `<div style="border:1px solid var(--line);border-radius:6px;padding:4px;font-size:0.76rem;text-align:center;">
                <div style="font-weight:700;">${esc(a.id)}</div>
                ${up && up.thumbDataUrl ? `<img src="${up.thumbDataUrl}" style="width:100%;height:54px;object-fit:cover;border-radius:4px;">` : '<div style="height:54px;display:grid;place-items:center;color:#789;background:#f5f7f6;">未上傳</div>'}
                <div>${esc(a.name)}</div>
              </div>`;
            }).join('')}
          </div>

          <h4 style="margin-top:0.8rem;">📜 教師修改與審核紀錄</h4>
          <ul style="margin:0;padding-left:1.2rem;font-size:0.82rem;">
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
              <input type="checkbox" class="t-tpl-toggle" data-tid="${t.id}" style="width:20px;min-height:20px;" ${settings.enabledTemplates[t.id] !== false ? 'checked' : ''}>
              <strong>${t.icon} 模板 ${t.id}：${esc(t.name)}</strong>（${esc(t.players)}）
            </label>`).join('')}
          <hr style="border:none;border-top:1px solid var(--line);margin:0.8rem 0;">
          <label style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.5rem;cursor:pointer;">
            <input type="checkbox" id="t-allow-adv" style="width:20px;min-height:20px;" ${settings.allowAdvancedOptions ? 'checked' : ''}>
            <strong>開放「★進階選項」</strong>（理解基礎規則後開放）
          </label>
          <label style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.5rem;cursor:pointer;">
            <input type="checkbox" id="t-allow-custom" style="width:20px;min-height:20px;" ${settings.allowCustomRules ? 'checked' : ''}>
            <strong>開放「10% 自訂創作選項」</strong>（仍須教師核可）
          </label>
          <div style="margin-top:0.7rem;">
            <label><strong>課程繳交截止日期：</strong></label>
            <input type="date" id="t-deadline" value="${esc(settings.deadline || '')}">
          </div>
          <div style="margin-top:0.7rem;">
            <label><strong>教師後台本機切換密碼（PIN）：</strong></label>
            <input type="text" id="t-pin" value="${esc(settings.teacherPin || '2026')}">
          </div>
          <button type="button" class="btn-primary" id="t-save-tpl-cfg" style="margin-top:0.8rem;">💾 儲存模板與自由度設定</button>
        </div>

        <div class="panel">
          <h3>🪪 學生代號登入名單（共 ${settings.roster.length} 人）</h3>
          <p style="font-size:0.86rem;color:var(--muted);">使用「代號＋4碼登入碼」保護國小學生個資，不蒐集真實姓名與信箱。</p>
          <div style="max-height:300px;overflow:auto;">
            <table class="data-table">
              <thead><tr><th>代號</th><th>登入碼</th><th>顯示稱呼</th></tr></thead>
              <tbody>
                ${settings.roster.map(r => `<tr><td><strong>${esc(r.code)}</strong></td><td><code>${esc(r.pin)}</code></td><td>${esc(r.displayName)}</td></tr>`).join('')}
              </tbody>
            </table>
          </div>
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
        ${fields.map(([k, lbl]) => `<div><label style="font-size:0.86rem;"><strong>${lbl}</strong></label><input type="number" step="0.01" class="p-unit-input" data-pk="${k}" value="${u[k]}"></div>`).join('')}
      </div>
      <button type="button" class="btn-primary" id="t-save-pricing" style="margin-top:0.9rem;">💾 更新單價並重算全班預算</button>`;
  }

  function renderBatchExport(projects, settings) {
    const stats = window.BudgetEngine.summarizeClass(projects, settings);
    const imp = window.PrintExporter.computeImposition(batchSheet, batchBleed, 4, 8, 63, 88);
    if (selectedForPrint.size === 0) projects.forEach(p => selectedForPrint.add(p.id));

    return `
      ${stats.isUsingDemoFallback ? '<div class="alert alert-info">目前尚無學生正式作品，以下統計先以 5 份示範作品預覽；當學生開始建立作品後會自動改為統計學生作品！</div>' : ''}
      <div class="grid-4" style="margin-bottom:0.9rem;">
        <div class="panel panel-tint"><strong>統計套數 / 已核准</strong><div style="font-size:1.5rem;font-weight:800;">${stats.count} 套 / ${stats.approvedCount} 核准</div></div>
        <div class="panel panel-tint"><strong>卡牌總張數</strong><div style="font-size:1.5rem;font-weight:800;">${stats.totalCards} 張</div></div>
        <div class="panel panel-tint"><strong>棋盤與公版配件</strong><div style="font-size:0.92rem;font-weight:700;">A3:${stats.boardsA3} / A4:${stats.boardsA4}<br>骰:${stats.totalDice} / 米寶:${stats.totalMeeples} / 方塊:${stats.totalCubes}</div></div>
        <div class="panel panel-tint"><strong>預估全班總費 / 上限</strong><div style="font-size:1.4rem;font-weight:800;color:${stats.totalCost > stats.classBudgetLimit ? 'var(--danger)' : 'var(--ok)'};">\$${stats.totalCost} / \$${stats.classBudgetLimit}</div></div>
      </div>

      <div class="panel">
        <h3>📊 各模板分布與統計表匯出</h3>
        <p>模板A：${stats.byTemplate.A}人 ｜ 模板B：${stats.byTemplate.B}人 ｜ 模板C：${stats.byTemplate.C}人 ｜ 模板D：${stats.byTemplate.D}人 ｜ 模板E：${stats.byTemplate.E}人</p>
        <button type="button" class="btn-gold" id="t-download-csv">📥 匯出全班統計與配件採買表 (CSV)</button>
      </div>

      <div class="panel">
        <h3>🖨️ 全班合併送印拼版與 PDF 輸出</h3>
        <div class="alert alert-warn" style="font-size:0.86rem;">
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
          <div class="alert alert-info" style="margin:0;font-size:0.84rem;">
            <strong>自動拼版試算：</strong>每張 ${imp.sheetKey} 可排 <strong>${imp.cols}×${imp.rows}＝${imp.perSheet} 張</strong> 63×88mm 卡牌（${imp.rotated ? '90°橫排最佳化' : '直排'}；${imp.uprightNote}）
          </div>
        </div>

        <div style="margin-bottom:0.7rem;">
          <strong>勾選要納入本次批次送印的作品：</strong>
          <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-top:0.35rem;">
            ${projects.map(p => `<label style="border:1px solid var(--line);border-radius:8px;padding:4px 8px;font-size:0.86rem;cursor:pointer;">
              <input type="checkbox" class="t-print-pick" value="${esc(p.id)}" ${selectedForPrint.has(p.id) ? 'checked' : ''} style="width:16px;min-height:16px;"> [${esc(p.studentCode)}] ${esc(p.world?.gameName || '未命名')}
            </label>`).join('')}
          </div>
        </div>

        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
          <button type="button" class="btn-primary" data-batch-pdf="cards_front">🎴 合併輸出卡牌正面 PDF</button>
          <button type="button" class="btn-primary" data-batch-pdf="cards_back">🔁 合併輸出卡牌背面 PDF（鏡射對位）</button>
          <button type="button" data-batch-pdf="board">🗺️ 批次輸出棋盤 PDF</button>
          <button type="button" data-batch-pdf="cover">📦 批次輸出封面 PDF</button>
          <button type="button" data-batch-pdf="rulebook">📖 批次輸出規則書 PDF</button>
          <button type="button" class="btn-gold" data-batch-pdf="all">📚 匯出完整出版 PDF 合輯</button>
        </div>
      </div>`;
  }

  function bindEvents(container, session, settings, allProjects, onExit) {
    container.querySelector('#t-exit-btn').onclick = onExit;
    container.querySelector('#t-export-all-json').onclick = () => {
      const payload = { exportedAt: window.WorkshopStore.nowIso(), settings, projects: allProjects };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      window.PrintExporter.triggerDownload(blob, `全班桌遊工坊備份_${new Date().toISOString().slice(0, 10)}.json`);
    };

    container.querySelectorAll('[data-t-tab]').forEach(btn => {
      btn.onclick = () => { activeTab = btn.dataset.tTab; render(container, session, onExit); };
    });

    container.querySelectorAll('[data-review-id]').forEach(btn => {
      btn.onclick = () => { reviewingId = btn.dataset.reviewId; activeTab = 'review'; render(container, session, onExit); };
    });

    const sel = container.querySelector('#t-review-select');
    if (sel) sel.onchange = () => { reviewingId = sel.value; render(container, session, onExit); };

    const applyReview = (newStatus, actionLabel) => {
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
      window.WorkshopStore.upsertProject(target, session);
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
        container.querySelectorAll('.t-tpl-toggle').forEach(cb => { settings.enabledTemplates[cb.dataset.tid] = cb.checked; });
        settings.allowAdvancedOptions = container.querySelector('#t-allow-adv').checked;
        settings.allowCustomRules = container.querySelector('#t-allow-custom').checked;
        settings.deadline = container.querySelector('#t-deadline').value;
        settings.teacherPin = container.querySelector('#t-pin').value.trim() || '2026';
        window.WorkshopStore.saveTeacherSettings(settings);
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
        window.WorkshopStore.saveTeacherSettings(settings);
        alert('印刷單價與預算參數已更新！');
        render(container, session, onExit);
      };
    }

    const csvBtn = container.querySelector('#t-download-csv');
    if (csvBtn) {
      csvBtn.onclick = () => {
        const csv = window.BudgetEngine.exportClassCsv(allProjects, settings);
        window.PrintExporter.triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `全班桌遊統計與採買_${new Date().toISOString().slice(0, 10)}.csv`);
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
