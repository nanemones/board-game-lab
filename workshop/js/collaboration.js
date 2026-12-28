'use strict';
(function () {
  const Store = window.WorkshopStore;
  const Cloud = window.CloudSync;
  const code = c => String(c || '').trim().toUpperCase();
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const label = p => (p.world?.gameName || '未命名') + '｜' + (p.designerName || p.studentCode) + ' ' + p.studentCode
    + '｜' + p.templateId + '・' + (p.version || 'V1') + '｜' + Store.formatTime(p.updatedAt) + '・' + p.id.slice(-5);

  function mount(root, settings, all, sheetUrl) {
    const ready = Cloud.supportsTeams();
    const modern = Cloud.separateTeams();
    root.innerHTML = `
      <h3>共同創作</h3>
      <p>選一份大家要接著做的作品，再勾選同班夥伴。每個人都用自己的帳號，其他草稿會各自保留。</p>
      ${Cloud.isConfigured() && !modern ? `<div class="alert alert-warn"><strong>${ready ? '目前使用 1.1，請升級至 1.2' : '雲端共作待啟用'}</strong>　請先按「同步全班最新進度」。若仍顯示此訊息，更新原部署即可啟用名單獨立儲存與組員編輯位置。
        <div class="team-actions"><button id="t-copy-gas-code" class="btn-sm">複製新版 Apps Script 程式碼</button>
        ${Cloud.getEndpoint() === Cloud.DEFAULT_CLOUD_URL ? `<a href="${esc(sheetUrl)}" target="_blank" rel="noopener">開啟原試算表 ↗</a>` : ''}</div>
        <details><summary>如何更新原本的部署</summary>
          <p>從原試算表的「擴充功能」開啟 Apps Script，先備份現有程式並核對自訂設定。使用<a href="./gas-code.txt?v=20261228f" target="_blank" rel="noopener">新版程式碼</a>儲存後，選「部署 → 管理部署作業 → 原部署的鉛筆 → 新版本 → 部署」。沿用原網址、試算表與權限。</p>
        </details></div>` : modern ? '<div class="alert alert-ok">雲端 1.2 已啟用。學生可以繼續編輯，儲存名單會保留雲端最新作品。若另一位老師調整了名單，會先請你核對。</div>' : ''}
      <div class="team-select">
        <label>1　選班別<select id="team-class">${settings.classes.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
        <label>2　選主要作品<select id="team-project"></select></label>
      </div>
      <div id="team-form"></div>
      <div id="team-message" role="status"></div>
      <h3>這個班的共作作品</h3>
      <div id="team-list"></div>`;
    const el = id => root.querySelector('#team-' + id);
    const cls = el('class'), pick = el('project'), form = el('form');
    const items = () => all.filter(p => !p.isDemo && p.className === cls.value);
    const notify = (message = '', ok = false) => {
      el('message').className = message ? 'alert ' + (ok ? 'alert-ok' : 'alert-warn') : '';
      el('message').textContent = message;
    };
    function showWork() {
      notify();
      const p = items().find(x => x.id === pick.value);
      if (!p) { form.textContent = ''; return; }
      const roster = settings.roster.filter(r => r.className === cls.value && r.code);
      const owner = code(p.studentCode);
      const partners = (p.team?.members || []).map(m => code(m.code));
      const ids = roster.map(r => code(r.code));
      if (!ids.includes(owner) || new Set(ids).size !== ids.length) {
        form.innerHTML = '<p class="alert alert-warn">原作者不在班級名單內，或代號有重複。請先核對班別與名單。</p>';
        return;
      }
      form.innerHTML = `<h3>3　勾選共作夥伴</h3>
        <div class="team-grid">${roster.map((r,i) => {
          const own = code(r.code) === owner;
          return `<label><input type="checkbox" data-member="${i}" ${own || partners.includes(code(r.code)) ? 'checked' : ''} ${own ? 'disabled' : ''}>
            <span>${esc(r.displayName)}　${esc(r.code)}${own ? '（原作者）' : ''}</span></label>`;
        }).join('')}</div>
        <div class="alert alert-info" aria-live="polite" id="team-count"></div>
        <p>原作者固定保留。共作期間，組員都能改規則、補圖和試玩，學生不能刪除這份作品。不同欄位會自動合併。兩人改到同一格時，請一起核對畫面上的兩種改法。</p>
        <div class="team-actions"><button id="team-save" class="btn-primary">儲存共作名單</button>
          ${partners.length ? '<button id="team-stop" class="btn-danger">結束共作</button>' : ''}</div>`;
      const selected = () => [...form.querySelectorAll('input:checked:not(:disabled)')].map(box => {
        const { code, displayName } = roster[Number(box.dataset.member)];
        return { code, displayName };
      });
      const update = () => {
        const chosen = selected();
        el('count').textContent = '共 ' + (chosen.length + 1) + ' 人 ｜ ' + Store.designers({ ...p, team: { members: chosen } });
        el('save').disabled = !ready || !chosen.length || (chosen.length === partners.length && chosen.every(m => partners.includes(code(m.code))));
        if (el('stop')) el('stop').disabled = !ready;
      };
      async function save(members) {
        const title = p.world?.gameName || '未命名';
        const names = Store.designers({ ...p, team: { members } });
        if (!confirm(members.length ? `確認讓 ${names} 一起編輯《${title}》？未勾選的同學會失去編輯權。` :
          `結束《${title}》的共作？作品與修改都會保留，只有原作者能繼續編輯。`)) return;
        root.inert = true;
        notify('正在儲存名單…');
        try {
          const next = await Cloud.setCollaborators(p, members);
          all[all.indexOf(p)] = next;
          showClass(p.id);
          notify((Cloud.isConfigured() ? '雲端已更新' : '僅這台裝置已更新') + '。同學可以繼續編輯。新加入的組員可在「我的作品」查看。', true);
        } catch (error) { notify(error.message); }
        finally { root.inert = false; }
      }
      form.onchange = update;
      el('save').onclick = () => save(selected());
      if (el('stop')) el('stop').onclick = () => save([]);
      update();
    }
    function showClass(id) {
      const works = items();
      pick.innerHTML = `<option value="">${works.length ? '請選擇要一起做的作品' : '這個班尚無作品，請先建立並同步一份草稿'}</option>` +
        works.map(p => `<option value="${esc(p.id)}">${esc(label(p))}</option>`).join('');
      pick.value = id || '';
      showWork();
      el('list').innerHTML = works.filter(Store.shared).map(p => `<div class="team-row">
        <div><strong>${esc(label(p))}</strong><br>${p.team.members.length+1} 人 ｜ ${esc(Store.designers(p))}</div>
        <button class="btn-sm" data-team="${esc(p.id)}">調整成員</button></div>`).join('') || '<p>尚未設定共作作品。</p>';
      el('list').querySelectorAll('[data-team]').forEach(btn => {
        btn.onclick = () => { pick.value = btn.dataset.team; showWork(); pick.focus(); };
      });
    }
    cls.onchange = () => showClass();
    pick.onchange = showWork;
    showClass();
  }
  window.WorkshopTeams = { mount };
})();
