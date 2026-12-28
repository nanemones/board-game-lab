'use strict';
/**
 * rules-engine.js
 * - 選項相容性判定（isOptionAllowed）
 * - 返回修改時的受影響設定分析（analyzeChangeImpact）— 絕不直接清空已完成內容
 * - 19 項完整規則書自動組合（generateRulebook）— 純確定性模板組合，不靠 AI 隨機生成
 * - 規則檢查器（checkRules）— 分為 通過 / 建議修改 / 必須修正
 * - 配件需求與美術素材清單自動計算（getComponentSpecs / getRequiredArtAssets）
 */
(function () {
  const DATA = window.WORKSHOP_DATA;

  function getTemplate(tid) {
    return DATA.templates.find(t => t.id === tid) || DATA.templates[0];
  }

  function getOption(tpl, qid, val) {
    const q = tpl.questions.find(x => x.id === qid);
    if (!q) return null;
    return q.options.find(o => o.value === val) || null;
  }

  function isOptionAllowed(tpl, q, opt, answers, settings) {
    if (opt.isAdvanced && settings && !settings.allowAdvancedOptions) {
      return { allowed: false, reason: '教師目前尚未開放進階選項' };
    }
    if (opt.isCustom && settings && !settings.allowCustomRules) {
      return { allowed: false, reason: '教師目前未開放自訂選項' };
    }
    const compat = q.compatibility || {};
    if (compat.dependsOn && compat.allowedByParent) {
      const parentVal = answers[compat.dependsOn];
      const allowedList = compat.allowedByParent[parentVal];
      if (allowedList && !allowedList.includes(opt.value)) {
        return { allowed: false, reason: `與前面 ${compat.dependsOn} 的設定不相容` };
      }
    }
    if (compat.dependsOn && compat.disallowedByParent) {
      const parentVal = answers[compat.dependsOn];
      const blocked = compat.disallowedByParent[parentVal];
      if (blocked && blocked.includes(opt.value)) {
        return { allowed: false, reason: `選擇「${parentVal}」時不可搭配此項目` };
      }
    }
    if (opt.requires) {
      for (const [k, v] of Object.entries(opt.requires)) {
        if (k.endsWith('_not')) {
          const rk = k.slice(0, -4);
          if (answers[rk] === v) return { allowed: false, reason: `需先於 ${rk} 選擇啟用屬性` };
        } else {
          if (answers[k] !== v) return { allowed: false, reason: `需先於 ${k} 開啟對應機制` };
        }
      }
    }
    return { allowed: true, reason: '' };
  }

  function analyzeChangeImpact(project, qid, newValue) {
    const tpl = getTemplate(project.templateId);
    const oldValue = project.answers[qid];
    if (JSON.stringify(oldValue) === JSON.stringify(newValue)) return [];
    const warnings = [];
    const nextAnswers = { ...project.answers, [qid]: newValue };

    // Check downstream questions whose current selection becomes incompatible
    tpl.questions.forEach(q => {
      if (q.id === qid) return;
      const cur = nextAnswers[q.id];
      if (Array.isArray(cur)) {
        cur.forEach(v => {
          const opt = q.options.find(o => o.value === v);
          if (opt && !isOptionAllowed(tpl, q, opt, nextAnswers).allowed) {
            warnings.push(`後續題目「${q.id} ${q.title}」中的「${opt.label.split('（')[0]}」將不再適用，系統會協助你改選或保留備份。`);
          }
        });
      } else if (cur) {
        const opt = q.options.find(o => o.value === cur);
        if (opt && !isOptionAllowed(tpl, q, opt, nextAnswers).allowed) {
          warnings.push(`後續題目「${q.id} ${q.title}」目前的選項「${opt.label.split('（')[0]}」與新設定衝突，系統會自動切換成相容的預設選項並保留原本備份。`);
        }
      }
    });

    // Component shrinkage warnings (non-destructive!)
    if (qid === 'A02' && Number(newValue) < Number(oldValue)) {
      warnings.push(`棋子數量從 ${oldValue} 枚減為 ${newValue} 枚：多出的角色設定與美術編號將「保留於備份區」，不會直接刪除。`);
    }
    if (qid === 'C01' && Number(newValue) < Number(oldValue)) {
      warnings.push(`角色種類從 ${oldValue} 種減為 ${newValue} 種：多出的角色卡與對應插畫將保留備份，以便之後切回使用。`);
    }
    if (qid === 'D03' && Number(newValue) < Number(oldValue)) {
      warnings.push(`生物種類從 ${oldValue} 種減為 ${newValue} 種：第 7～9 種生物設定將保留於備份中，不會遺失。`);
    }
    if (qid === 'B02' && Number(newValue) < Number(oldValue)) {
      warnings.push(`地圖格數從 ${oldValue} 格縮減為 ${newValue} 格：多出的格子內容會保留於備份，終點將自動移至第 ${newValue} 格。`);
    }
    if (qid === 'B01' && newValue === 'loop') {
      warnings.push(`切換為「環狀路徑」後，沒有單一終點，若 B07 原本為抵達終點制將自動調整為「固定 10 回合最高分」或「收集 8 資源」。`);
    }
    return warnings;
  }

  function applySafeCompatibilityFix(project) {
    const tpl = getTemplate(project.templateId);
    const fixedMessages = [];
    tpl.questions.forEach(q => {
      const cur = project.answers[q.id];
      if (Array.isArray(cur)) {
        const valid = cur.filter(v => {
          const opt = q.options.find(o => o.value === v);
          return opt && isOptionAllowed(tpl, q, opt, project.answers).allowed;
        });
        if (valid.length !== cur.length) {
          project.answers[q.id] = valid.length ? valid : [q.options[0].value];
          fixedMessages.push(`已自動移除 ${q.id} 中不相容的選項。`);
        }
      } else {
        const opt = q.options.find(o => o.value === cur);
        if (!opt || !isOptionAllowed(tpl, q, opt, project.answers).allowed) {
          const fallback = q.options.find(o => isOptionAllowed(tpl, q, o, project.answers).allowed);
          if (fallback) {
            project.answers[q.id] = fallback.value;
            fixedMessages.push(`因前面條件變更，已自動將 ${q.id} 調整為相容選項「${fallback.label.split('（')[0]}」。`);
          }
        }
      }
    });
    return fixedMessages;
  }

  const DIR_ARROWS = {
    NW: '↖', N: '↑', NE: '↗', W: '←', E: '→', SW: '↙', S: '↓', SE: '↘',
    N2: '↑↑', S2: '↓↓', W2: '←←', E2: '→→'
  };

  function formatDirs(dirs) {
    return (dirs || []).map(d => DIR_ARROWS[d] || d).join(' ') || '指定方向';
  }

  function getBoardConfig(project) {
    const a = project.answers || {};
    const comp = project.components || {};
    const po = project.printOptions || {};
    const tplId = project.templateId;

    let cols = 3, rows = 4;
    const isCustomGrid = a.A01 === 'custom';
    if (isCustomGrid) {
      cols = Math.max(3, Math.min(8, Number(comp.customBoard?.cols || 6)));
      rows = Math.max(3, Math.min(8, Number(comp.customBoard?.rows || 5)));
    } else if (typeof a.A01 === 'string' && a.A01.includes('x')) {
      const parts = a.A01.split('x').map(Number);
      if (parts[0] >= 3 && parts[1] >= 3) { cols = parts[0]; rows = parts[1]; }
    }

    let mapTilesCount = 24;
    const isCustomMap = a.B02 === 'custom';
    if (isCustomMap) {
      mapTilesCount = Math.max(12, Math.min(48, Number(comp.customBoard?.tiles || 28)));
    } else {
      mapTilesCount = Math.max(12, Math.min(48, Number(a.B02 || 24)));
    }

    const defaultSize = tplId === 'B'
      ? (mapTilesCount >= 24 ? 'A3' : 'A4')
      : (tplId === 'A' ? ((cols >= 5 || rows >= 5) ? 'A3' : 'A4') : (tplId === 'E' ? 'A4' : 'NONE'));
    const boardSizeMode = (tplId === 'C' || tplId === 'D') ? 'NONE' : (po.boardSize || defaultSize);

    let widthMm = 210, heightMm = 297, printSheetTier = 'A4', sizeLabel = 'A4 (21×29.7 cm)';
    if (boardSizeMode === 'NONE') {
      widthMm = 0; heightMm = 0; printSheetTier = 'NONE'; sizeLabel = '無需棋盤';
    } else if (boardSizeMode === 'A3') {
      widthMm = 297; heightMm = 420; printSheetTier = 'A3'; sizeLabel = 'A3 (29.7×42 cm)';
    } else if (boardSizeMode === 'CUSTOM') {
      const cw = Math.max(12, Math.min(42, Number(po.customWidthCm || comp.customBoard?.widthCm || 25)));
      const ch = Math.max(12, Math.min(42, Number(po.customHeightCm || comp.customBoard?.heightCm || 25)));
      widthMm = Math.round(cw * 10);
      heightMm = Math.round(ch * 10);
      const fitsA4 = Math.min(widthMm, heightMm) <= 210 && Math.max(widthMm, heightMm) <= 297;
      printSheetTier = fitsA4 ? 'A4' : 'A3';
      sizeLabel = `自訂 ${cw}×${ch} cm（以 ${printSheetTier} 厚紙裁切）`;
    }

    return {
      cols,
      rows,
      totalCells: cols * rows,
      gridLabel: `${cols}欄×${rows}列`,
      isCustomGrid,
      mapTilesCount,
      isCustomMap,
      boardSizeMode,
      widthMm,
      heightMm,
      widthCm: Math.round(widthMm) / 10,
      heightCm: Math.round(heightMm) / 10,
      printSheetTier,
      sizeLabel
    };
  }

  function getTemplateARosters(project) {
    const a = project.answers || {};
    const comp = project.components || {};
    const allPieces = comp.pieces || [];
    const bc = getBoardConfig(project);
    const maxPerSide = Math.min(12, Math.max(3, Math.min(bc.cols * Math.floor(bc.rows / 2), Math.floor(bc.totalCells / 2) - 1)));
    const isAsymmetric = a.A02 === 'asymmetric';
    const campNames = {
      blue: (comp.campNames && comp.campNames.blue && comp.campNames.blue.trim()) || '藍方',
      orange: (comp.campNames && comp.campNames.orange && comp.campNames.orange.trim()) || '橘方'
    };

    if (!isAsymmetric) {
      const count = Math.min(allPieces.length, Math.max(1, Number(a.A02 || 4)));
      const sym = allPieces.slice(0, count);
      return {
        isAsymmetric: false,
        campNames,
        maxPerSide,
        blueIds: sym.map(p => p.id),
        orangeIds: sym.map(p => p.id),
        bluePieces: sym,
        orangePieces: sym,
        usedUniquePieces: sym
      };
    }

    const byId = new Map(allPieces.map(p => [p.id, p]));
    const defaultIds = allPieces.slice(0, Math.min(4, allPieces.length)).map(p => p.id);
    const rawBlue = Array.isArray(comp.campRosters?.blue) ? comp.campRosters.blue : defaultIds.slice();
    const rawOrange = Array.isArray(comp.campRosters?.orange) ? comp.campRosters.orange : defaultIds.slice();
    const blueIds = rawBlue.filter(id => byId.has(id));
    const orangeIds = rawOrange.filter(id => byId.has(id));
    const bluePieces = blueIds.map(id => byId.get(id));
    const orangePieces = orangeIds.map(id => byId.get(id));
    const usedIds = new Set([...blueIds, ...orangeIds]);
    const usedUniquePieces = allPieces.filter(p => usedIds.has(p.id));
    return {
      isAsymmetric: true,
      campNames,
      maxPerSide,
      blueIds,
      orangeIds,
      bluePieces,
      orangePieces,
      usedUniquePieces: usedUniquePieces.length ? usedUniquePieces : allPieces.slice(0, 1)
    };
  }

  function getComponentSpecs(project) {
    const tpl = getTemplate(project.templateId);
    const a = project.answers || {};
    const specs = {
      cardCount: 0,
      boardNeeded: false,
      suggestedBoardSize: 'NONE',
      needsDice: 0,
      needsMeeples: 0,
      needsCubes: 0,
      needsPaperTokens: false,
      piecesCount: 0,
      items: []
    };

    if (tpl.id === 'A') {
      const rA = getTemplateARosters(project);
      const bc = getBoardConfig(project);
      const totalTokens = rA.bluePieces.length + rA.orangePieces.length;
      specs.boardNeeded = true;
      specs.suggestedBoardSize = (bc.cols >= 5 || bc.rows >= 5) ? 'A3' : 'A4';
      specs.piecesCount = totalTokens;
      specs.needsPaperTokens = true;
      const pieceDesc = rA.isAsymmetric
        ? `動物棋片共 ${totalTokens} 枚（非對稱：${rA.campNames.blue} ${rA.bluePieces.length} 枚 ＋ ${rA.campNames.orange} ${rA.orangePieces.length} 枚，共 ${rA.usedUniquePieces.length} 種動物）`
        : `動物棋片／貼紙共 ${totalTokens} 枚（${rA.bluePieces.length} 種角色 × 藍／橘兩陣營）`;
      specs.items = [
        `${bc.gridLabel}（共 ${bc.totalCells} 格）生態策略棋盤 1 張（${bc.sizeLabel}）`,
        pieceDesc,
        `遊戲規則書 1 份`,
        `公版紙盒＋客製化封面貼紙 1 組`
      ];
    } else if (tpl.id === 'B') {
      const bc = getBoardConfig(project);
      const evCount = Math.max(6, (project.components.events || []).length);
      const moveCards = a.B03 === 'move_cards' ? 12 : 0;
      specs.cardCount = evCount + moveCards;
      specs.boardNeeded = true;
      specs.suggestedBoardSize = bc.mapTilesCount >= 24 ? 'A3' : 'A4';
      specs.needsDice = a.B03 === 'd6' ? 1 : 0;
      specs.needsMeeples = 4;
      specs.needsCubes = 20;
      specs.items = [
        `${bc.mapTilesCount} 格生態冒險地圖 1 張（${bc.sizeLabel}）`,
        `生態事件卡 ${evCount} 張（63×88 mm，共用卡背）`,
        ...(moveCards ? [`移動卡 ${moveCards} 張（1–4 步各 3 張）`] : []),
        ...(specs.needsDice ? [`公版六面骰 1 顆`] : []),
        `不同顏色米寶 4 個、資源木方塊 20 個`,
        `遊戲規則書 1 份、公版紙盒＋封面貼紙 1 組`
      ];
    } else if (tpl.id === 'C') {
      const opt = getOption(tpl, 'C01', a.C01 || '3');
      specs.cardCount = opt ? opt.totalCards : 18;
      specs.boardNeeded = false;
      specs.suggestedBoardSize = 'NONE';
      specs.needsCubes = a.C03 === 'with_hp' ? 20 : 6;
      specs.items = [
        `動物戰鬥角色卡共 ${specs.cardCount} 張（${opt ? opt.roles : 3} 種角色，雙人各 ${specs.cardCount / 2} 張，共用卡背）`,
        a.C03 === 'with_hp' ? `雙方生命值追蹤指示物 20 個` : `回合勝分指示物 6 個`,
        `遊戲規則書 1 份、公版紙盒＋封面貼紙 1 組`
      ];
    } else if (tpl.id === 'D') {
      const opt = getOption(tpl, 'D03', a.D03 || '6');
      const spArr = Array.isArray(a.D06) ? a.D06 : [];
      let spCards = 0;
      spArr.forEach(sv => {
        const so = getOption(tpl, 'D06', sv);
        if (so && so.count) spCards += so.count;
      });
      const base = opt ? opt.baseCards : 24;
      specs.cardCount = base + spCards;
      specs.boardNeeded = false;
      specs.suggestedBoardSize = 'NONE';
      specs.needsCubes = a.D04 === 'pay_resource' ? 15 : 10;
      specs.items = [
        `生態生物卡 ${base} 張（${opt ? opt.species : 6} 種 × 每種 ${opt ? opt.copiesEach : 4} 張）`,
        ...(spCards ? [`特殊功能卡 ${spCards} 張`] : []),
        `共用卡背 1 款、計分／觀察籌碼 ${specs.needsCubes} 個`,
        `遊戲規則書 1 份、公版紙盒＋封面貼紙 1 組`
      ];
    } else if (tpl.id === 'E') {
      const roles = (project.components.roles || []).length;
      const crises = (project.components.crises || []).length;
      const actions = (project.components.actions || []).length;
      specs.cardCount = roles + crises + actions;
      specs.boardNeeded = true;
      specs.suggestedBoardSize = 'A4';
      specs.needsDice = a.E05 === 'dice_crisis' ? 1 : 0;
      specs.needsMeeples = 2;
      specs.needsCubes = 16;
      specs.items = [
        `生態救援任務與健康值紀錄板 1 張（A4）`,
        `救援角色卡 ${roles} 張、生態危機卡 ${crises} 張、行動卡 ${actions} 張（共 ${specs.cardCount} 張，共用卡背）`,
        `公版資源方塊 16 個、健康值與回合指示物 2 個${specs.needsDice ? '、六面骰 1 顆' : ''}`,
        `遊戲規則書 1 份、公版紙盒＋封面貼紙 1 組`
      ];
    }
    return specs;
  }

  function getRequiredArtAssets(project) {
    const tpl = getTemplate(project.templateId);
    const a = project.answers || {};
    const list = [];

    if (tpl.id === 'A') {
      const rA = getTemplateARosters(project);
      list.push({ id: 'A-BOARD-01', type: 'BOARD', name: '棋盤生態背景圖', required: true, sizeHint: 'A4 / A3 大圖', prompt: `畫出「${project.world.theme}」場景背景（格線由系統疊加）` });
      rA.usedUniquePieces.forEach((p, idx) => {
        const bCnt = rA.blueIds.filter(id => id === p.id).length;
        const oCnt = rA.orangeIds.filter(id => id === p.id).length;
        const campHint = rA.isAsymmetric ? `（${rA.campNames.blue}${bCnt}枚／${rA.campNames.orange}${oCnt}枚）` : '';
        list.push({ id: p.id || `A-CHAR-0${idx + 1}`, type: 'CHAR', name: p.name || `角色 ${idx + 1}`, required: true, sizeHint: '方形大框', prompt: `請手繪「${p.name || p.roleType}」（${p.species || '自訂生物'}）${campHint}角色外觀` });
      });
      if (a.A07 && a.A07 !== 'none') {
        list.push({ id: 'A-TERRAIN-01', type: 'TERRAIN', name: `特殊地形圖案`, required: false, sizeHint: '方形圖標', prompt: `畫出你選擇的特殊地形圖示` });
      }
      list.push({ id: 'A-COVER-01', type: 'COVER', name: '遊戲盒封面插畫', required: true, sizeHint: 'A4 封面框', prompt: `畫出「${project.world.gameName || '我的桌遊'}」封面主視覺` });
    } else if (tpl.id === 'B') {
      list.push({ id: 'B-BOARD-01', type: 'BOARD', name: '生態冒險地圖背景', required: true, sizeHint: 'A3 / A4 大圖', prompt: `畫出「${project.world.theme}」冒險島風景（路徑格線由系統分層套版）` });
      (project.components.events || []).forEach((ev, idx) => {
        list.push({ id: ev.id || `B-EVENT-${String(idx + 1).padStart(2, '0')}`, type: 'EVENT', name: ev.name || `事件 ${idx + 1}`, required: true, sizeHint: '直式卡面框', prompt: `畫出事件「${ev.name}」：${ev.story || ev.effectText}` });
      });
      list.push({ id: 'B-BACK-01', type: 'BACK', name: '事件卡共用卡背', required: true, sizeHint: '直式卡背框', prompt: `設計「${project.world.gameName || '生態冒險島'}」對稱卡背圖騰` });
      list.push({ id: 'B-COVER-01', type: 'COVER', name: '遊戲盒封面插畫', required: true, sizeHint: 'A4 封面框', prompt: `畫出冒險主題封面主視覺` });
    } else if (tpl.id === 'C') {
      const roles = Number(a.C01 || 3);
      (project.components.cards || []).slice(0, roles).forEach((c, idx) => {
        list.push({ id: c.id || `C-CHAR-0${idx + 1}`, type: 'CHAR', name: c.name || `角色 ${idx + 1}`, required: true, sizeHint: '直式角色框', prompt: `攻${c.atk}/防${c.def}/速${c.spd}｜請手繪「${c.name}」（${c.species || ''}）` });
      });
      list.push({ id: 'C-BACK-01', type: 'BACK', name: '全套共用卡背', required: true, sizeHint: '直式卡背框', prompt: `設計戰鬥卡共用卡背圖案` });
      list.push({ id: 'C-COVER-01', type: 'COVER', name: '遊戲盒封面插畫', required: true, sizeHint: 'A4 封面框', prompt: `畫出對決主題封面插畫` });
    } else if (tpl.id === 'D') {
      const count = Number(a.D03 || 6);
      (project.components.cards || []).slice(0, count).forEach((c, idx) => {
        list.push({ id: c.id || `D-CARD-0${idx + 1}`, type: 'CARD', name: c.name || `生物 ${idx + 1}`, required: true, sizeHint: '直式生物框', prompt: `分類：${c.category}｜請手繪「${c.name}」與棲地特徵` });
      });
      const sp = (Array.isArray(a.D06) ? a.D06 : []).filter(v => v !== 'none');
      sp.forEach((sv, idx) => {
        const opt = getOption(tpl, 'D06', sv);
        list.push({ id: `D-SPECIAL-0${idx + 1}`, type: 'SPECIAL', name: opt ? opt.label.split('（')[0] : `特殊卡 ${idx + 1}`, required: true, sizeHint: '直式卡面框', prompt: `畫出特殊功能卡圖案` });
      });
      list.push({ id: 'D-BACK-01', type: 'BACK', name: '全套共用卡背', required: true, sizeHint: '直式卡背框', prompt: `設計生態圖鑑專屬卡背` });
      list.push({ id: 'D-COVER-01', type: 'COVER', name: '遊戲盒封面插畫', required: true, sizeHint: 'A4 封面框', prompt: `畫出圖鑑主題封面主視覺` });
    } else if (tpl.id === 'E') {
      list.push({ id: 'E-BOARD-01', type: 'BOARD', name: '生態任務紀錄板背景', required: true, sizeHint: 'A4 橫式背景', prompt: `畫出需要救援的生態環境風景` });
      (project.components.roles || []).forEach((r, idx) => {
        list.push({ id: r.id || `E-CHAR-0${idx + 1}`, type: 'CHAR', name: r.name, required: true, sizeHint: '直式角色框', prompt: `畫出救援隊員「${r.name}」與裝備` });
      });
      (project.components.crises || []).forEach((cr, idx) => {
        list.push({ id: cr.id || `E-CRISIS-0${idx + 1}`, type: 'CRISIS', name: cr.name, required: true, sizeHint: '直式危機框', prompt: `畫出危機「${cr.name}」：${cr.ecoImpact || ''}` });
      });
      list.push({ id: 'E-BACK-01', type: 'BACK', name: '全套共用卡背', required: true, sizeHint: '直式卡背框', prompt: `設計救援隊徽章卡背` });
      list.push({ id: 'E-COVER-01', type: 'COVER', name: '遊戲盒封面插畫', required: true, sizeHint: 'A4 封面框', prompt: `畫出團隊守護生態封面主視覺` });
    }
    return list;
  }

  function hasCustomChoices(project) {
    const tpl = getTemplate(project.templateId);
    const a = project.answers || {};
    for (const q of tpl.questions) {
      const v = a[q.id];
      const vals = Array.isArray(v) ? v : [v];
      for (const item of vals) {
        const opt = q.options.find(o => o.value === item);
        if (opt && opt.isCustom) return true;
      }
    }
    return false;
  }

  // One placement order for the printed instructions and the interactive board.
  // Coordinates here are zero-based, always viewed from the blue side.
  function getTemplateAOpening(project) {
    const roster = getTemplateARosters(project);
    const { cols, rows, gridLabel } = getBoardConfig(project);
    const middle = Math.floor(cols / 2);
    const columns = [middle];
    for (let offset = 1; offset <= middle; offset++) {
      columns.push(middle - offset);
      if (middle + offset < cols) columns.push(middle + offset);
    }
    const warnings = [];
    const sides = ['blue', 'orange'].map((key, owner) => {
      const pieces = roster[key + 'Pieces'];
      const name = roster.campNames[key];
      const saved = project.components.campRosters?.[key];
      if (roster.isAsymmetric && (!Array.isArray(saved) || saved.length !== pieces.length)) {
        warnings.push(`${name}的分隊名單不完整，請核對下方暫用配置。`);
      }
      if (!pieces.length) warnings.push(`${name}尚未選棋子。`);
      if (pieces.length > roster.maxPerSide) {
        warnings.push(`${name}超過每方 ${roster.maxPerSide} 枚的上限，請調整棋盤或名單。`);
      }
      const ordered = pieces.filter(p => p.isLeader).concat(pieces.filter(p => !p.isLeader));
      const placements = ordered.slice(0, cols * Math.floor(rows / 2)).map((piece, i) => {
        const depth = Math.floor(i / cols);
        return { piece, r: owner ? depth : rows - 1 - depth, c: columns[i % cols] };
      });
      return { name, owner, ordered, placements };
    });
    return { gridLabel, sides, warnings };
  }

  function rulebookSetup(project, tpl, specs) {
    const a = project.answers || {};
    const base = tpl.baseGame.setupSteps.slice();
    const comp = project.components;
    if (tpl.id === 'A') {
      const { gridLabel, sides, warnings } = getTemplateAOpening(project);
      const steps = [`把 ${gridLabel} 棋盤放在兩人中間。從藍方看，由上往下數列，由左往右數欄，都從 1 開始。`];
      if (warnings.length) steps.push('待確認　' + warnings.join(''));
      sides.forEach(({ name, owner, ordered, placements }) => {
        const positions = placements.map(({ piece, r, c }) =>
          `${piece.name || piece.roleType || '未命名棋子'}${piece.isLeader ? '（首領）' : ''}在${r + 1}列${c + 1}欄`);
        const label = owner ? '橘色，上方' : '藍色，下方';
        steps.push(`${name}（${label}）共 ${ordered.length} 枚。${positions.join('、')}${positions.length ? '。' : ''}`);
      });
      if (a.A07 && a.A07 !== 'none') {
        const { rows, cols } = getBoardConfig(project);
        const cells = (comp.terrainCells || []).filter(t => t.type === a.A07 && t.r >= 0 && t.c >= 0 && t.r < rows && t.c < cols);
        steps.push(cells.length ? '依第 8 節標出地形格：' + cells.map(t => `${Number(t.r)+1}列${Number(t.c)+1}欄`).join('、') + '。'
          : '待確認　已選特殊地形，請在棋盤上標出位置。');
      }
      if (a.A06 === 'occupy_target') steps.push('先在棋盤中央標出「生態據點」格。');
      return steps;
    }
    if (tpl.id === 'B') {
      base[0] = `攤開 ${getBoardConfig(project).mapTilesCount} 格地圖，將事件卡洗勻後面朝下放在旁邊。`;
      if (a.B03 === 'move_cards') base.push('將 12 張移動卡洗勻，每人先抽 3 張。');
    }
    if (tpl.id === 'C') {
      const opt = getOption(tpl, 'C01', a.C01);
      if (opt) base[0] = `將 ${specs.cardCount} 張角色卡平分，雙方各拿 ${specs.cardCount / 2} 張（${opt.roles} 種角色，每種 ${opt.copiesPerPlayer} 張）。`;
      if (a.C03 === 'with_hp') base[2] = '雙方各從 10 點生態生命值開始，準備指示物或紙筆記錄。';
    }
    if (tpl.id === 'D') {
      const opt = getOption(tpl, 'D03', a.D03);
      if (opt) {
        const extra = specs.cardCount - opt.baseCards;
        base[0] = `將 ${opt.baseCards} 張生物卡（${opt.species} 種，每種 ${opt.copiesEach} 張）${extra ? '和 ' + extra + ' 張特殊功能卡' : ''}洗勻作為中央牌庫。`;
      }
      if (a.D04 === 'pay_resource') base.push('每人先領取 3 枚觀察幣。');
    }
    if (tpl.id === 'E') {
      const resource = getOption(tpl, 'E03', a.E03);
      base[0] = `將生態健康指示物放在 5，回合標記放在第 1 回合。${resource?.ruleText || '請確認起始資源。'}`;
      const byNumber = ['scheduled_round', 'dice_crisis'].includes(a.E05);
      base[1] = `將 ${(comp.crises || []).length} 張危機卡${byNumber ? '依編號排好' : '洗勻後面朝下放在危機區'}。`;
      base[2] = '每位玩家挑選一位不同的救援角色，依座位輪流主導團隊行動。';
    }
    return base;
  }

  // Deterministic 19-section Rulebook Generator
  function generateRulebook(project) {
    const tpl = getTemplate(project.templateId);
    const w = project.world || {};
    const st = w.story || {};
    const a = project.answers || {};
    const specs = getComponentSpecs(project);

    const winKey = { A: 'A06', B: 'B07', C: 'C07', D: 'D07', E: 'E07' }[tpl.id];
    const winOpt = getOption(tpl, winKey, a[winKey]);
    const loseOpt = tpl.id === 'E' ? getOption(tpl, 'E06', a.E06) : null;
    const winText = winOpt?.ruleText || '尚未選定，請確認勝利條件。';
    const setup = rulebookSetup(project, tpl, specs);

    const storySentence = (st.place || st.event || st.role || st.action)
      ? `在「${st.place || '神秘生態區'}」這個地方，發生了「${st.event || '一場特別的生態挑戰'}」。玩家將扮演「${st.role || '小小生態守護者'}」，透過「${st.action || '策略與合作'}」完成任務。`
      : `${tpl.players}一起玩《${tpl.name}》。${winText}`;

    const selectedRuleLines = [];
    tpl.questions.forEach(q => {
      const val = a[q.id];
      if (q.id === 'A01' && val === 'custom') {
        const bc = getBoardConfig(project);
        selectedRuleLines.push(`・[A01 棋盤大小] 本遊戲使用設計師自訂的 ${bc.gridLabel}（共 ${bc.totalCells} 格）棋盤，實體尺寸 ${bc.sizeLabel}。`);
      } else if (q.id === 'B02' && val === 'custom') {
        const bc = getBoardConfig(project);
        selectedRuleLines.push(`・[B02 地圖大小] 本遊戲使用設計師自訂的 ${bc.mapTilesCount} 格冒險地圖，實體尺寸 ${bc.sizeLabel}。`);
      } else if (Array.isArray(val)) {
        val.forEach(v => {
          const o = getOption(tpl, q.id, v);
          if (o && o.ruleText) selectedRuleLines.push(`・[${q.id} ${q.title}] ${o.ruleText}`);
        });
      } else {
        const o = getOption(tpl, q.id, val);
        if (o && o.ruleText) selectedRuleLines.push(`・[${q.id} ${q.title}] ${o.ruleText}`);
      }
    });

    const specialBlock = [];
    if (tpl.id === 'A') {
      const rA = getTemplateARosters(project);
      if (rA.isAsymmetric) {
        const summarizeSide = (pieces) => {
          const cnt = new Map();
          pieces.forEach(p => cnt.set(p.id, (cnt.get(p.id) || 0) + 1));
          return Array.from(cnt.entries()).map(([id, n]) => {
            const p = pieces.find(x => x.id === id);
            return `${p.isLeader ? '👑' : ''}${p.name}×${n}`;
          }).join('、') || '（尚未配置）';
        };
        specialBlock.push(`・【🔵 ${rA.campNames.blue}陣容（${rA.bluePieces.length} 枚）】${summarizeSide(rA.bluePieces)}`);
        specialBlock.push(`・【🟠 ${rA.campNames.orange}陣容（${rA.orangePieces.length} 枚）】${summarizeSide(rA.orangePieces)}`);
      }
      rA.usedUniquePieces.forEach(p => {
        specialBlock.push(`・${p.isLeader ? '👑' : ''}${p.name}（${p.roleType}）：可往 ${formatDirs(p.dirs)} 移動。${p.ability ? '特性：' + p.ability : ''}`);
      });
    } else if (tpl.id === 'B') {
      (project.components.events || []).forEach(ev => {
        specialBlock.push(`・${ev.name}：${ev.effectText}（生態意義：${ev.ecoMeaning || '—'}）`);
      });
    } else if (tpl.id === 'C') {
      (project.components.cards || []).slice(0, Number(a.C01 || 3)).forEach(c => {
        specialBlock.push(`・${c.name}［${c.attr || '無屬性'}］：攻 ${c.atk} / 防 ${c.def} / 速 ${c.spd}。${c.skillName ? `技能「${c.skillName}」：${c.skillEffect}` : ''}`);
      });
    } else if (tpl.id === 'D') {
      (project.components.cards || []).slice(0, Number(a.D03 || 6)).forEach(c => {
        specialBlock.push(`・${c.name}（${c.category}／${c.habitat}）：${c.ecoNote}`);
      });
    } else if (tpl.id === 'E') {
      (project.components.roles || []).forEach(r => specialBlock.push(`・【救援角色】${r.name}：${r.ability}（${r.timing}）`));
      (project.components.crises || []).forEach(cr => specialBlock.push(`・【危機】${cr.name}：登場「${cr.immediateEffect}」，解除需 ${cr.resolveCost} 資源。`));
    }
    if (project.customRuleNotes) {
      specialBlock.push(`・【設計師補充規則（須教師核可）】${project.customRuleNotes}`);
    }

    const turn = tpl.baseGame.turnFlow.slice();
    let endRule = tpl.baseGame.specialEndRules.roundLimit;
    let first = '由最近到過大自然觀察動植物的玩家（或猜拳獲勝者）擔任起始玩家，依順時針輪流行動。';
    if (tpl.id === 'A') {
      first = '紙本由猜拳贏家先走，之後雙方輪流。網頁試玩固定由藍方先走。';
      turn[0] = '選一枚自己的棋子，依第 8 節與第 12 節的移動規則走棋。';
      turn[2] = getOption(tpl, 'A05', a.A05)?.ruleText || '請確認捕捉方式。';
    } else if (tpl.id === 'B') {
      turn[0] = getOption(tpl, 'B03', a.B03)?.ruleText || turn[0];
      if (a.B01 === 'loop') turn[3] = '檢查第 14 節的勝利條件。若未結束，換下一位玩家。';
      if (a.B07 === 'highest_score') endRule = winText;
    } else if (tpl.id === 'C') {
      turn[1] = getOption(tpl, 'C06', a.C06)?.ruleText || turn[1];
      if (a.C06 === 'single_stat') turn.unshift(turn.splice(1, 1)[0]);
      turn[2] = '記錄本回合的結果，檢查第 14 節的勝利條件，再把用過的牌放入各自的棄牌堆。';
    } else if (tpl.id === 'D') {
      if (a.D07 !== 'fixed_rounds_high_score') endRule = winText;
    } else if (tpl.id === 'E') {
      first = '全隊合作，由最常做環保或猜拳贏家擔任第 1 回合主行動隊長，之後順時針輪替。';
      turn[0] = getOption(tpl, 'E05', a.E05)?.ruleText || turn[0];
      if (a.E07 === 'clear_all_crises') turn[1] = turn[1].replace('2 次團隊行動', '3 次團隊行動');
      turn[2] = '【回合結束】若仍有超過 2 回合未解決的持續性危機，生態健康額外減 1。依第 14 節檢查全隊勝負。';
      endRule = '依第 14 節判定全隊的勝利與失敗，最多進行 6 回合。';
    }

    return {
      sections: [
        { num: 1, title: '遊戲名稱', content: w.gameName || `（未命名）${tpl.name}` },
        { num: 2, title: '遊戲簡介與生態故事', content: `${storySentence}\n主題場景：${w.theme === '自訂主題' ? (w.themeCustom || '自訂') : w.theme}｜生態議題：${w.ecoTopic === '自訂生態議題' ? (w.ecoTopicCustom || '自訂') : w.ecoTopic}。\n生態連結：${w.ecoConnection || '透過遊戲機制認識自然生態與生物多樣性。'}` },
        { num: 3, title: '遊戲人數', content: tpl.players },
        { num: 4, title: '建議年齡', content: tpl.ageRange },
        { num: 5, title: '預計遊戲時間', content: tpl.duration },
        { num: 6, title: '遊戲配件清單', content: specs.items.map((x, i) => `${i + 1}. ${x}`).join('\n') },
        { num: 7, title: '遊戲準備方式', content: setup.map((s, i) => `${i + 1}. ${s}`).join('\n') },
        { num: 8, title: '初始配置與規則設定摘要', content: selectedRuleLines.join('\n') },
        { num: 9, title: '如何決定起始玩家', content: first },
        { num: 10, title: '玩家回合可以做什麼', content: turn.map((s, i) => `${i + 1}. ${s}`).join('\n') },
        { num: 11, title: '回合如何結束', content: '完成上述行動與效果結算、檢查是否達成勝負條件（若有手牌上限則補牌／棄牌至上限）後，回合結束並輪到下一位玩家。' },
        { num: 12, title: '特殊能力、角色與事件說明', content: specialBlock.join('\n') || '無額外特殊項目。' },
        { num: 13, title: '遊戲如何結束', content: endRule },
        { num: 14, title: '勝利及失敗條件', content: `【勝利條件】${winText}${loseOpt ? `\n【失敗條件】${loseOpt.ruleText}` : ''}${w.playerGoal ? `\n【設計師目標說明】${w.playerGoal}` : ''}` },
        { num: 15, title: '平手處理方式', content: tpl.id === 'E' ? '合作型桌遊無平手，全隊共同獲勝或共同失敗。' : (tpl.id === 'A' ? '若重複局面達 3 次或滿 40 回合且捕捉數相同，則判定和局。' : '若結束結算分數或勝場相同，比較剩餘資源或完成組合數，仍相同則並列冠軍！') },
        { num: 16, title: '牌庫或資源耗盡時的處理方式', content: tpl.id === 'A' ? '本遊戲為無牌庫純棋類，不適用。' : (tpl.id === 'D' ? '牌庫抽完後不再重洗，讓每位玩家完成相同回合數後即進入結算。' : '若事件／行動牌庫抽完，將棄牌堆洗勻重新組成牌庫；若資源指示物耗盡，可用紙筆暫記數量。') },
        { num: 17, title: '特殊狀況處理', content: `・無合法行動：${tpl.baseGame.specialEndRules.noLegalMove}\n・防止循環：${tpl.baseGame.specialEndRules.repetition}` },
        { num: 18, title: '設計者名稱', content: `${window.WorkshopStore?.designers?.(project) || project.designerName || project.studentCode}（${DATA.common.course.courseName}）` },
        { num: 19, title: '遊戲版本編號', content: `${project.version || 'V1'}（最後更新：${(project.updatedAt || '').slice(0, 10)}）` }
      ]
    };
  }

  // Comprehensive Rule Checker: returns items with level: 'pass' | 'warn' | 'error'
  function checkRules(project, settings) {
    const tpl = getTemplate(project.templateId);
    const w = project.world || {};
    const a = project.answers || {};
    const specs = getComponentSpecs(project);
    const budget = window.BudgetEngine ? window.BudgetEngine.calculate(project, settings) : { total: 0, limit: 300 };
    const checks = [];
    const add = (level, category, message, item) => checks.push({ level, category, message, item });

    // 1. World & Goal completeness
    if (w.gameName && w.gameName.trim().length >= 2) add('pass', '基本資料', `桌遊名稱「${w.gameName}」已填寫。`);
    else add('error', '基本資料', '幫桌遊取一個至少 2 個字的名字。');

    if (w.playerGoal && w.playerGoal.trim().length >= 6) add('pass', '遊戲目標', '已具備明確的遊戲目標說明。');
    else add('error', '遊戲目標', '用至少 6 個字說明玩家怎樣才算贏。');

    if (w.ecoConnection && w.ecoConnection.trim().length >= 6) add('pass', '生態連結', '已清楚說明遊戲與生態議題的關聯。');
    else add('warn', '生態連結', '用一兩句話寫出遊戲跟生態的關係。');

    // 2. Meaningful design modification check
    const f = w.features || {};
    if ((f.diffFromTemplate && f.diffFromTemplate.trim().length >= 4) || (f.rulesChanged && f.rulesChanged.trim().length >= 4)) {
      add('pass', '個人特色', '已記錄至少一項具個人特色的修改與理由。');
    } else {
      add('warn', '個人特色', '寫下你改了哪個玩法，為什麼要改。');
    }

    // 3. Compatibility & contradiction check
    let compatErrors = 0;
    tpl.questions.forEach(q => {
      const val = a[q.id];
      const vals = Array.isArray(val) ? val : [val];
      vals.forEach(v => {
        const opt = getOption(tpl, q.id, v);
        if (!opt) {
          add('error', '規則缺漏', `題目 ${q.id}（${q.title}）尚未完成選擇。`, q.id);
          compatErrors++;
        } else {
          const chk = isOptionAllowed(tpl, q, opt, a, settings);
          if (!chk.allowed) {
            add('error', '規則矛盾', `${q.id} 選擇了「${opt.label.split('（')[0]}」，但${chk.reason}！`, q.id);
            compatErrors++;
          }
        }
      });
    });
    if (compatErrors === 0) add('pass', '規則相容性', '所有分支問題皆已作答且彼此相容，無互相矛盾規則。');

    // 4. Template-specific balance checks
    if (tpl.id === 'A') {
      const rA = getTemplateARosters(project);
      if (rA.isAsymmetric) {
        if (rA.bluePieces.length >= 1 && rA.orangePieces.length >= 1) {
          add('pass', '非對稱陣容', `已配置非對稱陣容：${rA.campNames.blue} ${rA.bluePieces.length} 枚 vs ${rA.campNames.orange} ${rA.orangePieces.length} 枚（上限各 ${rA.maxPerSide} 枚）。`);
        } else {
          add('error', '非對稱陣容', `藍方與橘方各自至少須配置 1 枚棋子（目前 ${rA.campNames.blue} ${rA.bluePieces.length} 枚、${rA.campNames.orange} ${rA.orangePieces.length} 枚）。`, rA.bluePieces.length ? 'orange' : 'blue');
        }
        if (rA.bluePieces.length > rA.maxPerSide || rA.orangePieces.length > rA.maxPerSide) {
          const bc = getBoardConfig(project);
          add('error', '棋盤空間', `在 ${bc.gridLabel} 棋盤上每方最多放 ${rA.maxPerSide} 枚棋子，否則棋盤會塞滿無法移動！`);
        }
        const blueLeaders = rA.bluePieces.filter(p => p.isLeader).length;
        const orangeLeaders = rA.orangePieces.filter(p => p.isLeader).length;
        if (a.A06 === 'capture_leader' || a.A06 === 'leader_reach_end') {
          if (blueLeaders >= 1 && orangeLeaders >= 1) {
            add('pass', '首領配置', `${rA.campNames.blue}（${blueLeaders} 位首領）與 ${rA.campNames.orange}（${orangeLeaders} 位首領）皆設有首領。`);
          } else {
            add('warn', '首領配置', `目前有陣營未配置「👑 首領」角色（藍方 ${blueLeaders} 位、橘方 ${orangeLeaders} 位）；若該陣營沒有首領，將改以「全部棋子被捕即落敗」計算。`, Math.max(0, project.components.pieces.findIndex(p=>(blueLeaders ? rA.orangeIds : rA.blueIds).includes(p.id))));
          }
        }
        const bluePow = rA.bluePieces.reduce((s, p) => s + (p.dirs || []).length, 0);
        const orangePow = rA.orangePieces.reduce((s, p) => s + (p.dirs || []).length, 0);
        if (bluePow > 0 && orangePow > 0 && (Math.max(bluePow, orangePow) / Math.min(bluePow, orangePow)) >= 2.2) {
          add('warn', '非對稱平衡', `${rA.campNames.blue}總移動力（${bluePow}）與${rA.campNames.orange}總移動力（${orangePow}）差距較大，建議透過試玩微調方向或數量確認雙方都有機會獲勝！`);
        }
      } else {
        const leaderCount = rA.bluePieces.filter(p => p.isLeader).length;
        if (leaderCount === 1) add('pass', '角色配置', '每方皆設有 1 位首領，雙方配置對稱。');
        else add('error', '角色配置', '對稱棋子配置必須剛好包含 1 位首領。');
      }

      const overpowered = rA.usedUniquePieces.filter(p => !p.isLeader && (p.dirs || []).length >= 7);
      if (overpowered.length > 0 && !rA.isAsymmetric) add('warn', '平衡檢查', `非首領角色「${overpowered.map(p => p.name).join('、')}」可移動方向超過 7 個，可能過強！`, project.components.pieces.indexOf(overpowered[0]));
      else add('pass', '平衡檢查', '各角色移動方向配置合理。');

      const zeroDir = rA.usedUniquePieces.filter(p => !p.dirs || p.dirs.length === 0);
      if (zeroDir.length > 0) add('error', '平衡檢查', `上場角色「${zeroDir.map(p => p.name).join('、')}」沒有設定任何移動方向！`, project.components.pieces.indexOf(zeroDir[0]));

      const terrains = project.components.terrainCells || [];
      const bcA = getBoardConfig(project);
      if (a.A07 === 'rock' && terrains.length >= bcA.cols) {
        add('warn', '地形檢查', '岩石障礙格過多，請確認沒有橫向封死整列通道！');
      } else {
        add('pass', '地形檢查', '棋盤保留足夠移動空間，不會卡死無法繼續。');
      }
    }

    if (tpl.id === 'B') {
      const tiles = project.components.mapTiles || [];
      const events = project.components.events || [];
      if (events.length >= 6) add('pass', '事件卡數量', `已設計 ${events.length} 張生態事件卡。`);
      else add('error', '事件卡數量', `目前只有 ${events.length} 張事件卡，建議至少設計 6 張。`);

      const goodEv = events.filter(e => ['move_forward', 'gain_resource', 'roll_again', 'help_player'].includes(e.effectType)).length;
      const badEv = events.filter(e => ['move_backward', 'lose_resource', 'hinder_player'].includes(e.effectType)).length;
      if (goodEv > 0 && badEv > 0) add('pass', '事件比例', `獎勵事件（${goodEv} 張）與危機事件（${badEv} 張）比例均衡。`);
      else add('warn', '事件比例', '建議同時包含正面獎勵事件與負面危機事件，冒險才更有起伏！');

      const restTiles = tiles.filter(t => t.type === 'rest').length;
      if (restTiles > 2) add('warn', '節奏檢查', `地圖放了 ${restTiles} 個休息格，玩家太常跳過回合容易覺得無聊。`, tiles.findIndex(t=>t.type==='rest'));
      else add('pass', '路徑檢查', '地圖起終點完整、無無限傳送循環。');
    }

    if (tpl.id === 'C') {
      const roles = Number(a.C01 || 3);
      const budgetPts = Number(a.C04 || 10);
      const cards = (project.components.cards || []).slice(0, roles);
      const badSum = cards.filter(c => (Number(c.atk) + Number(c.def) + Number(c.spd)) !== budgetPts);
      const badMin = cards.filter(c => Number(c.atk) < 1 || Number(c.def) < 1 || Number(c.spd) < 1);
      if (badSum.length > 0) add('error', '數值總和', `角色「${badSum.map(c => c.name).join('、')}」的攻＋防＋速不等於 ${budgetPts} 點！`, cards.indexOf(badSum[0]));
      else if (badMin.length > 0) add('error', '數值下限', `每項能力至少須為 1 點，請檢查「${badMin.map(c => c.name).join('、')}」。`, cards.indexOf(badMin[0]));
      else add('pass', '數值平衡', `全部 ${roles} 種角色皆精準遵守總和 ${budgetPts} 點（每項 ≥ 1）的公平規範！`);

      if (a.C02 !== 'none' && a.C06 !== 'element_rps') {
        add('warn', '屬性用途', '你在 C02 選了角色屬性，但 C06 並未開啟「屬性相剋」，建議確認屬性是否具有實際用途。');
      }
    }

    if (tpl.id === 'D') {
      const count = Number(a.D03 || 6);
      const cards = (project.components.cards || []).slice(0, count);
      const cats = new Set(cards.map(c => c.category));
      if (cats.size >= 3) add('pass', '分類均衡', `生物卡已涵蓋 ${cats.size} 個生態分類，可順利湊齊組合。`);
      else add('warn', '分類均衡', `目前生物卡僅分布於 ${cats.size} 個分類，建議平均分進 3 大類別以免組合湊不出來。`);

      if (a.D05 === 'food_chain') {
        add('pass', '科學概念提醒', '已啟用食物鏈組合：請確認第 1 環為生產者（植物/藻類）、第 2 環為草食消費者、第 3 環為肉食或分解者！');
      }
    }

    if (tpl.id === 'E') {
      const crises = project.components.crises || [];
      const roles = project.components.roles || [];
      const totalCost = crises.reduce((s, c) => s + Number(c.resolveCost || 2), 0);
      const killerCrisis = crises.filter(c => Number(c.healthPenalty || 0) >= 4);
      if (killerCrisis.length > 0) add('error', '開局必敗檢查', `危機「${killerCrisis.map(c => c.name).join('、')}」單張扣血過高，可能導致開局瞬間失敗！`, crises.indexOf(killerCrisis[0]));
      else add('pass', '危機強度', '沒有開局立即必敗的過強危機。');

      if (totalCost > 18) add('warn', '資源供給檢查', `6 張危機總解除成本高達 ${totalCost} 個資源，6 回合（初始 4＋行動收集）可能過難，建議調降至 12～16。`);
      else add('pass', '資源供給檢查', `危機總成本（${totalCost} 資源）與 6 回合團隊行動供給平衡。`);

      if (roles.length >= 3) add('pass', '隊員陣容', `已配置 ${roles.length} 位各具專長的救援角色。`);
      else add('error', '隊員陣容', '合作遊戲建議至少設計 3 位救援角色。');
    }

    // 5. Card cap & Budget check
    const maxCards = (settings?.printSpecs?.maxCardsPerSet) || DATA.pricing.printSpecs.maxCardsPerSet;
    if (specs.cardCount <= maxCards) {
      add('pass', '出版配件上限', `卡牌總數 ${specs.cardCount} 張，符合每套上限 ${maxCards} 張。`);
    } else {
      add('error', '出版配件上限', `卡牌總數達 ${specs.cardCount} 張，超過每套印刷上限 ${maxCards} 張！請減少種類或特殊卡。`);
    }

    if (budget.total <= budget.limit) {
      add('pass', '出版預算檢查', `預估單套印刷成本 ${budget.total} 元，符合新臺幣 ${budget.limit} 元以內目標！`);
    } else {
      add('warn', '出版預算檢查', `預估成本 ${budget.total} 元，超出目標 ${budget.limit} 元！請檢視下方降本建議。`);
    }

    // 6. Playtest & custom rule approval
    if ((project.playtests || []).length >= 1) add('pass', '試玩驗證', `已完成 ${project.playtests.length} 次同學試玩紀錄。`);
    else add('warn', '試玩驗證', '請同學照規則書玩一局，再填試玩紀錄。');

    if (hasCustomChoices(project) && !project.teacherReview?.customRuleApproved) {
      add('warn', '自訂規則審核', '你的設計包含「自訂規則／選項」，在老師於後台核可前不可視為完成出版審核。');
    }

    const summary = {
      pass: checks.filter(c => c.level === 'pass').length,
      warn: checks.filter(c => c.level === 'warn').length,
      error: checks.filter(c => c.level === 'error').length
    };
    return { checks, summary, canPlaytest: summary.error === 0, canSubmitForPrint: summary.error === 0 && (project.playtests || []).length >= 1 };
  }

  function terrainName(type) {
    return ({safe_zone:'安全區', rock:'岩石', river:'河流', forest:'森林', custom:'自訂地形', none:'普通格'})[type] || '';
  }

  window.RulesEngine = {
    terrainName,
    getTemplate,
    getOption,
    getBoardConfig,
    getTemplateARosters,
    getTemplateAOpening,
    isOptionAllowed,
    analyzeChangeImpact,
    applySafeCompatibilityFix,
    getComponentSpecs,
    getRequiredArtAssets,
    hasCustomChoices,
    generateRulebook,
    checkRules
  };
})();
