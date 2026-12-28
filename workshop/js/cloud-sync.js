'use strict';
/**
 * cloud-sync.js — Google 試算表＋雲端硬碟 (Google Apps Script) 跨裝置同步客戶端
 * - 使用 text/plain POST 避免 Apps Script CORS preflight 問題（相容 Chrome / iPad Safari）
 * - 支援三層連線設定：內建預設網址 > 網址參數 ?cloud=...（自動記憶） > 教師後台設定
 * - 斷網容錯：本機 localStorage / IndexedDB 永遠優先立即存檔，離線時自動排隊，連網自動補傳
 * - 個資保護：公開載入僅回傳班別清單與課程設定，學生姓名／密碼與作品皆於 Apps Script 端驗證後才回傳
 */
(function () {
  // 已自動串接老師的 Google 試算表雲端資料庫，全班 iPad 與任何瀏覽器打開即自動同步：
  const DEFAULT_CLOUD_URL = 'https://script.google.com/macros/s/AKfycbzdAoP7UohHLv4RGjKVQtrCYYwGr6JvUL85kXfqsnN1bJiskySUQXcAUpzD8EUNbp9KIw/exec';
  const RETIRED_CLOUD_URLS = new Set([
    'https://script.google.com/macros/s/AKfycbwjqLkQRViVmnHiiSlYjQlUiFnIYy1iD4r_zB1jRBBgCxpjbsrOor8jI6Ylz9TFN5hE/exec'
  ]);
  const LS_CLOUD_URL = 'eco_bgw_cloud_url_v1';
  const LS_PENDING = 'eco_bgw_cloud_pending_v1';
  const SS_AUTH_SECRET = 'eco_bgw_auth_secret_v1';

  let status = {
    state: 'idle', // idle | syncing | synced | offline | error
    message: '本機離線模式',
    lastSyncAt: ''
  };
  const listeners = new Set();
  const projectPushTimers = new Map();
  const writes = new Map();
  let teamEndpoint = '';
  const supportsTeams = () => !isConfigured() || teamEndpoint === getEndpoint();

  // Serialize autosave and image updates on each device. Other devices use server revisions.
  function serialize(id, fn) {
    const task = (writes.get(id) || Promise.resolve()).then(fn, fn);
    writes.set(id, task);
    const done = () => { if (writes.get(id) === task) writes.delete(id); };
    task.then(done, done);
    return task;
  }

  function recoveryKey(session) {
    return 'eco_bgw_recovery_v1_' + JSON.stringify([getEndpoint(), session.className, session.studentCode]);
  }
  function recoveries(session) {
    return JSON.parse(localStorage.getItem(recoveryKey(session)) || '[]');
  }
  function remember(session, project, clear = false) {
    const list = recoveries(session);
    const kept = list.filter(p => p.id !== project.id || (clear && p.updatedAt !== project.updatedAt));
    if (!clear) kept.push(project);
    if (kept.length) localStorage.setItem(recoveryKey(session), JSON.stringify(kept));
    else localStorage.removeItem(recoveryKey(session));
  }
  async function finishSaves(session) {
    for (const [id, timer] of projectPushTimers) {
      clearTimeout(timer);
      projectPushTimers.delete(id);
      const p = window.WorkshopStore.getProjectById(id);
      if (p) pushProjectNow(session, p);
    }
    await Promise.allSettled([...writes.values()]);
  }

  async function setCollaborators(p, members) {
    const Store = window.WorkshopStore;
    const list = Store.loadAllProjects();
    const target = list.find(x => x.id === p.id);
    if (Store.getSession()?.role !== 'teacher' || !target || target.isDemo || target.team?.rev !== p.team?.rev || target.updatedAt !== p.updatedAt)
      throw new Error('請由老師同步最新進度後再設定。');
    let next;
    if (isConfigured()) {
      if (loadPendingIds().includes(p.id)) throw new Error('此裝置還有未同步的草稿，請原作者先確認。');
      const auth = getAuthSecret();
      if (!supportsTeams() || auth?.role !== 'teacher') throw new Error('請先更新雲端程式，再重新登入教師後台。');
      const result = await postAction('teacherSetCollaborators', {
        teacherPin: auth.teacherPin, projectId: p.id, memberCodes: members.map(m => m.code),
        rev: p.team?.rev || '', updatedAt: p.updatedAt || ''
      });
      if (!result.ok || !result.project) throw new Error(result.error || '無法設定，請同步最新進度。');
      next = result.project;
    } else {
      next = { ...target, updatedAt: Store.nowIso(), team: { rev: 'local-' + Date.now(), members } };
    }
    Store.saveAllProjects(Store.loadAllProjects().map(x => x.id === p.id ? next : x));
    return next;
  }

  function notify() {
    listeners.forEach(fn => {
      try { fn(getStatus()); } catch (_) {}
    });
  }

  function setStatus(state, message) {
    status = {
      state,
      message,
      lastSyncAt: state === 'synced' ? new Date().toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }) : status.lastSyncAt
    };
    notify();
  }

  function normalizeUrl(url) {
    const u = String(url || '').trim();
    if (!u) return '';
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec(\?.*)?$/.test(u)
      && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u)) {
      return '';
    }
    return u.split('?')[0];
  }

  function getEndpoint() {
    try {
      const raw = localStorage.getItem(LS_CLOUD_URL);
      if (raw === 'DISABLED') return '';
      const saved = normalizeUrl(raw);
      if (saved && !RETIRED_CLOUD_URLS.has(saved)) return saved;
    } catch (_) {}
    try {
      const s = window.WorkshopStore && window.WorkshopStore.loadTeacherSettings();
      const fromSet = normalizeUrl(s && s.cloudSyncEndpoint);
      if (fromSet && !RETIRED_CLOUD_URLS.has(fromSet)) return fromSet;
    } catch (_) {}
    return normalizeUrl(DEFAULT_CLOUD_URL);
  }

  function setEndpoint(rawUrl) {
    const raw = String(rawUrl || '').trim();
    if (!raw) {
      localStorage.setItem(LS_CLOUD_URL, 'DISABLED');
      if (window.WorkshopStore) {
        const s = window.WorkshopStore.loadTeacherSettings();
        s.cloudSyncEndpoint = '';
        window.WorkshopStore.saveTeacherSettings(s);
      }
      setStatus('idle', '本機離線模式');
      return '';
    }
    const clean = normalizeUrl(raw);
    if (!clean) {
      throw new Error('網址格式不正確！請貼上 Google Apps Script 部署後的網頁應用程式網址（開頭 https://script.google.com/macros/s/... 結尾 /exec）。');
    }
    localStorage.setItem(LS_CLOUD_URL, clean);
    if (window.WorkshopStore) {
      const s = window.WorkshopStore.loadTeacherSettings();
      s.cloudSyncEndpoint = clean;
      window.WorkshopStore.saveTeacherSettings(s);
    }
    return clean;
  }

  function isConfigured() {
    return Boolean(getEndpoint());
  }

  function getStatus() {
    return {
      ...status,
      configured: isConfigured(),
      endpoint: getEndpoint(),
      online: navigator.onLine !== false
    };
  }

  function onStatusChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function setAuthSecret(secretObj) {
    try {
      if (!secretObj) sessionStorage.removeItem(SS_AUTH_SECRET);
      else sessionStorage.setItem(SS_AUTH_SECRET, JSON.stringify(secretObj));
    } catch (_) {}
  }

  function getAuthSecret() {
    try {
      const raw = sessionStorage.getItem(SS_AUTH_SECRET);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  // Auto-read ?cloud=https://script.google.com/.../exec once from URL and remember it forever on this iPad/browser
  function absorbUrlParam() {
    try {
      const params = new URLSearchParams(window.location.search);
      const cloudParam = params.get('cloud');
      if (cloudParam) {
        const clean = normalizeUrl(cloudParam);
        if (clean) {
          localStorage.setItem(LS_CLOUD_URL, clean);
          params.delete('cloud');
          const qs = params.toString();
          const nextUrl = window.location.pathname + (qs ? '?' + qs : '') + window.location.hash;
          window.history.replaceState({}, '', nextUrl);
          return clean;
        }
      }
    } catch (_) {}
    return '';
  }

  function getShareableLink() {
    const ep = getEndpoint();
    if (!ep) return '';
    const base = window.location.origin + window.location.pathname;
    return `${base}?cloud=${encodeURIComponent(ep)}`;
  }

  async function postAction(action, payload, overrideEndpoint) {
    const endpoint = overrideEndpoint ? normalizeUrl(overrideEndpoint) : getEndpoint();
    if (!endpoint) throw new Error('尚未設定 Google 試算表雲端同步網址。');

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 18000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        mode: 'cors',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, ...(payload || {}) }),
        signal: ctrl.signal
      });
      if (!res.ok) throw new Error(`雲端伺服器回應錯誤（HTTP ${res.status}）`);
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch (_) {
        throw new Error('雲端回傳格式非 JSON，請確認 Apps Script 部署權限已設為「誰可以存取：所有人」。');
      }
      return json;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('雲端連線逾時，已暫存於本機。');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function ping(testUrl) {
    setStatus('syncing', '正在測試雲端連線...');
    try {
      const res = await postAction('ping', {}, testUrl);
      if (!res || !res.ok) {
        setStatus('error', res?.error || '雲端連線失敗');
        return { ok: false, error: res?.error || '雲端連線失敗' };
      }
      setStatus('synced', `已連線：${res.spreadsheetName || 'Google 試算表'}`);
      return res;
    } catch (err) {
      setStatus('error', err.message || '無法連線至 Google 試算表');
      return { ok: false, error: err.message || '無法連線至 Google 試算表' };
    }
  }

  function applyPublicConfig(pub) {
    if (!pub || !window.WorkshopStore) return;
    const s = window.WorkshopStore.loadTeacherSettings();
    let changed = false;
    if (Array.isArray(pub.classes) && pub.classes.length) {
      s.classes = pub.classes.slice();
      changed = true;
    }
    if (pub.enabledTemplates) { s.enabledTemplates = { ...s.enabledTemplates, ...pub.enabledTemplates }; changed = true; }
    if (typeof pub.allowAdvancedOptions === 'boolean') { s.allowAdvancedOptions = pub.allowAdvancedOptions; changed = true; }
    if (typeof pub.allowCustomRules === 'boolean') { s.allowCustomRules = pub.allowCustomRules; changed = true; }
    if (pub.deadline) { s.deadline = pub.deadline; changed = true; }
    if (pub.studentTargetBudget) { s.studentTargetBudget = Number(pub.studentTargetBudget); changed = true; }
    if (pub.classSize) { s.classSize = Number(pub.classSize); changed = true; }
    if (pub.unitPrices) { s.unitPrices = { ...s.unitPrices, ...pub.unitPrices }; changed = true; }
    if (pub.printSpecs) { s.printSpecs = { ...s.printSpecs, ...pub.printSpecs }; changed = true; }
    if (changed) window.WorkshopStore.saveTeacherSettings(s);
  }

  async function bootstrapPublic() {
    if (!isConfigured()) return { ok: false, skipped: true };
    setStatus('syncing', '正在同步最新班別與課程設定...');
    try {
      const res = await postAction('getPublicBootstrap', {});
      if (res && res.ok) {
        if (!res.isEmptyCloud && res.publicConfig) {
          applyPublicConfig(res.publicConfig);
        }
        setStatus('synced', '雲端已連線');
        return res;
      }
      setStatus('error', res?.error || '同步失敗');
      return res || { ok: false };
    } catch (err) {
      setStatus('offline', '離線模式（暫用本機快取）');
      return { ok: false, offline: true, error: err.message };
    }
  }

  async function lookupStudent(className, code) {
    if (!isConfigured()) {
      const local = window.WorkshopStore.findStudentByCode(code, className);
      return { ok: true, found: Boolean(local), match: local, source: 'local' };
    }
    try {
      const res = await postAction('lookupStudent', { className, code });
      if (res && res.ok) return { ...res, source: 'cloud' };
    } catch (_) {
      // Fallback to local cache when offline
    }
    const local = window.WorkshopStore.findStudentByCode(code, className);
    return { ok: true, found: Boolean(local), match: local, source: 'local_fallback' };
  }

  function mergeCloudProjectsIntoLocal(cloudProjects, scopeFn) {
    const Store = window.WorkshopStore;
    const localAll = Store.loadAllProjects();
    const byId = new Map();
    localAll.forEach(p => byId.set(p.id, p));

    const newerLocalToPush = [];
    const seenCloudIds = new Set();

    (cloudProjects || []).forEach(cp => {
      if (!cp || !cp.id || cp.isDemo) return;
      seenCloudIds.add(cp.id);
      const lp = byId.get(cp.id);
      if (!lp || cp.team || lp.team) {
        if (lp && !lp.team && cp.team && loadPendingIds().includes(lp.id)) {
          remember(lp, lp);
          savePendingIds(loadPendingIds().filter(id => id !== lp.id));
        }
        byId.set(cp.id, cp);
      } else {
        const ct = Date.parse(cp.updatedAt || '') || 0;
        const lt = Date.parse(lp.updatedAt || '') || 0;
        if (ct >= lt) {
          byId.set(cp.id, cp);
        } else {
          newerLocalToPush.push(lp);
        }
      }
    });

    // Also keep local non-demo projects not yet uploaded to cloud
    localAll.forEach(lp => {
      if (!lp.isDemo && !lp.team && scopeFn(lp) && !seenCloudIds.has(lp.id)) {
        newerLocalToPush.push(lp);
      }
    });

    Store.saveAllProjects(Array.from(byId.values()));
    return newerLocalToPush;
  }

  async function studentLogin(className, code, pin) {
    if (!isConfigured()) {
      const sess = window.WorkshopStore.loginStudent(code, pin, className);
      if (!sess) return { ok: false, error: '班別、代號或登入密碼不正確，請確認後再試一次！' };
      setAuthSecret({ role: 'student', className: sess.className, code: sess.studentCode, pin });
      return { ok: true, session: sess, source: 'local' };
    }
    setStatus('syncing', '正在驗證學生帳號並載入雲端作品...');
    try {
      const res = await postAction('studentLogin', { className, code, pin });
      if (!res || !res.ok) {
        setStatus('synced', '雲端已連線');
        return { ok: false, error: res?.error || '班別、代號或登入密碼不正確！' };
      }
      if (res.publicConfig) applyPublicConfig(res.publicConfig);
      const sess = res.session;
      sess.teamIds = (res.projects || []).filter(p => p.team).map(p => p.id);
      window.WorkshopStore.setSession(sess);
      setAuthSecret({ role: 'student', className: sess.className, code: sess.studentCode, pin });

      const toPush = mergeCloudProjectsIntoLocal(res.projects || [], p =>
        p.className === sess.className && String(p.studentCode || '').toUpperCase() === String(sess.studentCode || '').toUpperCase()
      );
      for (const lp of toPush) {
        queueAndSaveProject(sess, lp);
      }
      setStatus('synced', '已同步個人雲端作品');
      return { ok: true, session: sess, source: 'cloud' };
    } catch (err) {
      // Offline fallback to cached local roster if available
      const localSess = window.WorkshopStore.loginStudent(code, pin, className);
      if (localSess) {
        setAuthSecret({ role: 'student', className: localSess.className, code: localSess.studentCode, pin });
        setStatus('offline', '離線登入（使用本機資料）');
        return { ok: true, session: localSess, source: 'offline_fallback' };
      }
      setStatus('offline', '無法連線至雲端');
      return { ok: false, error: '目前無法連線至學校雲端資料庫，請檢查網路連線後再試一次。（' + (err.message || '') + '）' };
    }
  }

  async function teacherLoadAll(teacherPin, opts) {
    const pin = teacherPin || (getAuthSecret()?.role === 'teacher' ? getAuthSecret().teacherPin : '');
    if (!isConfigured()) {
      return { ok: false, skipped: true };
    }
    setStatus('syncing', '正在從 Google 試算表載入全班資料...');
    try {
      const res = await postAction('teacherLoadAll', { teacherPin: pin });
      if (!res || !res.ok) {
        setStatus('error', res?.error || '教師驗證失敗');
        return { ok: false, error: res?.error || '教師切換碼不正確！' };
      }
      const Store = window.WorkshopStore;
      teamEndpoint = res.collaborationEnabled ? getEndpoint() : '';
      if (res.isEmptyCloud) {
        // Brand-new Google Sheet! Automatically upload teacher's existing local classes/roster so nothing is lost!
        const localSettings = Store.loadTeacherSettings();
        localSettings.teacherPin = localSettings.teacherPin || pin || 'admin';
        const pushRes = await postAction('teacherSaveSettings', { teacherPin: pin || 'admin', settings: localSettings });
        if (pushRes && pushRes.ok) {
          setStatus('synced', `已將本機 ${localSettings.classes.length} 個班別／${localSettings.roster.length} 位名單初始化上傳至雲端`);
          return { ok: true, initializedCloud: true };
        }
      } else {
        if (res.settings) {
          const merged = Store.loadTeacherSettings();
          const next = {
            ...merged,
            ...res.settings,
            cloudSyncEndpoint: getEndpoint(),
            unitPrices: { ...merged.unitPrices, ...(res.settings.unitPrices || {}) },
            printSpecs: { ...merged.printSpecs, ...(res.settings.printSpecs || {}) }
          };
          Store.saveTeacherSettings(next);
        }
        mergeCloudProjectsIntoLocal(res.projects || [], () => true);
        setStatus('synced', `已載入全班 ${(res.projects || []).length} 件雲端作品`);
      }
      if (!opts?.keepSecret) setAuthSecret({ role: 'teacher', teacherPin: pin });
      return { ok: true, res };
    } catch (err) {
      setStatus('offline', '雲端連線失敗（目前顯示本機快取）');
      return { ok: false, offline: true, error: err.message };
    }
  }

  async function teacherLogin(pin) {
    if (!isConfigured()) {
      const sess = window.WorkshopStore.loginTeacher(pin);
      if (!sess) return { ok: false, error: '教師切換碼不正確！' };
      setAuthSecret({ role: 'teacher', teacherPin: pin });
      return { ok: true, session: sess, source: 'local' };
    }
    const loadRes = await teacherLoadAll(pin);
    if (loadRes.ok) {
      const sess = { role: 'teacher', className: '教師', studentCode: 'TEACHER', displayName: '課程指導教師', loginAt: window.WorkshopStore.nowIso() };
      window.WorkshopStore.setSession(sess);
      setAuthSecret({ role: 'teacher', teacherPin: pin });
      return { ok: true, session: sess, initializedCloud: loadRes.initializedCloud, source: 'cloud' };
    }
    if (loadRes.offline) {
      const localSess = window.WorkshopStore.loginTeacher(pin);
      if (localSess) {
        setAuthSecret({ role: 'teacher', teacherPin: pin });
        return { ok: true, session: localSess, source: 'offline_fallback' };
      }
    }
    return { ok: false, error: loadRes.error || '教師切換碼不正確！' };
  }

  async function teacherSaveSettings(settings, prevPin) {
    if (!isConfigured()) return { ok: true, skipped: true };
    const auth = getAuthSecret();
    const authPin = prevPin || (auth && auth.role === 'teacher' ? auth.teacherPin : '') || settings.teacherPin || 'admin';
    setStatus('syncing', '正在同步班別、名單與設定至雲端...');
    try {
      const res = await postAction('teacherSaveSettings', { teacherPin: authPin, settings });
      if (res && res.ok) {
        if (settings.teacherPin) setAuthSecret({ role: 'teacher', teacherPin: settings.teacherPin });
        setStatus('synced', `已同步 ${res.classesCount} 班／${res.rosterCount} 位學生至雲端`);
        return res;
      }
      setStatus('error', res?.error || '雲端儲存失敗');
      return res || { ok: false };
    } catch (err) {
      setStatus('offline', '本機已儲存，雲端同步暫時失敗');
      return { ok: false, offline: true, error: err.message };
    }
  }

  async function teacherSaveProject(project) {
    if (!isConfigured() || !project || project.isDemo) return { ok: true, skipped: true };
    const auth = getAuthSecret();
    const pin = (auth && auth.role === 'teacher' ? auth.teacherPin : '') || window.WorkshopStore.loadTeacherSettings().teacherPin || 'admin';
    setStatus('syncing', '正在同步審核結果至雲端...');
    try {
      const res = await postAction('teacherSaveProject', { teacherPin: pin, project });
      if (res && res.ok) {
        window.WorkshopStore.advanceRevision(project, res);
        setStatus('synced', '已同步審核結果至雲端');
        return res;
      }
      setStatus('error', res?.error || '同步失敗');
      return res || { ok: false };
    } catch (err) {
      setStatus('offline', '已存本機（雲端暫無法連線）');
      return { ok: false, offline: true, error: err.message };
    }
  }

  // Offline queue for student project saves
  function loadPendingIds() {
    try { return JSON.parse(localStorage.getItem(LS_PENDING) || '[]'); } catch (_) { return []; }
  }
  function savePendingIds(arr) {
    try { localStorage.setItem(LS_PENDING, JSON.stringify(Array.from(new Set(arr)))); } catch (_) {}
  }

  function pushProjectNow(session, project) {
    if (!project) return Promise.resolve({ ok: true, skipped: true });
    return serialize(project.id, () => {
      const latest = window.WorkshopStore.getProjectById(project.id);
      if (!latest || !window.WorkshopStore.canEdit(latest, session)) return { ok: false };
      return sendProject(session, latest);
    });
  }

  async function sendProject(session, project) {
    if (!isConfigured() || !project || project.isDemo) return { ok: true, skipped: true };
    const auth = getAuthSecret();
    setStatus('syncing', '正在同步作品至雲端...');
    try {
      let res;
      if (session && session.role === 'teacher') {
        const pin = (auth && auth.role === 'teacher' ? auth.teacherPin : '') || window.WorkshopStore.loadTeacherSettings().teacherPin || 'admin';
        res = await postAction('teacherSaveProject', { teacherPin: pin, project });
      } else {
        if (!auth || auth.role !== 'student' || auth.code !== session.studentCode || auth.className !== session.className || !auth.pin) {
          setStatus('offline', '已存本機（重新登入即可恢復雲端同步）');
          return { ok: false, needsRelogin: true };
        }
        res = await postAction('saveStudentProject', {
          className: auth.className,
          code: auth.code,
          pin: auth.pin,
          project
        });
      }
      if (res && res.ok) {
        window.WorkshopStore.advanceRevision(project, res);
        if (project.team) remember(session, project, true);
        const rest = loadPendingIds().filter(id => id !== project.id);
        savePendingIds(rest);
        setStatus('synced', `已同步雲端 ${new Date().toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' })}`);
        return res;
      }
      if (res?.conflict) {
        remember(session, project);
        alert(res.error + ' 這次修改已留在「我的作品」的備份區。');
      }
      setStatus('error', res?.error || '雲端同步失敗');
      return res || { ok: false };
    } catch (err) {
      if (project.team) {
        setStatus('offline', '共作未同步，請到「我的作品」下載備份。');
        return { ok: false, offline: true, error: err.message };
      }
      const q = loadPendingIds();
      q.push(project.id);
      savePendingIds(q);
      setStatus('offline', '已存本機（離線暫存，連網自動補傳）');
      return { ok: false, offline: true, error: err.message };
    }
  }

  function queueAndSaveProject(session, project) {
    if (!isConfigured() || !project || project.isDemo) return;
    if (project.team) {
      try { remember(session, project); }
      catch (_) { setStatus('error', '本機空間不足，請下載備份。'); }
    }
    if (projectPushTimers.has(project.id)) clearTimeout(projectPushTimers.get(project.id));
    setStatus('syncing', '準備同步至雲端...');
    const t = setTimeout(() => {
      projectPushTimers.delete(project.id);
      const latest = window.WorkshopStore.getProjectById(project.id) || project;
      pushProjectNow(session, latest);
    }, 1200);
    projectPushTimers.set(project.id, t);
  }

  async function deleteProject(session, projectId) {
    if (!isConfigured()) return { ok: true, skipped: true };
    const auth = getAuthSecret();
    try {
      if (session && session.role === 'teacher') {
        const pin = (auth && auth.role === 'teacher' ? auth.teacherPin : '') || window.WorkshopStore.loadTeacherSettings().teacherPin || 'admin';
        return await postAction('teacherDeleteProject', { teacherPin: pin, projectId });
      }
      if (auth && auth.role === 'student' && auth.pin) {
        return await postAction('deleteStudentProject', {
          className: auth.className,
          code: auth.code,
          pin: auth.pin,
          projectId
        });
      }
    } catch (_) {}
    return { ok: false };
  }

  function buildAuthForArt(session) {
    const auth = getAuthSecret();
    if (session && session.role === 'teacher') {
      const pin = (auth && auth.role === 'teacher' ? auth.teacherPin : '') || window.WorkshopStore.loadTeacherSettings().teacherPin || 'admin';
      return { role: 'teacher', teacherPin: pin };
    }
    if (auth && auth.role === 'student' && auth.pin) {
      return { role: 'student', className: auth.className, code: auth.code, pin: auth.pin };
    }
    return null;
  }

  // Downscale huge camera photo only if > 2400px (still >300 DPI for 63x88mm card & A4 board) for smooth iPad Wi-Fi upload
  async function prepareUploadDataUrl(originalDataUrl) {
    if (!originalDataUrl || originalDataUrl.length < 1800000) return originalDataUrl;
    if (!window.ArtManager || !window.ArtManager.loadImage) return originalDataUrl;
    try {
      const img = await window.ArtManager.loadImage(originalDataUrl);
      const maxDim = 2400;
      const ratio = Math.min(1, maxDim / Math.max(img.width, img.height));
      if (ratio >= 1) return originalDataUrl;
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * ratio);
      c.height = Math.round(img.height * ratio);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.92);
    } catch (_) {
      return originalDataUrl;
    }
  }

  function uploadArt(session, projectId, assetId, rec) {
    return serialize(projectId, async () => {
      const p = window.WorkshopStore.getProjectById(projectId);
      if (!window.WorkshopStore.canEdit(p, session)) return { ok: false };
      if (!p.team && projectPushTimers.has(projectId)) {
        const saved = await sendProject(session, p);
        if (!saved.ok) return saved;
      }
      const result = await sendArt(session, projectId, assetId, rec, p.team?.rev || '', p.team ? p.artAssets?.[assetId] : undefined);
      if (result.ok) window.WorkshopStore.advanceRevision(p, result);
      return result;
    });
  }

  async function sendArt(session, projectId, assetId, rec, rev, assetMeta) {
    if (!isConfigured()) return { ok: true, skipped: true };
    const auth = buildAuthForArt(session);
    if (!auth) return { ok: false, needsRelogin: true };
    setStatus('syncing', `正在上傳手繪素材 ${assetId} 至雲端硬碟...`);
    try {
      const uploadOrig = rec.originalDataUrl ? await prepareUploadDataUrl(rec.originalDataUrl) : '';
      const res = await postAction('uploadArt', {
        auth, rev, assetMeta,
        projectId,
        assetId,
        fileName: rec.fileName || `${assetId}.jpg`,
        originalDataUrl: uploadOrig,
        editedDataUrl: rec.editedDataUrl || '',
        editParams: rec.editParams || {},
        naturalWidth: rec.naturalWidth || 0,
        naturalHeight: rec.naturalHeight || 0
      });
      if (res && res.ok) {
        setStatus('synced', `已上傳手繪原稿 ${assetId} 至雲端硬碟`);
        return res;
      }
      setStatus('error', res?.error || '圖片上傳失敗');
      return res || { ok: false };
    } catch (err) {
      setStatus('offline', '手繪圖已存本機（雲端上傳暫時失敗）');
      return { ok: false, offline: true, error: err.message };
    }
  }

  async function fetchArt(session, projectId, assetId) {
    if (!isConfigured()) return null;
    const auth = buildAuthForArt(session);
    if (!auth) return null;
    try {
      const res = await postAction('getArt', { auth, projectId, assetId });
      if (res && res.ok && (res.originalDataUrl || res.editedDataUrl)) {
        const rec = {
          assetStamp: window.WorkshopStore.getProjectById(projectId)?.artAssets?.[assetId]?.updatedAt,
          originalDataUrl: res.originalDataUrl || res.editedDataUrl,
          editedDataUrl: res.editedDataUrl || res.originalDataUrl,
          editParams: res.editParams || {},
          fileName: res.fileName || `${assetId}.jpg`,
          naturalWidth: res.naturalWidth || 0,
          naturalHeight: res.naturalHeight || 0
        };
        if (window.WorkshopStore) {
          await window.WorkshopStore.saveArtBlob(projectId, assetId, rec);
        }
        return rec;
      }
    } catch (_) {}
    return null;
  }

  async function flushPendingQueue() {
    if (!isConfigured() || navigator.onLine === false) return;
    const ids = loadPendingIds();
    if (!ids.length || !window.WorkshopStore) return;
    const sess = window.WorkshopStore.getSession();
    if (!sess) return;
    for (const id of ids) {
      const proj = window.WorkshopStore.getProjectById(id);
      if (proj && !proj.team && sess.role === 'student' && window.WorkshopStore.canEdit(proj, sess)) await pushProjectNow(sess, proj);
    }
  }

  window.addEventListener('online', () => {
    flushPendingQueue();
  });

  window.CloudSync = {
    supportsTeams, setCollaborators, recoveries, remember, finishSaves,
    DEFAULT_CLOUD_URL,
    absorbUrlParam,
    getEndpoint,
    setEndpoint,
    isConfigured,
    getStatus,
    onStatusChange,
    getShareableLink,
    setAuthSecret,
    getAuthSecret,
    ping,
    bootstrapPublic,
    lookupStudent,
    studentLogin,
    teacherLogin,
    teacherLoadAll,
    teacherSaveSettings,
    teacherSaveProject,
    queueAndSaveProject,
    pushProjectNow,
    deleteProject,
    uploadArt,
    fetchArt,
    flushPendingQueue
  };
})();
