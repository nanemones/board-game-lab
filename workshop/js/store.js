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

  // IndexedDB for full-resolution original artwork + cropped display versions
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
    const db = await openArtDb();
    if (!db) return;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({ key, projectId, assetId, ...record, updatedAt: nowIso() });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  }

  async function getArtBlob(projectId, assetId) {
    const key = `${projectId}::${assetId}`;
    const db = await openArtDb();
    if (!db) return null;
    return new Promise(resolve => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  }

  async function deleteArtBlob(projectId, assetId) {
    const key = `${projectId}::${assetId}`;
    const db = await openArtDb();
    if (!db) return;
    return new Promise(resolve => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  }

  async function getAllArtForProject(projectId) {
    const db = await openArtDb();
    if (!db) return {};
    return new Promise(resolve => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => {
        const map = {};
        (req.result || []).forEach(item => {
          if (item.projectId === projectId) map[item.assetId] = item;
        });
        resolve(map);
      };
      req.onerror = () => resolve({});
    });
  }

  function getDefaultTeacherSettings() {
    return {
      teacherPin: '2026', // 僅供本機離線教學模式切換後台，正式上線應串接 Firebase/Supabase/GAS 登入
      enabledTemplates: { A: true, B: true, C: true, D: true, E: true },
      allowAdvancedOptions: true,
      allowCustomRules: true,
      studentTargetBudget: DATA.pricing.studentTargetBudget,
      classSize: DATA.pricing.defaultClassSize,
      deadline: '2027-01-15',
      unitPrices: deepClone(DATA.pricing.unitPrices),
      printSpecs: deepClone(DATA.pricing.printSpecs),
      roster: deepClone(DATA.common.studentRoster),
      cloudSyncEndpoint: ''
    };
  }

  function loadTeacherSettings() {
    try {
      const raw = localStorage.getItem(LS_SETTINGS);
      if (!raw) return getDefaultTeacherSettings();
      const parsed = JSON.parse(raw);
      return {
        ...getDefaultTeacherSettings(),
        ...parsed,
        enabledTemplates: { ...getDefaultTeacherSettings().enabledTemplates, ...(parsed.enabledTemplates || {}) },
        unitPrices: { ...DATA.pricing.unitPrices, ...(parsed.unitPrices || {}) },
        printSpecs: { ...DATA.pricing.printSpecs, ...(parsed.printSpecs || {}) }
      };
    } catch (_) {
      return getDefaultTeacherSettings();
    }
  }

  function saveTeacherSettings(settings) {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
  }

  function buildBlankProject(studentCode, designerName, templateId) {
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

  function getProjectById(id) {
    return loadAllProjects().find(p => p.id === id) || null;
  }

  function upsertProject(project, actorSession) {
    const list = loadAllProjects();
    // Enforce access isolation: student cannot overwrite another student's project or demo
    if (actorSession && actorSession.role === 'student') {
      if (project.isDemo || project.studentCode !== actorSession.studentCode) {
        throw new Error('權限不足：學生不能修改其他同學或系統示範的作品。');
      }
    }
    project.updatedAt = nowIso();
    const idx = list.findIndex(p => p.id === project.id);
    if (idx >= 0) list[idx] = project;
    else list.push(project);
    saveAllProjects(list);
    return project;
  }

  function deleteProject(projectId, actorSession) {
    const list = loadAllProjects();
    const target = list.find(p => p.id === projectId);
    if (!target) return false;
    if (target.isDemo) throw new Error('系統示範作品不可刪除。');
    if (actorSession && actorSession.role === 'student' && target.studentCode !== actorSession.studentCode) {
      throw new Error('權限不足：只能刪除自己的草稿作品。');
    }
    saveAllProjects(list.filter(p => p.id !== projectId));
    return true;
  }

  function listProjectsForSession(session) {
    const all = loadAllProjects();
    if (!session) return [];
    if (session.role === 'teacher') return all;
    // Students only see their own projects (NOT other students' private works!)
    return all.filter(p => !p.isDemo && p.studentCode === session.studentCode);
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
    if (!session) {
      sessionStorage.removeItem(LS_SESSION);
      localStorage.removeItem(LS_SESSION);
    } else {
      localStorage.setItem(LS_SESSION, JSON.stringify(session));
    }
  }

  function loginStudent(studentCode, pin) {
    const settings = loadTeacherSettings();
    const code = String(studentCode || '').trim().toUpperCase();
    const found = settings.roster.find(r => r.code.toUpperCase() === code && String(r.pin) === String(pin || '').trim());
    if (!found) return null;
    const sess = { role: 'student', studentCode: found.code, displayName: found.displayName, loginAt: nowIso() };
    setSession(sess);
    return sess;
  }

  function loginTeacher(pin) {
    const settings = loadTeacherSettings();
    if (String(pin || '').trim() !== String(settings.teacherPin)) return null;
    const sess = { role: 'teacher', studentCode: 'TEACHER', displayName: '課程指導教師', loginAt: nowIso() };
    setSession(sess);
    return sess;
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
    upsertProject,
    deleteProject,
    listProjectsForSession,
    listDemoProjects,
    getSession,
    setSession,
    loginStudent,
    loginTeacher,
    recordVersionSnapshot,
    saveArtBlob,
    getArtBlob,
    deleteArtBlob,
    getAllArtForProject,
    exportProjectBundle,
    importProjectBundle
  };
})();
