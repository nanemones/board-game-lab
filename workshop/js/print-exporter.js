'use strict';
/**
 * print-exporter.js
 * 精準毫米 (mm) 印刷排版與純前端 300 DPI PDF 輸出引擎：
 * - 不經瀏覽器列印縮放、無頁首網址頁尾
 * - 依據實際紙張 (A4 / A3 / SRA3)、出血 (預設 3mm)、間距 (4mm) 與印刷安全邊距 (8mm) 動態計算合法拼版張數
 * - 自動繪製裁切線 (Crop Marks)、出血參考線、安全框與正反面對位鏡射
 * - 支援單一學生輸出與教師全班合併送印 PDF
 * - 誠實標註：本引擎輸出為 sRGB 300 DPI PDF 1.4，若印刷廠強制要求 CMYK PDF/X-1a 須由印前軟體轉色
 */
(function () {
  const MM_TO_PT = 72 / 25.4;
  const DATA = window.WORKSHOP_DATA;
  const printFont = '"Iansui", serif';

  function mmToPx(mm, dpi) {
    return Math.round((mm / 25.4) * dpi);
  }

  // Compute optimal card imposition layout for a given sheet size and bleed
  function computeImposition(sheetKey, bleedMm, gapMm, marginMm, cardW, cardH) {
    const sheet = DATA.pricing.printSpecs.sheets[sheetKey] || DATA.pricing.printSpecs.sheets.A4;
    const cw = (cardW || 63) + bleedMm * 2;
    const ch = (cardH || 88) + bleedMm * 2;
    const usableW = sheet.widthMm - marginMm * 2;
    const usableH = sheet.heightMm - marginMm * 2;

    const uprightCols = Math.max(1, Math.floor((usableW + gapMm) / (cw + gapMm)));
    const uprightRows = Math.max(1, Math.floor((usableH + gapMm) / (ch + gapMm)));
    const uprightTotal = uprightCols * uprightRows;

    // Also evaluate 90-degree rotated card layout (e.g. A4 fits 2 cols x 3 rows = 6 rotated cards vs 2x2=4 upright!)
    const rotCols = Math.max(1, Math.floor((usableW + gapMm) / (ch + gapMm)));
    const rotRows = Math.max(1, Math.floor((usableH + gapMm) / (cw + gapMm)));
    const rotTotal = rotCols * rotRows;

    const rotated = rotTotal > uprightTotal;
    return {
      sheetKey,
      sheetW: sheet.widthMm,
      sheetH: sheet.heightMm,
      cardTrimW: cardW || 63,
      cardTrimH: cardH || 88,
      bleedMm,
      gapMm,
      marginMm,
      rotated,
      cols: rotated ? rotCols : uprightCols,
      rows: rotated ? rotRows : uprightRows,
      perSheet: rotated ? rotTotal : uprightTotal,
      cellW: rotated ? ch : cw,
      cellH: rotated ? cw : ch,
      uprightNote: `直排最多 ${uprightCols}×${uprightRows}=${uprightTotal} 張；橫排最多 ${rotCols}×${rotRows}=${rotTotal} 張`
    };
  }

  // Pure-JS Binary PDF 1.4 Generator from array of { widthMm, heightMm, jpegBytes }
  function buildPdfBlob(pages) {
    const enc = new TextEncoder();
    const chunks = [];
    let offset = 0;
    const xref = [0];

    function pushStr(s) {
      const b = enc.encode(s);
      chunks.push(b);
      offset += b.length;
    }
    function pushBytes(u8) {
      chunks.push(u8);
      offset += u8.length;
    }
    function startObj(id) {
      xref[id] = offset;
      pushStr(`${id} 0 obj\n`);
    }

    pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');
    const pageObjIds = [];
    let nextId = 3; // 1 = Catalog, 2 = Pages

    const pageEntries = pages.map(p => {
      const pageId = nextId++;
      const imgId = nextId++;
      const contentId = nextId++;
      pageObjIds.push(pageId);
      return { ...p, pageId, imgId, contentId };
    });

    startObj(1);
    pushStr(`<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);

    startObj(2);
    pushStr(`<< /Type /Pages /Count ${pageObjIds.length} /Kids [${pageObjIds.map(id => `${id} 0 R`).join(' ')}] >>\nendobj\n`);

    pageEntries.forEach(p => {
      const wPt = (p.widthMm * MM_TO_PT).toFixed(2);
      const hPt = (p.heightMm * MM_TO_PT).toFixed(2);
      const streamCmd = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n`;
      const streamBytes = enc.encode(streamCmd);

      startObj(p.pageId);
      pushStr(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /Im0 ${p.imgId} 0 R >> >> /Contents ${p.contentId} 0 R >>\nendobj\n`);

      startObj(p.imgId);
      pushStr(`<< /Type /XObject /Subtype /Image /Width ${p.pxW} /Height ${p.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`);
      pushBytes(p.jpegBytes);
      pushStr(`\nendstream\nendobj\n`);

      startObj(p.contentId);
      pushStr(`<< /Length ${streamBytes.length} >>\nstream\n`);
      pushBytes(streamBytes);
      pushStr(`endstream\nendobj\n`);
    });

    const xrefStart = offset;
    pushStr(`xref\n0 ${nextId}\n0000000000 65535 f \n`);
    for (let i = 1; i < nextId; i++) {
      pushStr(String(xref[i]).padStart(10, '0') + ' 00000 n \n');
    }
    pushStr(`trailer\n<< /Size ${nextId} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);
    return new Blob(chunks, { type: 'application/pdf' });
  }

  function canvasToJpegBytes(canvas, quality) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality || 0.92);
    const bin = atob(dataUrl.split(',')[1]);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }

  function textLines(ctx, text, maxW, maxLines) {
    const lines = [];
    let line = '';
    for (const ch of String(text || '')) {
      if (ch === '\n' || (line && ctx.measureText(line + ch).width > maxW)) {
        lines.push(line);
        if (maxLines && lines.length >= maxLines) return lines;
        line = ch === '\n' ? '' : ch;
      } else {
        line += ch;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function wrapText(ctx, text, x, y, maxW, lineH, maxLines) {
    const lines = textLines(ctx, text, maxW, maxLines);
    lines.forEach((line, i) => ctx.fillText(line, x, y + i * lineH));
    return lines.length;
  }

  // Expand project components into concrete print card list
  function buildCardListForProject(project) {
    const tpl = window.RulesEngine.getTemplate(project.templateId);
    const a = project.answers || {};
    const list = [];
    if (tpl.id === 'B') {
      (project.components.events || []).forEach(ev => {
        list.push({
          assetId: ev.id, badge: '生態事件卡', title: ev.name,
          subtitle: ev.story || '', footer: `效果：${ev.effectText}`,
          note: `生態意義：${ev.ecoMeaning || ''}`, accent: '#2d6a4f'
        });
      });
      if (a.B03 === 'move_cards') {
        [1, 2, 3, 4].forEach(step => {
          for (let k = 0; k < 3; k++) {
            list.push({
              assetId: 'B-BACK-01', badge: '移動步數卡', title: `前進 ${step} 步`,
              subtitle: '出牌後向前移動指定格數', footer: `步數：${step}`, note: '用完放棄牌堆並補 1 張', accent: '#1b6654'
            });
          }
        });
      }
    } else if (tpl.id === 'C') {
      const opt = window.RulesEngine.getOption(tpl, 'C01', a.C01 || '3') || { roles: 3, copiesPerPlayer: 3 };
      const defs = (project.components.cards || []).slice(0, opt.roles);
      for (let copy = 0; copy < opt.copiesPerPlayer * 2; copy++) {
        defs.forEach(c => {
          list.push({
            assetId: c.id, badge: c.attr ? `屬性：${c.attr}` : '動物戰鬥卡', title: c.name,
            subtitle: `⚔️攻 ${c.atk}　🛡️防 ${c.def}　⚡速 ${c.spd}`,
            footer: c.skillName ? `${c.skillName}：${c.skillEffect || ''}` : '無特殊技能',
            note: c.ecoNote || '', accent: '#9b2226'
          });
        });
      }
    } else if (tpl.id === 'D') {
      const spN = Number(a.D03 || 6);
      const copies = spN === 9 ? 3 : 4;
      (project.components.cards || []).slice(0, spN).forEach(c => {
        for (let k = 0; k < copies; k++) {
          list.push({
            assetId: c.id, badge: c.category || '生態分類', title: c.name,
            subtitle: `棲地：${c.habitat || ''}`, footer: c.comboHint || '',
            note: c.ecoNote || '', accent: '#386641'
          });
        }
      });
      const spArr = (Array.isArray(a.D06) ? a.D06 : []).filter(v => v !== 'none');
      spArr.forEach((sv, idx) => {
        const so = window.RulesEngine.getOption(tpl, 'D06', sv);
        if (so && so.count) {
          for (let k = 0; k < so.count; k++) {
            list.push({
              assetId: `D-SPECIAL-0${idx + 1}`, badge: '特殊功能卡', title: so.label.split('（')[0],
              subtitle: so.effect, footer: '依卡面時機使用', note: project.world?.gameName || '', accent: '#ad6209'
            });
          }
        }
      });
    } else if (tpl.id === 'E') {
      (project.components.roles || []).forEach(r => {
        list.push({ assetId: r.id, badge: '救援隊角色', title: r.name, subtitle: r.ability, footer: `時機：${r.timing}`, note: r.effect || '', accent: '#1d4e89' });
      });
      (project.components.crises || []).forEach(cr => {
        list.push({ assetId: cr.id, badge: '生態危機卡', title: cr.name, subtitle: `登場：${cr.immediateEffect}`, footer: `解除所需資源：${cr.resolveCost}`, note: cr.ecoImpact || '', accent: '#b42318' });
      });
      (project.components.actions || []).forEach(ac => {
        list.push({ assetId: 'E-ACTION-01', badge: '團隊行動卡', title: ac.name, subtitle: ac.effect, footer: `花費資源：${ac.cost}`, note: ac.timing || '', accent: '#1b6654' });
      });
    }
    return list;
  }

  async function drawCardFace(ctx, card, x, y, trimW, trimH, bleed, artImg, gameName) {
    // Fill bleed background
    ctx.save();
    ctx.fillStyle = card.accent || '#1b6654';
    ctx.fillRect(x - bleed, y - bleed, trimW + bleed * 2, trimH + bleed * 2);

    // Inner white safe card body
    const pad = Math.round(trimW * 0.06);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + pad * 0.6, y + pad * 0.6, trimW - pad * 1.2, trimH - pad * 1.2);

    // Header bar
    ctx.fillStyle = card.accent || '#1b6654';
    ctx.fillRect(x + pad, y + pad, trimW - pad * 2, Math.round(trimH * 0.11));
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(trimW * 0.062)}px ${printFont}`;
    ctx.fillText(card.badge || '', x + pad * 1.4, y + pad + Math.round(trimH * 0.075));

    // Title
    ctx.fillStyle = '#142f2a';
    ctx.font = `800 ${Math.round(trimW * 0.095)}px ${printFont}`;
    ctx.fillText(card.title || '', x + pad, y + Math.round(trimH * 0.23));

    // Art window
    const artX = x + pad, artY = y + Math.round(trimH * 0.26);
    const artW = trimW - pad * 2, artH = Math.round(trimH * 0.39);
    ctx.strokeStyle = '#9db6a8';
    ctx.lineWidth = Math.max(2, Math.round(trimW * 0.008));
    if (artImg) {
      ctx.drawImage(artImg, artX, artY, artW, artH);
      ctx.strokeRect(artX, artY, artW, artH);
    } else {
      ctx.fillStyle = '#f5faf7';
      ctx.fillRect(artX, artY, artW, artH);
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(artX, artY, artW, artH);
      ctx.setLineDash([]);
      ctx.fillStyle = '#6b8479';
      ctx.font = `600 ${Math.round(trimW * 0.055)}px ${printFont}`;
      ctx.fillText(`[待上傳手繪圖 ${card.assetId}]`, artX + 12, artY + artH / 2);
    }

    // Stats / subtitle
    ctx.fillStyle = '#142f2a';
    ctx.font = `700 ${Math.round(trimW * 0.064)}px ${printFont}`;
    wrapText(ctx, card.subtitle, x + pad, y + Math.round(trimH * 0.72), trimW - pad * 2, Math.round(trimH * 0.055), 2);

    // Footer effect
    ctx.fillStyle = '#1b6654';
    ctx.font = `700 ${Math.round(trimW * 0.056)}px ${printFont}`;
    wrapText(ctx, card.footer, x + pad, y + Math.round(trimH * 0.84), trimW - pad * 2, Math.round(trimH * 0.048), 2);

    // Small eco footer
    ctx.fillStyle = '#5a736a';
    ctx.font = `500 ${Math.round(trimW * 0.045)}px ${printFont}`;
    ctx.fillText(`${gameName || ''}｜${card.assetId}`, x + pad, y + trimH - pad * 0.9);
    ctx.restore();
  }

  function drawCropMarks(ctx, x, y, w, h, bleedPx) {
    ctx.save();
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2;
    const len = Math.max(18, Math.round(bleedPx * 0.85));
    const off = Math.max(6, Math.round(bleedPx * 0.35));
    const corners = [
      [x, y, -1, -1], [x + w, y, 1, -1],
      [x, y + h, -1, 1], [x + w, y + h, 1, 1]
    ];
    corners.forEach(([cx, cy, dx, dy]) => {
      ctx.beginPath();
      ctx.moveTo(cx + dx * off, cy);
      ctx.lineTo(cx + dx * (off + len), cy);
      ctx.moveTo(cx, cy + dy * off);
      ctx.lineTo(cx, cy + dy * (off + len));
      ctx.stroke();
    });
    ctx.restore();
  }

  async function loadProjectArtImages(project) {
    const blobs = await window.WorkshopStore.getAllArtForProject(project.id);
    const imgs = {};
    for (const [aid, rec] of Object.entries(blobs)) {
      const src = rec.editedDataUrl || rec.originalDataUrl;
      if (src) {
        try { imgs[aid] = await window.ArtManager.loadImage(src); } catch (_) {}
      }
    }
    return imgs;
  }

  async function renderCardsPdfPages(projects, opts) {
    const dpi = opts.dpi || 300;
    const imp = computeImposition(opts.sheetKey || 'A4', opts.bleedMm ?? 3, opts.gapMm ?? 4, opts.marginMm ?? 8, 63, 88);
    const pxW = mmToPx(imp.sheetW, dpi);
    const pxH = mmToPx(imp.sheetH, dpi);
    const bleedPx = mmToPx(imp.bleedMm, dpi);
    const gapPx = mmToPx(imp.gapMm, dpi);
    const trimWpx = mmToPx(imp.cardTrimW, dpi);
    const trimHpx = mmToPx(imp.cardTrimH, dpi);
    const cellWpx = mmToPx(imp.cellW, dpi);
    const cellHpx = mmToPx(imp.cellH, dpi);

    // Flatten all cards across projects for batch / merged printing
    const queue = [];
    for (const p of projects) {
      const imgs = await loadProjectArtImages(p);
      const cards = buildCardListForProject(p);
      const backKey = `${p.templateId}-BACK-01`;
      cards.forEach(c => queue.push({ project: p, card: c, artImg: imgs[c.assetId] || null, backImg: imgs[backKey] || null }));
    }
    if (queue.length === 0) return { frontPages: [], backPages: [], imp };

    const gridW = imp.cols * cellWpx + (imp.cols - 1) * gapPx;
    const gridH = imp.rows * cellHpx + (imp.rows - 1) * gapPx;
    const startX = Math.round((pxW - gridW) / 2);
    const startY = Math.round((pxH - gridH) / 2);

    const frontPages = [];
    const backPages = [];

    for (let i = 0; i < queue.length; i += imp.perSheet) {
      const slice = queue.slice(i, i + imp.perSheet);
      const fCanvas = document.createElement('canvas');
      fCanvas.width = pxW; fCanvas.height = pxH;
      const fCtx = fCanvas.getContext('2d');
      fCtx.fillStyle = '#ffffff'; fCtx.fillRect(0, 0, pxW, pxH);

      const bCanvas = document.createElement('canvas');
      bCanvas.width = pxW; bCanvas.height = pxH;
      const bCtx = bCanvas.getContext('2d');
      bCtx.fillStyle = '#ffffff'; bCtx.fillRect(0, 0, pxW, pxH);

      // Small outside-bleed sheet slug info
      fCtx.fillStyle = '#445550';
      fCtx.font = `600 ${Math.round(dpi * 0.08)}px ${printFont}`;
      fCtx.fillText(`115冬生態好好玩｜桌遊出版計劃・卡牌正面拼版 第${Math.floor(i / imp.perSheet) + 1}頁｜${imp.sheetKey} ${imp.cols}×${imp.rows}｜出血 ${imp.bleedMm}mm｜300 DPI sRGB`, 36, 40);
      bCtx.fillStyle = '#445550';
      bCtx.font = `600 ${Math.round(dpi * 0.08)}px ${printFont}`;
      bCtx.fillText(`115冬生態好好玩｜桌遊出版計劃・卡牌背面鏡射對位 第${Math.floor(i / imp.perSheet) + 1}頁（長邊翻轉對位）`, 36, 40);

      for (let idx = 0; idx < slice.length; idx++) {
        const item = slice[idx];
        const r = Math.floor(idx / imp.cols);
        const c = idx % imp.cols;
        const cx = startX + c * (cellWpx + gapPx);
        const cy = startY + r * (cellHpx + gapPx);

        // Front
        fCtx.save();
        if (imp.rotated) {
          fCtx.translate(cx + cellWpx / 2, cy + cellHpx / 2);
          fCtx.rotate(-Math.PI / 2);
          await drawCardFace(fCtx, item.card, -trimWpx / 2, -trimHpx / 2, trimWpx, trimHpx, bleedPx, item.artImg, item.project.world?.gameName);
          fCtx.restore();
          drawCropMarks(fCtx, cx + bleedPx, cy + bleedPx, trimHpx, trimWpx, bleedPx);
        } else {
          await drawCardFace(fCtx, item.card, cx + bleedPx, cy + bleedPx, trimWpx, trimHpx, bleedPx, item.artImg, item.project.world?.gameName);
          fCtx.restore();
          drawCropMarks(fCtx, cx + bleedPx, cy + bleedPx, trimWpx, trimHpx, bleedPx);
        }

        // Back (horizontally mirrored column for duplex flip-on-long-edge!)
        const mirrorC = imp.cols - 1 - c;
        const bx = startX + mirrorC * (cellWpx + gapPx);
        const by = cy;
        bCtx.save();
        bCtx.fillStyle = '#153e34';
        bCtx.fillRect(bx, by, cellWpx, cellHpx);
        if (item.backImg) {
          bCtx.drawImage(item.backImg, bx + bleedPx, by + bleedPx, cellWpx - bleedPx * 2, cellHpx - bleedPx * 2);
        } else {
          bCtx.strokeStyle = '#ffdf88';
          bCtx.lineWidth = 6;
          bCtx.strokeRect(bx + bleedPx + 24, by + bleedPx + 24, cellWpx - bleedPx * 2 - 48, cellHpx - bleedPx * 2 - 48);
          bCtx.fillStyle = '#ffdf88';
          bCtx.font = `800 ${Math.round(dpi * 0.14)}px ${printFont}`;
          bCtx.textAlign = 'center';
          bCtx.fillText(item.project.world?.gameName || '生態桌遊', bx + cellWpx / 2, by + cellHpx / 2);
        }
        bCtx.restore();
        drawCropMarks(bCtx, bx + bleedPx, by + bleedPx, cellWpx - bleedPx * 2, cellHpx - bleedPx * 2, bleedPx);
      }

      frontPages.push({ widthMm: imp.sheetW, heightMm: imp.sheetH, pxW, pxH, jpegBytes: canvasToJpegBytes(fCanvas, 0.9) });
      backPages.push({ widthMm: imp.sheetW, heightMm: imp.sheetH, pxW, pxH, jpegBytes: canvasToJpegBytes(bCanvas, 0.9) });
    }
    return { frontPages, backPages, imp };
  }

  // Keep the original print fills for projects without an explicit setting.
  function tileTransparency(project, special=false) {
    const value=project.printOptions?.tileTransparency;
    if (Number.isFinite(value)) return Math.min(100,Math.max(0,Math.round(value)));
    return project.templateId==='A' ? (special ? 15 : 22) : project.templateId==='B' ? 14 : 12;
  }

  function gridLineTransparency(project) {
    const value=project.printOptions?.gridLineTransparency;
    return Number.isFinite(value) ? Math.min(100,Math.max(0,Math.round(value))) : 0;
  }

  // Optional mats reuse the cover without adding a required board or art slot.
  const usesCardMat = p => p.templateId==='C' || p.templateId==='D';
  const boardAssetId = p => p.templateId+(usesCardMat(p)?'-COVER-01':'-BOARD-01');

  // Fetch just this board via the authorized local / Drive path. The previous
  // bulk cache path missed original art uploaded on another student's device.
  async function boardImage(project) {
    const id=boardAssetId(project);
    const rec=await window.WorkshopStore.getArtBlob(project.id,id);
    const src=rec?.editedDataUrl || rec?.originalDataUrl;
    if (!src) return null;
    return window.ArtManager.loadImage(src);
  }

  // Preview and PDF share the same layers. Only the grid uses lineAlpha.
  function drawBoard(canvas,project,dpi,bgImg,preview=false) {
    const bc = window.RulesEngine.getBoardConfig(project);
    const mat=usesCardMat(project);
    const sheet = mat ? {widthMm:297,heightMm:210} : { widthMm: bc.widthMm || 210, heightMm: bc.heightMm || 297 };
    const d = dpi || 200; // 200-300 DPI safe memory on iPad for A3 / custom large boards
    const pxW = mmToPx(sheet.widthMm, d);
    const pxH = mmToPx(sheet.heightMm, d);
    canvas.width = pxW; canvas.height = pxH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f7f6ed';
    ctx.fillRect(0, 0, pxW, pxH);

    const custom=Number.isFinite(project.printOptions?.tileTransparency);
    const alpha=1-tileTransparency(project)/100;
    const terrainAlpha=1-tileTransparency(project,true)/100;
    const lineAlpha=1-gridLineTransparency(project)/100;
    // Stroke shared edges only once so inner lines stay as light as outer ones.
    const grid=(x,y,w,h,cols,rows,color,weight)=>{
      if (!lineAlpha) return;
      ctx.save();
      ctx.globalAlpha=lineAlpha;
      ctx.strokeStyle=color;
      ctx.lineWidth=weight;
      ctx.beginPath();
      ctx.rect(x,y,w,h);
      for (let i=1;i<cols;i++) {
        const cx=x+w*i/cols;
        ctx.moveTo(cx,y); ctx.lineTo(cx,y+h);
      }
      for (let i=1;i<rows;i++) {
        const cy=y+h*i/rows;
        ctx.moveTo(x,cy); ctx.lineTo(x+w,cy);
      }
      ctx.stroke();
      ctx.restore();
    };
    if (bgImg) {
      ctx.save();
      ctx.globalAlpha = custom ? 1 : 0.82;
      if (mat) {
        const scale=Math.max(pxW/bgImg.width,pxH/bgImg.height);
        const w=bgImg.width*scale, h=bgImg.height*scale;
        ctx.drawImage(bgImg,(pxW-w)/2,(pxH-h)/2,w,h);
      } else ctx.drawImage(bgImg, 0, 0, pxW, pxH);
      ctx.restore();
    } else if (preview) {
      // Neutral transparency checker. Never included in an exported page.
      const size=Math.max(8,Math.round(Math.min(pxH,pxW)/14));
      ctx.fillStyle='#ddebe5';
      ctx.fillRect(0,0,pxW,pxH);
      ctx.fillStyle='#9dc0b4';
      for(let y=0;y<pxH;y+=size) for(let x=(y/size%2)*size;x<pxW;x+=2*size) ctx.fillRect(x,y,size,size);
    }

    const pad = mmToPx(12, d);
    const hdrH = mmToPx(Math.min(20, Math.max(13, sheet.heightMm * 0.065)), d);
    ctx.fillStyle = 'rgba(21,62,52,0.88)';
    ctx.fillRect(pad, pad, pxW - pad * 2, hdrH);
    ctx.fillStyle = '#ffdf88';
    ctx.font = `800 ${mmToPx(Math.min(8, Math.max(5, sheet.widthMm * 0.032)), d)}px ${printFont}`;
    const layout={A:bc.gridLabel,B:bc.mapTilesCount+'格',C:'對戰放牌墊',D:'市場放牌墊',E:'任務紀錄板'}[project.templateId];
    ctx.fillText(`${project.world?.gameName || '我的生態桌遊'}（${layout}・${sheet.widthMm/10}×${sheet.heightMm/10}cm）`, pad + mmToPx(5, d), pad + hdrH * 0.68,pxW-2*pad-mmToPx(10,d));

    const label=(text,x,y)=>{
      if (custom && alpha<.65) {
        ctx.save();
        ctx.lineJoin='round';
        ctx.strokeStyle='rgba(255,255,255,.96)';
        ctx.lineWidth=Math.max(2,mmToPx(.85,d));
        ctx.strokeText(text,x,y);
        ctx.restore();
      }
      ctx.fillText(text,x,y);
    };
    const areaY = pad + hdrH + mmToPx(5, d);
    const areaW = pxW - pad * 2;
    const areaH = pxH - areaY - pad;

    if (project.templateId === 'A') {
      const cols = bc.cols, rows = bc.rows;
      const cellS = Math.min(areaW / cols, areaH / rows);
      const gx = pad + (areaW - cellS * cols) / 2;
      const gy = areaY + (areaH - cellS * rows) / 2;
      const tMap = {};
      (project.components.terrainCells || []).forEach(tc => { tMap[`${tc.r},${tc.c}`] = tc.type; });
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = tMap[`${r},${c}`] ? `rgba(219,234,254,${terrainAlpha})` : `rgba(255,255,255,${alpha})`;
          ctx.fillRect(gx + c * cellS, gy + r * cellS, cellS, cellS);
          if (tMap[`${r},${c}`]) {
            ctx.fillStyle = '#1d4e89';
            ctx.font = `700 ${Math.min(mmToPx(6, d), Math.round(cellS * 0.22))}px ${printFont}`;
            label(window.RulesEngine.terrainName(tMap[`${r},${c}`]), gx + c * cellS + 10, gy + r * cellS + cellS / 2);
          }
        }
      }
      grid(gx,gy,cellS*cols,cellS*rows,cols,rows,'#153e34',Math.max(1,mmToPx(.8,d)));
    } else if (project.templateId === 'B') {
      const tiles = (project.components.mapTiles || []).slice(0, bc.mapTilesCount);
      const cols = tiles.length <= 16 ? 4 : (tiles.length <= 30 ? 6 : 8);
      const rows = Math.ceil(tiles.length / cols);
      const cw = areaW / cols, ch = areaH / rows;
      tiles.forEach((t, idx) => {
        const r = Math.floor(idx / cols);
        const c = (r % 2 === 1 && project.answers.B01 === 's_path') ? (cols - 1 - (idx % cols)) : (idx % cols);
        const tx = pad + c * cw, ty = areaY + r * ch;
        ctx.fillStyle = `rgba(255,255,255,${alpha})`;
        ctx.fillRect(tx + 4, ty + 4, cw - 8, ch - 8);
        grid(tx+4,ty+4,cw-8,ch-8,1,1,'#1b6654',Math.max(1,mmToPx(.5,d)));
        ctx.fillStyle = '#142f2a';
        ctx.font = `800 ${mmToPx(4.2, d)}px ${printFont}`;
        label(`${t.index}. ${t.label}`, tx + 12, ty + mmToPx(8, d));
        ctx.font = `500 ${mmToPx(3.2, d)}px ${printFont}`;
        textLines(ctx,t.desc,cw-24,3).forEach((line,n)=>label(line,tx+12,ty+mmToPx(14,d)+n*mmToPx(4.5,d)));
      });
    } else if (mat) {
      const slots=project.templateId==='C' ? ['玩家 A 出戰','玩家 B 出戰'] : ['市場 1','市場 2','市場 3'];
      const w=mmToPx(69,d), h=mmToPx(94,d);
      const gap=(areaW-w*slots.length)/(slots.length+1);
      const y=areaY+(areaH-h)/2;
      ctx.textAlign='center';
      ctx.font=`800 ${mmToPx(6,d)}px ${printFont}`;
      slots.forEach((name,i)=>{
        const x=pad+gap+(w+gap)*i;
        ctx.fillStyle=`rgba(255,255,255,${alpha})`;
        ctx.fillRect(x,y,w,h);
        grid(x,y,w,h,1,1,'#153e34',mmToPx(.8,d));
        ctx.fillStyle='#153e34';
        label(name,x+w/2,y+h/2);
      });
    } else {
      // Template E eco mission board
      ctx.fillStyle = `rgba(255,255,255,${alpha})`;
      ctx.fillRect(pad, areaY, areaW, areaH);
      const weight=Math.max(1,mmToPx(.5,d));
      grid(pad,areaY,areaW,areaH,1,1,'#1d4e89',weight);
      ctx.fillStyle = '#142f2a';
      ctx.font = `800 ${mmToPx(6, d)}px ${printFont}`;
      label('🌿 生態健康值軌道 (0 失敗 ← 5 起始 → 8 滿分)', pad + mmToPx(8, d), areaY + mmToPx(16, d));
      const bw = (areaW - mmToPx(16, d)) / 9;
      grid(pad+mmToPx(8,d),areaY+mmToPx(22,d),bw*9,mmToPx(24,d),9,1,'#1d4e89',weight);
      for (let i = 0; i <= 8; i++) {
        label(String(i), pad + mmToPx(14, d) + i * bw, areaY + mmToPx(37, d));
      }
      label('⏱️ 6 回合救援軌道與危機擺放區', pad + mmToPx(8, d), areaY + mmToPx(66, d));
    }

    return {widthMm:sheet.widthMm,heightMm:sheet.heightMm,pxW,pxH};
  }

  async function renderBoardPage(project,dpi) {
    const canvas=document.createElement('canvas');
    const bgImg=await boardImage(project);
    const page=drawBoard(canvas,project,dpi,bgImg);
    return {...page,jpegBytes:canvasToJpegBytes(canvas,0.9)};
  }

  async function renderCoverPage(project, dpi) {
    const d = dpi || 250;
    const sheet = DATA.pricing.printSpecs.sheets.A4;
    const pxW = mmToPx(sheet.widthMm, d), pxH = mmToPx(sheet.heightMm, d);
    const canvas = document.createElement('canvas');
    canvas.width = pxW; canvas.height = pxH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#153e34'; ctx.fillRect(0, 0, pxW, pxH);

    const bleed = mmToPx(6, d);
    ctx.fillStyle = '#f7f6ed';
    ctx.fillRect(bleed, bleed, pxW - bleed * 2, pxH - bleed * 2);

    const imgs = await loadProjectArtImages(project);
    const coverImg = imgs[`${project.templateId}-COVER-01`];
    const artY = mmToPx(66, d), artH = mmToPx(150, d), pad = mmToPx(16, d);

    ctx.fillStyle = '#153e34';
    ctx.font = `900 ${mmToPx(14, d)}px ${printFont}`;
    ctx.textAlign = 'center';
    ctx.fillText(project.world?.gameName || '我的生態桌遊', pxW / 2, mmToPx(38, d));
    ctx.fillStyle = '#2d6a4f';
    ctx.font = `700 ${mmToPx(6, d)}px ${printFont}`;
    ctx.fillText(project.world?.tagline || `生態議題：${project.world?.ecoTopic || ''}`, pxW / 2, mmToPx(52, d));

    if (coverImg) {
      ctx.drawImage(coverImg, pad, artY, pxW - pad * 2, artH);
    } else {
      ctx.strokeStyle = '#6b8479'; ctx.lineWidth = 4; ctx.setLineDash([14, 10]);
      ctx.strokeRect(pad, artY, pxW - pad * 2, artH); ctx.setLineDash([]);
      ctx.fillStyle = '#6b8479'; ctx.font = `700 ${mmToPx(7, d)}px ${printFont}`;
      ctx.fillText('[請上傳手繪封面原稿 COVER-01]', pxW / 2, artY + artH / 2);
    }

    const tpl = window.RulesEngine.getTemplate(project.templateId);
    ctx.fillStyle = '#153e34';
    ctx.font = `700 ${mmToPx(5.5, d)}px ${printFont}`;
    ctx.fillText(`設計師：${window.WorkshopStore?.designers?.(project) || project.designerName || project.studentCode} ｜ ${tpl.players} ｜ ${tpl.duration} ｜ ${project.version || 'V1'}`, pxW / 2, mmToPx(242, d), pxW * 0.9);
    ctx.fillStyle = '#4a665d';
    ctx.font = `600 ${mmToPx(4.5, d)}px ${printFont}`;
    ctx.fillText(`${DATA.common.course.courseName}・${DATA.common.course.projectTitle}`, pxW / 2, mmToPx(260, d));

    drawCropMarks(ctx, bleed, bleed, pxW - bleed * 2, pxH - bleed * 2, bleed);
    return { widthMm: sheet.widthMm, heightMm: sheet.heightMm, pxW, pxH, jpegBytes: canvasToJpegBytes(canvas, 0.92) };
  }

  async function renderRulebookPages(project, dpi) {
    const d = dpi || 200;
    const sheet = DATA.pricing.printSpecs.sheets.A4;
    const pxW = mmToPx(sheet.widthMm, d), pxH = mmToPx(sheet.heightMm, d);
    const rb = window.RulesEngine.generateRulebook(project);
    const pages = [];

    let canvas = document.createElement('canvas');
    canvas.width = pxW; canvas.height = pxH;
    let ctx = canvas.getContext('2d');
    const pad = mmToPx(15, d);
    let y = pad + mmToPx(14, d);

    function startNewPage(pageNum) {
      canvas = document.createElement('canvas');
      canvas.width = pxW; canvas.height = pxH;
      ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, pxW, pxH);
      ctx.fillStyle = '#153e34';
      ctx.fillRect(pad, pad, pxW - pad * 2, mmToPx(16, d));
      ctx.fillStyle = '#ffdf88';
      ctx.font = `800 ${mmToPx(6.2, d)}px ${printFont}`;
      ctx.fillText(`《${project.world?.gameName || '生態桌遊'}》官方遊戲規則書（第 ${pageNum} 頁）`, pad + mmToPx(5, d), pad + mmToPx(10.5, d));
      y = pad + mmToPx(24, d);
    }

    let pageNum = 1;
    startNewPage(pageNum);
    const maxY = pxH - pad - mmToPx(10, d);
    const lineH = mmToPx(5.2, d);

    const bodyFont = `400 ${mmToPx(3.6, d)}px ${printFont}`;
    const titleHeight = mmToPx(5.5, d);
    const inset = mmToPx(3, d);
    function savePage() {
      pages.push({ widthMm: sheet.widthMm, heightMm: sheet.heightMm, pxW, pxH, jpegBytes: canvasToJpegBytes(canvas, 0.9) });
    }
    function sectionTitle(sec, continued) {
      ctx.fillStyle = '#1b6654';
      ctx.font = `800 ${mmToPx(4.4, d)}px ${printFont}`;
      ctx.fillText(`${sec.num}. ${sec.title}${continued ? '（續）' : ''}`, pad, y);
      y += titleHeight;
      ctx.fillStyle = '#1c2b26';
      ctx.font = bodyFont;
    }
    rb.sections.forEach(sec => {
      ctx.font = bodyFont;
      const lines = textLines(ctx, sec.content, pxW - pad * 2 - inset);
      // Keep short sections together and continue longer ones without dropping lines.
      if (y + titleHeight + Math.min(lines.length, 6) * lineH > maxY) {
        savePage();
        startNewPage(++pageNum);
      }
      sectionTitle(sec, false);
      for (const line of lines) {
        if (y > maxY) {
          savePage();
          startNewPage(++pageNum);
          sectionTitle(sec, true);
        }
        ctx.fillText(line, pad + inset, y);
        y += lineH;
      }
      y += mmToPx(4, d);
    });
    savePage();
    return pages;
  }

  async function renderTokensPagesA(project, dpi) {
    const d = dpi || 250;
    const sheet = DATA.pricing.printSpecs.sheets.A4;
    const pxW = mmToPx(sheet.widthMm, d), pxH = mmToPx(sheet.heightMm, d);
    const imgs = await loadProjectArtImages(project);
    const rA = window.RulesEngine.getTemplateARosters(project);
    const allTokens = [
      ...rA.bluePieces.map(p => ({ p, label: rA.campNames.blue, bg: '#dbeafe', border: '#1d4ed8' })),
      ...rA.orangePieces.map(p => ({ p, label: rA.campNames.orange, bg: '#ffedd5', border: '#c2410c' }))
    ];
    const pad = mmToPx(14, d), size = mmToPx(40, d), gap = mmToPx(6, d);
    const dirSyms = { NW: '↖', N: '↑', NE: '↗', W: '←', E: '→', SW: '↙', S: '↓', SE: '↘', N2: '↑↑', S2: '↓↓', W2: '←←', E2: '→→' };
    const dotPos = {
      NW: [0.13, 0.13], N: [0.5, 0.11], NE: [0.87, 0.13],
      W: [0.11, 0.5], E: [0.89, 0.5],
      SW: [0.13, 0.87], S: [0.5, 0.89], SE: [0.87, 0.87]
    };

    const perPage = 16; // 4x4 on A4
    const pages = [];
    for (let start = 0; start < Math.max(1, allTokens.length); start += perPage) {
      const slice = allTokens.slice(start, start + perPage);
      const canvas = document.createElement('canvas');
      canvas.width = pxW; canvas.height = pxH;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, pxW, pxH);

      ctx.fillStyle = '#153e34';
      ctx.font = `800 ${mmToPx(5.4, d)}px ${printFont}`;
      const pageTag = allTokens.length > perPage ? `（第 ${Math.floor(start / perPage) + 1} 頁）` : '';
      ctx.fillText(`《${project.world?.gameName || '動物大對決'}》厚紙棋片送印版（${rA.campNames.blue}${rA.bluePieces.length}枚＋${rA.campNames.orange}${rA.orangePieces.length}枚）${pageTag}`, pad, pad + mmToPx(6, d));

      slice.forEach(({ p, label, bg, border }, idx) => {
        const col = idx % 4, row = Math.floor(idx / 4);
        const x = pad + col * (size + gap), y = pad + mmToPx(14, d) + row * (size + gap);
        ctx.fillStyle = bg; ctx.fillRect(x, y, size, size);
        ctx.strokeStyle = border; ctx.lineWidth = 6; ctx.strokeRect(x, y, size, size);

        const dirSet = new Set(p.dirs || []);
        const dotR = mmToPx(2.8, d);
        Object.entries(dotPos).forEach(([dk, [rx, ry]]) => {
          const has2 = dirSet.has(dk + '2');
          const has1 = dirSet.has(dk);
          if (!has1 && !has2) return;
          const cx = x + size * rx, cy = y + size * ry;
          ctx.beginPath();
          ctx.fillStyle = has2 ? '#b45309' : border;
          ctx.arc(cx, cy, dotR, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = `900 ${mmToPx(has2 ? 2.6 : 3.2, d)}px ${printFont}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(has2 ? (dirSyms[dk] + '2') : dirSyms[dk], cx, cy + 1);
        });
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';

        const img = imgs[p.id];
        const innerPad = mmToPx(7.5, d);
        if (img) ctx.drawImage(img, x + innerPad, y + mmToPx(9, d), size - innerPad * 2, size - mmToPx(19, d));
        ctx.fillStyle = '#111';
        ctx.font = `800 ${mmToPx(3.4, d)}px ${printFont}`;
        ctx.fillText(`${p.isLeader ? '👑' : ''}${p.name}`, x + size / 2, y + size - mmToPx(4.5, d));
        ctx.textAlign = 'left';
      });
      pages.push({ widthMm: sheet.widthMm, heightMm: sheet.heightMm, pxW, pxH, jpegBytes: canvasToJpegBytes(canvas, 0.92) });
    }
    return pages;
  }

  async function exportPdf(type, projects, opts) {
    // Canvas captures pixels immediately. Wait for the same face used in the workshop.
    if (document.fonts) {
      try {
        await document.fonts.load(`16px ${printFont}`, '生態桌遊');
      } catch (err) {
        console.warn('芫荽字型尚未載入，請重新整理網頁再輸出。', err);
        alert('無法載入芫荽字型。請確認網路或重新整理後再輸出 PDF。');
        return false;
      }
    }
    const list = Array.isArray(projects) ? projects : [projects];
    const baseName = list.length === 1 ? `${list[0].studentCode}_${list[0].world?.gameName || '桌遊'}` : `全班合併送印_${list.length}套`;
    const pages = [];

    if (type === 'cards_front' || type === 'cards_back') {
      const { frontPages, backPages } = await renderCardsPdfPages(list, opts || {});
      const chosen = type === 'cards_front' ? frontPages : backPages;
      if (!chosen.length) { alert('所選作品不包含卡牌（例如純棋類模板 A），無須輸出卡牌 PDF。'); return false; }
      pages.push(...chosen);
    } else if (type === 'playmat') {
      if (list.length!==1 || !usesCardMat(list[0])) return false;
      pages.push(await renderBoardPage(list[0],opts?.dpi || 200));
    } else if (type === 'board') {
      for (const p of list) {
        if (window.RulesEngine.getComponentSpecs(p).boardNeeded) {
          pages.push(await renderBoardPage(p, opts?.dpi || 200));
        }
      }
      if (!pages.length) { alert('所選作品不包含棋盤或冒險地圖。'); return false; }
    } else if (type === 'tokens') {
      for (const p of list) {
        if (p.templateId === 'A') pages.push(...(await renderTokensPagesA(p, opts?.dpi || 250)));
      }
      if (!pages.length) { alert('所選作品不包含模板 A 厚紙棋片。'); return false; }
    } else if (type === 'rulebook') {
      for (const p of list) pages.push(...(await renderRulebookPages(p, opts?.dpi || 200)));
    } else if (type === 'cover') {
      for (const p of list) pages.push(await renderCoverPage(p, opts?.dpi || 250));
    } else if (type === 'all') {
      const { frontPages, backPages } = await renderCardsPdfPages(list, opts || {});
      pages.push(...frontPages, ...backPages);
      for (const p of list) {
        if (window.RulesEngine.getComponentSpecs(p).boardNeeded) pages.push(await renderBoardPage(p, 200));
        if (p.templateId === 'A') pages.push(...(await renderTokensPagesA(p, 250)));
        pages.push(await renderCoverPage(p, 250));
        pages.push(...(await renderRulebookPages(p, 200)));
      }
    }

    const blob = buildPdfBlob(pages);
    window.PrintExporter.triggerDownload(blob, `${baseName}_${type}.pdf`);
    return blob;
  }

  window.PrintExporter = {
    tileTransparency, gridLineTransparency, usesCardMat, boardAssetId, boardImage, drawBoard,
    computeImposition,
    buildCardListForProject,
    exportPdf,
    triggerDownload
  };
})();
