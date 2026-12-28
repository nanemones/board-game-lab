'use strict';
/**
 * art-manager.js
 * - 個人化 A4 美術繪製學習單產生器（自動填入學生角色／事件名稱與數值，提供多種版型與定位標記）
 * - 個人化試玩原型列印產生器
 * - 學生手繪圖片上傳（單張／多張／拍照），保留高解析原檔於 IndexedDB
 * - 合法圖片處理（裁切、旋轉、縮放移位、亮度對比、可還原背景提亮），嚴禁 AI 生圖改繪
 */
(function () {
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function openPrintWindow(title, bodyHtml) {
    const win = window.open('', '_blank', 'width=960,height=780');
    if (!win) {
      alert('瀏覽器阻擋了列印視窗，請允許彈出視窗後再試一次！');
      return;
    }
    win.document.open();
    win.document.write(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(title)}</title>
      <style>
        @page { size: A4 portrait; margin: 10mm; }
        * { box-sizing: border-box; }
        body, button { font-family: "Iansui", serif; }
        body { color:#152a24; margin:0; font-size:10pt; line-height:1.45; }
        .no-print { background:#153e34; color:#fff; padding:10px 14px; display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; }
        .no-print button { background:#ffdf88; color:#153e34; border:none; border-radius:8px; padding:7px 14px; font-weight:800; cursor:pointer; }
        .hdr { border:2px solid #153e34; border-radius:8px; padding:7px 10px; margin-bottom:8px; background:#f4faf6; }
        .frame { border:2px solid #152a24; border-radius:8px; padding:7px; page-break-inside:avoid; background:#fff; }
        .safe { border:1.2px dashed #6b8a7e; border-radius:4px; display:flex; align-items:flex-end; justify-content:flex-end; padding:4px; color:#6b8a7e; font-size:8pt; }
        .grid-1 { display:grid; grid-template-columns:1fr; gap:8mm; }
        .grid-4 { display:grid; grid-template-columns:1fr 1fr; gap:7mm; }
        .grid-6 { display:grid; grid-template-columns:1fr 1fr; gap:5mm; }
        .grid-9 { display:grid; grid-template-columns:repeat(3,1fr); gap:4mm; }
        .page-break { page-break-before: always; }
        .proto-card { border:1.4px dashed #222; border-radius:6px; padding:6px; min-height:66mm; display:flex; flex-direction:column; justify-content:space-between; page-break-inside:avoid; }
        @media print { .no-print { display:none !important; } body { -webkit-print-color-adjust:exact; print-color-adjust:exact; } }
      </style></head><body>
      <div class="no-print">
        <span>🌿 ${esc(title)}（A4 列印版）</span>
        <button id="print-now" disabled>🖨️ 立即列印 / 存成 PDF</button>
      </div>
      ${bodyHtml}
      </body></html>`);
    win.document.close();
    // Share the loaded face with about:blank, including when the device is offline.
    if (document.fonts && win.document.fonts) {
      document.fonts.forEach(face => {
        if (face.family === 'Iansui') win.document.fonts.add(face);
      });
    }
    const button = win.document.getElementById('print-now');
    button.onclick = async () => {
      if (win.document.fonts) await win.document.fonts.ready;
      win.print();
    };
    button.disabled = false;
  }

  function printPersonalizedArtWorksheet(project, layoutMode) {
    const assets = window.RulesEngine.getRequiredArtAssets(project);
    const mode = layoutMode || 'grid-4';
    const perPage = mode === 'grid-1' ? 1 : (mode === 'grid-6' ? 6 : (mode === 'grid-9' ? 9 : 4));
    const boxHeightMm = mode === 'grid-1' ? 175 : (mode === 'grid-6' ? 56 : (mode === 'grid-9' ? 42 : 84));
    const gameName = project.world?.gameName || '未命名桌遊';

    let pagesHtml = '';
    for (let i = 0; i < assets.length; i += perPage) {
      if (i > 0) pagesHtml += '<div class="page-break"></div>';
      const slice = assets.slice(i, i + perPage);
      pagesHtml += `
        <div class="hdr">
          <div style="display:flex;justify-content:space-between;font-size:8.5pt;color:#1b6654;font-weight:700;">
            <span>115冬生態好好玩｜桌遊出版計劃・個人化專屬美術繪製學習單</span>
            <span>設計師：${esc(window.WorkshopStore.designers(project))}｜第 ${Math.floor(i / perPage) + 1} 頁</span>
          </div>
          <div style="font-size:13pt;font-weight:800;margin-top:2px;">🎨 《${esc(gameName)}》手繪插畫原稿單（請親手繪製，切勿使用網路或 AI 圖片）</div>
        </div>
        <div class="${mode}">
          ${slice.map(a => `
            <div class="frame">
              <div style="display:flex;justify-content:space-between;font-size:8.6pt;border-bottom:1px solid #c7dad0;padding-bottom:3px;margin-bottom:4px;">
                <span><strong>素材編號：${esc(a.id)}</strong>｜${esc(a.name)}</span>
                <span>${a.required ? '★必填' : '選配'}｜☐已著色 ☐完成</span>
              </div>
              <div style="font-size:8.2pt;color:#3d5a50;margin-bottom:4px;">繪畫任務：${esc(a.prompt)}（${esc(a.sizeHint)}）</div>
              <div class="safe" style="height:${boxHeightMm}mm;">虛線內為安全繪畫範圍（重要圖案請勿超出虛線）</div>
              <div style="display:flex;justify-content:space-between;margin-top:3px;font-size:7.6pt;color:#567;">
                <span>┼ 定位標記 [${esc(a.id)}]</span>
                <span>建議色彩：請使用飽和色彩</span>
                <span>定位標記 ┼</span>
              </div>
            </div>`).join('')}
        </div>`;
    }
    openPrintWindow(`${gameName}－個人化美術繪製單`, pagesHtml);
  }

  function printPersonalizedPrototype(project) {
    const rb = window.RulesEngine.generateRulebook(project);
    const gameName = project.world?.gameName || '我的生態桌遊';
    let protoBody = `
      <div class="hdr">
        <div style="font-size:9pt;color:#1b6654;font-weight:700;">115冬生態好好玩｜桌遊出版計劃・個人化簡易試玩原型（版本 ${esc(project.version || 'V1')}）</div>
        <div style="font-size:14pt;font-weight:800;">✂️ 《${esc(gameName)}》快速試玩原型包</div>
        <div style="font-size:9pt;">設計師：${esc(window.WorkshopStore.designers(project))}｜直接列印黑白剪裁，立刻和同學試玩！</div>
      </div>`;

    if (project.templateId === 'A') {
      const bc = window.RulesEngine.getBoardConfig(project);
      const cols = bc.cols, rows = bc.rows;
      const tMap = {};
      (project.components.terrainCells || []).forEach(tc => { tMap[`${tc.r},${tc.c}`] = tc.type; });
      const cellH = Math.max(14, Math.min(26, Math.floor(155 / rows)));
      let gridCells = '';
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const tt = tMap[`${r},${c}`] || '';
          gridCells += `<div style="border:1.5px solid #222;height:${cellH}mm;display:flex;align-items:center;justify-content:center;font-size:8pt;">${esc(window.RulesEngine.terrainName(tt))}</div>`;
        }
      }
      const dirSymsA = { NW: '↖', N: '↑', NE: '↗', W: '←', E: '→', SW: '↙', S: '↓', SE: '↘', N2: '↑↑', S2: '↓↓', W2: '←←', E2: '→→' };
      const rA = window.RulesEngine.getTemplateARosters(project);
      protoBody += `<h3>一、我的 ${bc.gridLabel} 棋盤（實體尺寸：${esc(bc.sizeLabel)}）</h3>
        <div style="display:grid;grid-template-columns:repeat(${cols},1fr);max-width:160mm;margin:auto;border:2px solid #111;padding:3px;gap:2px;">${gridCells}</div>
        <h3>二、剪裁雙陣營棋片（${esc(rA.campNames.blue)} ${rA.bluePieces.length} 枚 ＋ ${esc(rA.campNames.orange)} ${rA.orangePieces.length} 枚，標示移動方向）</h3>
        <div class="grid-9">
          ${[{ camp: rA.campNames.blue, list: rA.bluePieces }, { camp: rA.campNames.orange, list: rA.orangePieces }].map(({ camp, list }) => list.map(p => `<div style="border:1.4px dashed #222;padding:5px;text-align:center;border-radius:6px;">
            <div style="font-size:8pt;">${esc(camp)}・${esc(p.roleType)}</div>
            <div style="font-weight:800;font-size:10pt;">${p.isLeader ? '👑' : ''}${esc(p.name)}</div>
            <div style="font-size:9pt;font-weight:700;letter-spacing:1px;">${(p.dirs || []).map(d => dirSymsA[d] || d).join(' ')}</div>
          </div>`).join('')).join('')}
        </div>`;
    } else if (project.templateId === 'B') {
      const bc = window.RulesEngine.getBoardConfig(project);
      const tiles = (project.components.mapTiles || []).slice(0, bc.mapTilesCount);
      protoBody += `<h3>一、我的 ${tiles.length} 格冒險地圖（實體尺寸：${esc(bc.sizeLabel)}）</h3>
        <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:2px;border:2px solid #111;padding:3px;">
          ${tiles.map(t => `<div style="border:1px solid #444;min-height:20mm;padding:3px;font-size:8pt;"><strong>${t.index}. ${esc(t.label)}</strong><br>${esc(t.desc)}</div>`).join('')}
        </div>
        <div class="page-break"></div>
        <h3>二、剪裁事件卡（${(project.components.events || []).length} 張）</h3>
        <div class="grid-9">
          ${(project.components.events || []).map(ev => `<div class="proto-card">
            <div style="font-size:8pt;border-bottom:1px solid #888;">${esc(ev.id)}</div>
            <strong>${esc(ev.name)}</strong>
            <div style="font-size:8pt;">${esc(ev.story)}</div>
            <div style="font-weight:700;font-size:8.5pt;">效果：${esc(ev.effectText)}</div>
          </div>`).join('')}
        </div>`;
    } else if (project.templateId === 'C') {
      const tpl = window.RulesEngine.getTemplate('C');
      const opt = window.RulesEngine.getOption(tpl, 'C01', project.answers.C01 || '3') || { roles: 3, copiesPerPlayer: 3 };
      const roles = (project.components.cards || []).slice(0, opt.roles);
      const cards = [];
      ['玩家A', '玩家B'].forEach(own => roles.forEach(c => {
        for (let k = 0; k < opt.copiesPerPlayer; k++) cards.push({ ...c, own });
      }));
      protoBody += `<h3>一、剪裁對戰卡（共 ${cards.length} 張）</h3><div class="grid-9">
        ${cards.map(c => `<div class="proto-card">
          <div style="font-size:7.8pt;border-bottom:1px solid #888;">${esc(c.own)}・${esc(c.attr || '無屬性')}</div>
          <strong>${esc(c.name)}</strong>
          <div style="font-weight:800;font-size:9pt;">攻 ${c.atk} / 防 ${c.def} / 速 ${c.spd}</div>
          <div style="font-size:7.5pt;">${esc(c.skillName || '')} ${esc(c.skillEffect || '')}</div>
        </div>`).join('')}
      </div>`;
    } else if (project.templateId === 'D') {
      const speciesN = Number(project.answers.D03 || 6);
      const copies = speciesN === 9 ? 3 : 4;
      const cards = [];
      (project.components.cards || []).slice(0, speciesN).forEach(c => {
        for (let k = 0; k < copies; k++) cards.push(c);
      });
      protoBody += `<h3>一、剪裁生態收藏卡（共 ${cards.length} 張）</h3><div class="grid-9">
        ${cards.map(c => `<div class="proto-card">
          <div style="font-size:7.8pt;border-bottom:1px solid #888;">${esc(c.id)}｜${esc(c.category)}</div>
          <strong>${esc(c.name)}</strong>
          <div style="font-size:7.8pt;">棲地：${esc(c.habitat)}</div>
          <div style="font-size:7.4pt;">${esc(c.ecoNote)}</div>
        </div>`).join('')}
      </div>`;
    } else if (project.templateId === 'E') {
      protoBody += `<h3>一、生態危機與救援角色卡</h3><div class="grid-9">
        ${(project.components.roles || []).map(r => `<div class="proto-card"><strong>【角色】${esc(r.name)}</strong><div style="font-size:8pt;">${esc(r.ability)}</div><div style="font-size:7.5pt;">${esc(r.timing)}</div></div>`).join('')}
        ${(project.components.crises || []).map(cr => `<div class="proto-card"><strong>【危機】${esc(cr.name)}</strong><div style="font-size:8pt;">登場：${esc(cr.immediateEffect)}</div><div style="font-weight:700;">解除需 ${cr.resolveCost} 資源</div></div>`).join('')}
      </div>`;
    }

    protoBody += `<div class="page-break"></div><h3>精簡規則書（供試玩對照）</h3>` +
      rb.sections.map(s => `<div style="margin-bottom:5px;"><strong>${s.num}. ${esc(s.title)}：</strong><span style="white-space:pre-line;">${esc(s.content)}</span></div>`).join('');

    openPrintWindow(`${gameName}－試玩原型`, protoBody);
  }

  // Process uploaded file -> store original full-res in IndexedDB + compressed preview thumb
  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('讀取圖片失敗'));
      reader.readAsDataURL(file);
    });
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('圖片載入失敗'));
      img.src = src;
    });
  }

  // Apply non-destructive legal edits (rotate, zoom, pan, brightness, contrast, soft paper-bg lift)
  async function renderEditedImage(originalDataUrl, editParams, targetWidth, targetHeight) {
    const img = await loadImage(originalDataUrl);
    const p = {
      rotate: 0, zoom: 1, offsetX: 0, offsetY: 0,
      brightness: 100, contrast: 100, cleanPaperBg: false,
      ...(editParams || {})
    };
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth || 900;
    canvas.height = targetHeight || 900;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.translate(canvas.width / 2 + (p.offsetX || 0) * canvas.width / 100, canvas.height / 2 + (p.offsetY || 0) * canvas.height / 100);
    ctx.rotate((p.rotate || 0) * Math.PI / 180);

    const rot90 = Math.abs(p.rotate || 0) % 180 === 90;
    const iw = rot90 ? img.height : img.width;
    const ih = rot90 ? img.width : img.height;
    const baseScale = Math.max(canvas.width / iw, canvas.height / ih);
    const scale = baseScale * (p.zoom || 1);
    ctx.drawImage(img, -img.width * scale / 2, -img.height * scale / 2, img.width * scale, img.height * scale);
    ctx.restore();

    // iPad / Safari-compatible brightness, contrast & paper-bg lift (avoids unsupported ctx.filter on older iPadOS WebKit)
    const bri = (p.brightness ?? 100) / 100;
    const con = (p.contrast ?? 100) / 100;
    if (bri !== 1 || con !== 1 || p.cleanPaperBg) {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        let r = d[i], g = d[i + 1], b = d[i + 2];
        if (bri !== 1) {
          r *= bri; g *= bri; b *= bri;
        }
        if (con !== 1) {
          r = (r - 128) * con + 128;
          g = (g - 128) * con + 128;
          b = (b - 128) * con + 128;
        }
        r = r < 0 ? 0 : (r > 255 ? 255 : r);
        g = g < 0 ? 0 : (g > 255 ? 255 : g);
        b = b < 0 ? 0 : (b > 255 ? 255 : b);
        if (p.cleanPaperBg) {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          if (lum > 205 && sat < 24) { r = 255; g = 255; b = 255; }
        }
        d[i] = r; d[i + 1] = g; d[i + 2] = b;
      }
      ctx.putImageData(imgData, 0, 0);
    }
    return canvas.toDataURL('image/jpeg', 0.92);
  }

  async function uploadAssetFile(project, assetId, file, actorSession) {
    if (file.type === 'application/pdf') {
      throw new Error('偵測到 PDF 掃描檔：本離線網頁版暫不內建 PDF 拆頁引擎，請先於電腦/平板將掃描 PDF 匯出為 PNG/JPG 圖片後再批次上傳，或使用教師掃描軟體直接存成 JPG。');
    }
    const originalDataUrl = await readFileAsDataUrl(file);
    const img = await loadImage(originalDataUrl);
    const defaultEdit = { rotate: 0, zoom: 1, offsetX: 0, offsetY: 0, brightness: 100, contrast: 100, cleanPaperBg: false };
    const editedDataUrl = await renderEditedImage(originalDataUrl, defaultEdit, 900, 900);
    const thumbDataUrl = await renderEditedImage(originalDataUrl, defaultEdit, 280, 280);

    const assetStamp = window.WorkshopStore.nowIso();
    await window.WorkshopStore.saveArtBlob(project.id, assetId, { assetStamp,
      originalDataUrl,
      editedDataUrl,
      editParams: defaultEdit,
      fileName: file.name,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight
    });

    project.artAssets = project.artAssets || {};
    project.artAssets[assetId] = {
      status: 'uploaded',
      fileName: file.name,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      thumbDataUrl,
      editParams: defaultEdit,
      updatedAt: assetStamp
    };
    window.WorkshopStore.upsertProject(project, actorSession);
    if (window.CloudSync && window.CloudSync.isConfigured()) {
      const up = await window.CloudSync.uploadArt(actorSession, project.id, assetId, {
        originalDataUrl,
        editedDataUrl,
        editParams: defaultEdit,
        fileName: file.name,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight
      });
      if (project.team && !up?.ok) {
        window.CloudSync.remember(actorSession, project);
        throw new Error(up?.error || '共作圖片未同步，請保留原圖，載入最新版後再上傳。');
      }
      if (up && up.ok) {
        project.artAssets[assetId].driveOriginalId = up.originalFileId || '';
        project.artAssets[assetId].driveEditedId = up.editedFileId || '';
        window.WorkshopStore.upsertProject(project, actorSession);
      }
      window.CloudSync.queueAndSaveProject(actorSession, project);
    }
    return project.artAssets[assetId];
  }

  async function updateAssetEdits(project, assetId, editParams, actorSession) {
    let rec = await window.WorkshopStore.getArtBlob(project.id, assetId);
    const fallbackThumb = project.artAssets?.[assetId]?.thumbDataUrl || '';
    const sourceUrl = (rec && (rec.originalDataUrl || rec.editedDataUrl)) || fallbackThumb;
    if (!sourceUrl) throw new Error('找不到原始高解析檔案，請重新上傳此張手繪照片。');
    if (!rec) rec = { originalDataUrl: sourceUrl, fileName: project.artAssets?.[assetId]?.fileName || `${assetId}.jpg` };
    const editedDataUrl = await renderEditedImage(sourceUrl, editParams, 900, 900);
    const thumbDataUrl = await renderEditedImage(sourceUrl, editParams, 280, 280);
    const assetStamp = window.WorkshopStore.nowIso();
    await window.WorkshopStore.saveArtBlob(project.id, assetId, { ...rec, assetStamp, originalDataUrl: sourceUrl, editedDataUrl, editParams });
    project.artAssets[assetId] = {
      ...(project.artAssets[assetId] || {}),
      editParams,
      thumbDataUrl,
      updatedAt: assetStamp
    };
    window.WorkshopStore.upsertProject(project, actorSession);
    if (window.CloudSync && window.CloudSync.isConfigured()) {
      const up = await window.CloudSync.uploadArt(actorSession, project.id, assetId, {
        originalDataUrl: '', // Keep existing original on Drive; only upload updated edited crop
        editedDataUrl,
        editParams,
        fileName: rec.fileName || `${assetId}.jpg`,
        naturalWidth: rec.naturalWidth || 0,
        naturalHeight: rec.naturalHeight || 0
      });
      if (project.team && !up?.ok) {
        window.CloudSync.remember(actorSession, project);
        throw new Error(up?.error || '共作圖片未同步，請保留原圖，載入最新版後再上傳。');
      }
      if (up && up.ok && up.editedFileId) {
        project.artAssets[assetId].driveEditedId = up.editedFileId;
        window.WorkshopStore.upsertProject(project, actorSession);
      }
      window.CloudSync.queueAndSaveProject(actorSession, project);
    }
    return thumbDataUrl;
  }

  window.ArtManager = {
    printPersonalizedArtWorksheet,
    printPersonalizedPrototype,
    uploadAssetFile,
    updateAssetEdits,
    renderEditedImage,
    loadImage
  };
})();
