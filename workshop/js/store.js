'use strict';
/**
 * store.js — 本機自動儲存、學生代號權限隔離、高解析原圖 IndexedDB 儲存、
 * V1/V2/V3 版本紀錄與快照比對、JSON 匯出入、教師設定與雲端同步預留介面。
 */
(function () {
  const LS_PROJECTS = 'eco_bgw_projects_v1';
  const LS_SETTINGS = 'eco_bgw_teacher_settings_v1';
  const LS_SESSION = 'eco_bgw_session_v1';
  const IDB_NAME = 'EcoBoardgameWorkshopArtDB';
  const IDB_STORE = 'artworks';

  const DATA = window.WORKSHOP_DATA;

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function formatTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // IndexedDB for full-resolution original artwork + in-memory fallback (for MDM / Private Browsing iPads)
  const memoryArtCache = new Map();
  let idbPromise = null;
  function openArtDb() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise(resolve => {
      if (!window.indexedDB) return resolve(null);
      let settled = false;
      const done = val => { if (!settled) { settled = true; resolve(val); } };
      const timer = setTimeout(() => done(null), 1000);
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: 'key' });
          }
        };
        req.onsuccess = () => { clearTimeout(timer); done(req.result); };
        req.onerror = () => { clearTimeout(timer); done(null); };
        req.onblocked = () => { clearTimeout(timer); done(null); };
      } catch (_) {
        clearTimeout(timer);
        done(null);
      }
    });
    return idbPromise;
  }

  async function saveArtBlob(projectId, assetId, record) {
    const key = `${projectId}::${assetId}`;
    const fullRec = { key, projectId, assetId, ...record, updatedAt: nowIso() };
    memoryArtCache.set(key, fullRec);
    const db = await openArtDb();
    if (!db) return true;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(fullRec);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function getArtBlob(projectId, assetId) {
    const key = `${projectId}::${assetId}`;
    const project = getProjectById(projectId);
    const actor = getSession();
    if (actor?.role === 'student' && project && !project.isDemo && !canEdit(project, actor)) return null;
    const stamp = project?.team && window.CloudSync?.isConfigured() && project.artAssets?.[assetId]?.updatedAt;
    const fresh = rec => !stamp || rec.assetStamp === stamp;
    if (memoryArtCache.has(key)) {
      const cached = memoryArtCache.get(key);
      if (cached && fresh(cached) && (cached.originalDataUrl || cached.editedDataUrl)) return cached;
    }
    const db = await openArtDb();
    let local = null;
    if (db) {
      local = await new Promise(resolve => {
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const req = tx.objectStore(IDB_STORE).get(key);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        } catch (_) {
          resolve(null);
        }
      });
    }
    if (local && fresh(local) && (local.originalDataUrl || local.editedDataUrl)) {
      memoryArtCache.set(key, local);
      return local;
    }
    // Cross-device cloud fallback: fetch full-res artwork from teacher's Google Drive when missing locally
    if (window.CloudSync && window.CloudSync.isConfigured()) {
      const proj = getProjectById(projectId);
      const meta = proj && proj.artAssets && proj.artAssets[assetId];
      if (meta && (meta.driveOriginalId || meta.driveEditedId || meta.status === 'uploaded' || meta.status === 'approved')) {
        const remote = await window.CloudSync.fetchArt(getSession(), projectId, assetId);
        if (remote) {
          memoryArtCache.set(key, remote);
          return remote;
        }
      }
    }
    return local && fresh(local) ? local : null;
  }

  async function deleteArtBlob(projectId, assetId) {
    const key = `${projectId}::${assetId}`;
    memoryArtCache.delete(key);
    const db = await openArtDb();
    if (!db) return;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function getAllArtForProject(projectId) {
    const map = {};
    memoryArtCache.forEach(item => {
      if (item.projectId === projectId) map[item.assetId] = item;
    });
    const db = await openArtDb();
    if (!db) return map;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).getAll();
        req.onsuccess = () => {
          (req.result || []).forEach(item => {
            if (item.projectId === projectId) map[item.assetId] = item;
          });
          resolve(map);
        };
        req.onerror = () => resolve(map);
      } catch (_) {
        resolve(map);
      }
    });
  }

  function getDefaultTeacherSettings() {
    const defaultClasses = deepClone(DATA.common.defaultClasses || ['生態選修A班']);
    const roster = deepClone(DATA.common.studentRoster).map(r => ({
      className: r.className || defaultClasses[0],
      code: r.code,
      pin: r.pin,
      displayName: r.displayName
    }));
    return {
      teacherPin: 'admin', // 僅供本機離線教學模式切換後台，正式上線應串接 Firebase/Supabase/GAS 登入
      enabledTemplates: { A: true, B: true, C: true, D: true, E: true },
      allowAdvancedOptions: true,
      allowCustomRules: true,
      studentTargetBudget: DATA.pricing.studentTargetBudget,
      classSize: DATA.pricing.defaultClassSize,
      deadline: '2027-01-15',
      unitPrices: deepClone(DATA.pricing.unitPrices),
      printSpecs: deepClone(DATA.pricing.printSpecs),
      classes: defaultClasses,
      roster,
      cloudSyncEndpoint: ''
    };
  }

  function loadTeacherSettings() {
    const def = getDefaultTeacherSettings();
    try {
      const raw = localStorage.getItem(LS_SETTINGS);
      if (!raw) return def;
      const parsed = JSON.parse(raw);
      const classes = Array.isArray(parsed.classes) && parsed.classes.length ? parsed.classes.slice() : def.classes.slice();
      const rawRoster = Array.isArray(parsed.roster) ? parsed.roster : def.roster;
      const roster = rawRoster.map(r => {
        const cls = (r.className || classes[0] || '生態選修A班').trim();
        if (cls && !classes.includes(cls)) classes.push(cls);
        return {
          className: cls,
          code: String(r.code || '').trim(),
          pin: String(r.pin || '').trim(),
          displayName: String(r.displayName || r.code || '').trim()
        };
      });
      return {
        ...def,
        ...parsed,
        teacherPin: (!parsed.teacherPin || parsed.teacherPin === '2026') ? 'admin' : parsed.teacherPin,
        classes,
        roster,
        enabledTemplates: { ...def.enabledTemplates, ...(parsed.enabledTemplates || {}) },
        unitPrices: { ...DATA.pricing.unitPrices, ...(parsed.unitPrices || {}) },
        printSpecs: { ...DATA.pricing.printSpecs, ...(parsed.printSpecs || {}) }
      };
    } catch (_) {
      return def;
    }
  }

  function saveTeacherSettings(settings) {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
  }

  function buildBlankProject(studentCode, designerName, templateId, className) {
    const tpl = DATA.templates.find(t => t.id === templateId) || DATA.templates[0];
    const answers = {};
    tpl.questions.forEach(q => {
      answers[q.id] = deepClone(q.defaultValue);
    });
    const components = deepClone(tpl.defaultComponents);
    const id = `proj-${studentCode}-${Date.now()}`;
    return {
      id,
      isDemo: false,
      className: className || '生態選修A班',
      studentCode,
      designerName: designerName || studentCode,
      templateId: tpl.id,
      version: 'V1',
      status: 'draft', // draft | submitted | revision | approved
      currentStep: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      world: {
        gameName: '',
        theme: '森林',
        themeCustom: '',
        ecoTopic: '動物保育',
        ecoTopicCustom: '',
        ecoConnection: '',
        story: { place: '', event: '', role: '', action: '' },
        playerGoal: '',
        tagline: '',
        features: {
          diffFromTemplate: '',
          rulesChanged: '',
          whyChanged: '',
          playerFeeling: '',
          ecoConcept: ''
        }
      },
      answers,
      customRuleNotes: '',
      components,
      componentBackups: {},
      printOptions: {
        boardSize: tpl.id === 'B' ? 'A3' : (tpl.id === 'A' || tpl.id === 'E' ? 'A4' : 'NONE'),
        cardDoubleSided: true,
        cornerRounding: tpl.id === 'C' || tpl.id === 'D',
        usePaperTokens: tpl.id === 'A'
      },
      playtests: [],
      versions: [
        { version: 'V1', date: nowIso().slice(0, 10), summary: '建立初版桌遊設計', snapshot: { answers: deepClone(answers) } }
      ],
      artAssets: {}, // metadata map { [assetId]: { status: 'uploaded'|'approved'|'needs_reupload', thumbDataUrl, fileName, width, height, crop } }
      teacherReview: {
        status: 'draft',
        feedback: '',
        customRuleApproved: false,
        history: []
      }
    };
  }

  function loadAllProjects() {
    let stored = [];
    try {
      const raw = localStorage.getItem(LS_PROJECTS);
      if (raw) stored = JSON.parse(raw);
    } catch (_) {
      stored = [];
    }
    // Seed 5 demo works once if not yet present
    const ids = new Set(stored.map(p => p.id));
    let changed = false;
    DATA.demos.forEach(demo => {
      if (!ids.has(demo.id)) {
        stored.push(deepClone(demo));
        changed = true;
      }
    });
    if (changed) saveAllProjects(stored);
    return stored;
  }

  function saveAllProjects(list) {
    localStorage.setItem(LS_PROJECTS, JSON.stringify(list));
  }

  // Other tabs may be editing the same work as different students. Keep
  // each open tab on its own revision until its authenticated sync completes.
  const working = new Map();
  function startDrafts(projects) {
    working.clear();
    accepted.clear();
    for (const p of projects) if (p.team) working.set(p.id,deepClone(p));
  }
  function installDraft(p) {
    const list=loadAllProjects();
    const index=list.findIndex(x=>x.id===p.id);
    if (index<0) list.push(p);
    else list[index]=p;
    saveAllProjects(list);
    working.set(p.id,deepClone(p));
  }
  function getProjectById(id) {
    if (working.has(id)) return deepClone(working.get(id));
    return loadAllProjects().find(p => p.id === id) || null;
  }

  const norm = value => String(value || '').trim().toUpperCase();
  const shared = p => !!p?.team?.members?.length;
  // Review data is owned by the teacher. Keep the full record for recovery.
  const isTrashed = p => !!p?.teacherReview?.trashedAt && !p.isDemo;
  function designers(p) {
    return [p.designerName || p.studentCode, ...(p.team?.members || []).map(m => m.displayName || m.code)].join('、');
  }
  function canEdit(p, session) {
    if (!session || !p || p.isDemo || isTrashed(p)) return false;
    if (session.role === 'teacher') return true;
    if (session.role !== 'student' || !session.studentCode || p.className !== session.className) return false;
    if (p.team && window.CloudSync?.isConfigured() && !session.teamIds?.includes(p.id)) return false;
    const code = norm(session.studentCode);
    return norm(p.studentCode) === code || !!p.team?.members?.some(m => norm(m.code) === code);
  }

  // Only advance an open form through acknowledgements received in this tab.
  const accepted = new Map();
  function advanceRevision(p, result) {
    if (!result.rev || (!p.team && !result.team)) return;
    const list = loadAllProjects();
    const local = getProjectById(p.id);
    if (!local || local.team?.rev !== p.team?.rev) return;
    const prior = p.team?.rev || 'private:' + p.id;
    accepted.set(prior, result.rev);
    local.team = result.team || { ...local.team, rev: result.rev };
    if (result.updatedAt && local.updatedAt === p.updatedAt) local.updatedAt = result.updatedAt;
    if (working.has(p.id) || getSession()?.role==='student') installDraft(local);
    else saveAllProjects(list.map(x=>x.id===local.id ? local : x));
    p.team = local.team;
  }
  function upsertProject(project, actorSession) {
    const list = loadAllProjects();
    const idx = list.findIndex(p => p.id === project.id);
    const prev = working.get(project.id) || list[idx];
    if (isTrashed(list[idx]) || isTrashed(project)) throw new Error('作品已在回收桶，請找老師還原。');
    if (actorSession?.role === 'student') {
      if (!canEdit(prev || project, actorSession) || (!prev && project.team)) {
        throw new Error('你沒有這份作品的編輯權限，請重新登入。');
      }
      if (prev) {
        project.studentCode = prev.studentCode;
        project.className = prev.className;
        project.designerName = prev.designerName;
      }
    }
    if (prev?.team || project.team) {
      let rev = project.team?.rev || 'private:' + project.id;
      while (accepted.has(rev) && accepted.get(rev) !== rev) rev = accepted.get(rev);
      if (!prev?.team || rev !== prev.team.rev) throw new Error('另一個分頁已更新，請先載入最新版。');
      project.team = prev.team;
    }
    project.updatedAt = nowIso();
    if (idx >= 0) list[idx] = project;
    else list.push(project);
    saveAllProjects(list);
    if (working.has(project.id)) working.set(project.id,deepClone(project));
    return project;
  }

  function deleteProject(projectId, actorSession) {
    const list = loadAllProjects();
    const target = list.find(p => p.id === projectId);
    if (!target) return false;
    if (target.isDemo) throw new Error('系統示範作品不可刪除。');
    if (isTrashed(target)) throw new Error('這份作品已在教師回收桶。');
    if (actorSession && actorSession.role === 'student' && (!canEdit(target, actorSession) || shared(target))) {
      throw new Error('只能刪除自己的個人草稿，共同作品請先找老師。');
    }
    saveAllProjects(list.filter(p => p.id !== projectId));
    return true;
  }

  function listProjectsForSession(session) {
    const all = loadAllProjects().filter(p=>!isTrashed(p));
    if (!session) return [];
    if (session.role === 'teacher') return all;
    return all.map(p=>working.has(p.id) ? deepClone(working.get(p.id)) : p).filter(p => canEdit(p, session));
  }

  function listDemoProjects() {
    return loadAllProjects().filter(p => p.isDemo);
  }

  function getSession() {
    try {
      const raw = sessionStorage.getItem(LS_SESSION) || localStorage.getItem(LS_SESSION);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function setSession(session) {
    if (session?.role !== 'student') startDrafts([]);
    if (!session) {
      sessionStorage.removeItem(LS_SESSION);
      localStorage.removeItem(LS_SESSION);
    } else {
      sessionStorage.setItem(LS_SESSION, JSON.stringify(session));
      localStorage.setItem(LS_SESSION, JSON.stringify(session));
    }
  }

  function findStudentByCode(studentCode, className) {
    const settings = loadTeacherSettings();
    const code = String(studentCode || '').trim().toUpperCase();
    if (!code) return null;
    const cls = String(className || '').trim();
    const matches = settings.roster.filter(r => {
      const sameCode = String(r.code || '').trim().toUpperCase() === code;
      if (!sameCode) return false;
      if (cls && cls !== 'ALL') return (r.className || '') === cls;
      return true;
    });
    if (matches.length === 1) {
      return { className: matches[0].className, code: matches[0].code, displayName: matches[0].displayName };
    }
    if (matches.length > 1) {
      return { ambiguous: true, matches: matches.map(m => ({ className: m.className, code: m.code, displayName: m.displayName })) };
    }
    return null;
  }

  function loginStudent(studentCode, pin, className) {
    const settings = loadTeacherSettings();
    const code = String(studentCode || '').trim().toUpperCase();
    const pwd = String(pin || '').trim();
    const cls = String(className || '').trim();
    if (!code || !pwd) return null;
    const found = settings.roster.find(r => {
      const codeOk = String(r.code || '').trim().toUpperCase() === code;
      const pinOk = String(r.pin || '').trim() === pwd;
      const clsOk = (!cls || cls === 'ALL') ? true : (r.className || '') === cls;
      return codeOk && pinOk && clsOk;
    });
    if (!found) return null;
    const sess = {
      role: 'student',
      className: found.className || '生態選修A班',
      studentCode: found.code,
      displayName: found.displayName,
      loginAt: nowIso()
    };
    setSession(sess);
    return sess;
  }

  function loginTeacher(pin) {
    const settings = loadTeacherSettings();
    if (String(pin || '').trim().toLowerCase() !== String(settings.teacherPin || 'admin').trim().toLowerCase()) return null;
    const sess = { role: 'teacher', className: '教師', studentCode: 'TEACHER', displayName: '課程指導教師', loginAt: nowIso() };
    setSession(sess);
    return sess;
  }

  function syncProjectsWithRoster(oldRoster, newRoster) {
    const projects = loadAllProjects();
    let changed = false;
    const byOldKey = new Map();
    oldRoster.forEach((r, idx) => {
      const nxt = newRoster[idx];
      if (nxt && (r.code !== nxt.code || r.displayName !== nxt.displayName || r.className !== nxt.className)) {
        byOldKey.set(`${r.className || ''}::${String(r.code || '').toUpperCase()}`, nxt);
        byOldKey.set(`::${String(r.code || '').toUpperCase()}`, nxt);
      }
    });
    projects.forEach(p => {
      if (p.isDemo || p.team) return;
      const hit = byOldKey.get(`${p.className || ''}::${String(p.studentCode || '').toUpperCase()}`)
        || byOldKey.get(`::${String(p.studentCode || '').toUpperCase()}`);
      if (hit) {
        p.studentCode = hit.code;
        p.designerName = hit.displayName;
        p.className = hit.className;
        changed = true;
      }
    });
    if (changed) saveAllProjects(projects);
  }

  function parseRosterText(rawText, defaultClass) {
    const clean = String(rawText || '').replace(/^\uFEFF/, '').trim();
    if (!clean) return { rows: [], errors: ['匯入內容為空'] };
    const lines = clean.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const rows = [];
    const errors = [];
    lines.forEach((line, idx) => {
      // Support Tab (Excel/Google Sheets copy-paste) or CSV comma
      const sep = line.includes('\t') ? '\t' : ',';
      const cols = line.split(sep).map(c => c.trim().replace(/^"(.*)"$/, '$1').replace(/""/g, '"').trim());
      // Skip header line
      if (idx === 0 && (cols.some(c => /班別|班級|代號|姓名|密碼|class|code|name|pin/i.test(c)))) return;
      if (cols.length < 3) {
        errors.push(`第 ${idx + 1} 行欄位不足（至少需 3 欄：代號,姓名,密碼 或 4 欄：班別,代號,姓名,密碼）：${line}`);
        return;
      }
      let className, code, displayName, pin;
      if (cols.length >= 4) {
        [className, code, displayName, pin] = cols;
      } else {
        className = defaultClass || '生態選修A班';
        [code, displayName, pin] = cols;
      }
      className = (className || defaultClass || '生態選修A班').trim();
      code = (code || '').trim();
      displayName = (displayName || '').trim();
      pin = (pin || '').trim();
      if (!code || !displayName || !pin) {
        errors.push(`第 ${idx + 1} 行缺少代號、姓名或密碼：${line}`);
        return;
      }
      rows.push({ className, code, displayName, pin });
    });
    return { rows, errors };
  }

  function exportRosterCsv(roster) {
    const header = ['班別', '學生代號', '學生姓名', '登入密碼'];
    const lines = [header.join(',')];
    (roster || []).forEach(r => {
      lines.push([r.className || '', r.code || '', r.displayName || '', r.pin || '']
        .map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    });
    return '\uFEFF' + lines.join('\n');
  }

  function recordVersionSnapshot(project, nextVersion, summary) {
    project.version = nextVersion;
    project.versions = project.versions || [];
    project.versions.push({
      version: nextVersion,
      date: nowIso().slice(0, 10),
      summary: summary || `更新至 ${nextVersion}`,
      snapshot: {
        answers: deepClone(project.answers),
        gameName: project.world?.gameName || '',
        componentsSummary: summarizeComponents(project)
      }
    });
  }

  function summarizeComponents(project) {
    if (project.templateId === 'A') return `棋子 ${(project.components.pieces || []).length} 種、地形 ${(project.components.terrainCells || []).length} 格`;
    if (project.templateId === 'B') return `地圖 ${(project.components.mapTiles || []).length} 格、事件卡 ${(project.components.events || []).length} 張`;
    if (project.templateId === 'C') return `角色 ${(project.components.cards || []).length} 種`;
    if (project.templateId === 'D') return `生物 ${(project.components.cards || []).length} 種`;
    if (project.templateId === 'E') return `角色 ${(project.components.roles || []).length} 位、危機 ${(project.components.crises || []).length} 張`;
    return '';
  }

  async function exportProjectBundle(project) {
    const artRecords = await getAllArtForProject(project.id);
    return {
      exportedAt: nowIso(),
      format: 'eco-boardgame-workshop-bundle-v1',
      course: DATA.common.course.courseName,
      project,
      artworks: artRecords
    };
  }

  async function importProjectBundle(jsonObj, session) {
    const proj = jsonObj.project || jsonObj;
    if (!proj || !proj.templateId || !proj.world) {
      throw new Error('檔案格式不正確，請選擇由桌遊創作工坊匯出的 JSON 備份檔。');
    }
    const copy = deepClone(proj);
    copy.isDemo = false;
    if (session && session.role === 'student') {
      delete copy.team;
      copy.status = 'draft';
      copy.teacherReview = { status: 'draft', history: [] };
      copy.className = session.className;
      copy.studentCode = session.studentCode;
      copy.designerName = session.displayName;
      copy.id = `proj-${session.studentCode}-${Date.now()}`;
    } else if (!copy.id) {
      copy.id = `proj-import-${Date.now()}`;
    }
    upsertProject(copy, session);
    if (jsonObj.artworks && typeof jsonObj.artworks === 'object') {
      for (const [assetId, rec] of Object.entries(jsonObj.artworks)) {
        await saveArtBlob(copy.id, assetId, rec);
      }
    }
    return copy;
  }

  window.WorkshopStore = {
    deepClone,
    nowIso,
    formatTime,
    loadTeacherSettings,
    saveTeacherSettings,
    buildBlankProject,
    loadAllProjects,
    saveAllProjects,
    getProjectById,
    shared, designers, isTrashed, canEdit, advanceRevision, startDrafts, installDraft,
    upsertProject,
    deleteProject,
    listProjectsForSession,
    listDemoProjects,
    getSession,
    setSession,
    findStudentByCode,
    loginStudent,
    loginTeacher,
    syncProjectsWithRoster,
    parseRosterText,
    exportRosterCsv,
    recordVersionSnapshot,
    saveArtBlob,
    getArtBlob,
    deleteArtBlob,
    getAllArtForProject,
    exportProjectBundle,
    importProjectBundle
  };
})();
