'use strict';
/**
 * budget-engine.js
 * - 依據學生實際配件數量與教師後台單價，即時試算單套印刷成本
 * - 超過 300 元自動提出具體降本建議
 * - 全班配件需求統計與 CSV 匯出（供教師採買與廠商詢價）
 */
(function () {
  const DATA = window.WORKSHOP_DATA;

  function calculate(project, settings) {
    const cfg = settings || window.WorkshopStore.loadTeacherSettings();
    const u = cfg.unitPrices || DATA.pricing.unitPrices;
    const limit = Number(cfg.studentTargetBudget || 300);
    const classSize = Math.max(1, Number(cfg.classSize || 14));
    const specs = window.RulesEngine.getComponentSpecs(project);
    const po = project.printOptions || {};

    const items = [];
    // 1. Cards
    if (specs.cardCount > 0) {
      const perCard = po.cardDoubleSided !== false ? Number(u.cardDoubleSidedPerCard) : Number(u.cardSingleSidedPerCard);
      const cardCost = Math.round(specs.cardCount * perCard);
      items.push({ key: 'cards', name: `${specs.cardCount} 張${po.cardDoubleSided !== false ? '雙面' : '單面'}彩色厚紙卡牌（63×88 mm）`, cost: cardCost });

      const cutCost = po.cornerRounding ? Number(u.cardCuttingAndCornerBase) : Number(u.cardCuttingNoCornerBase);
      items.push({ key: 'cutting', name: po.cornerRounding ? '卡牌裁切及導圓角加工' : '卡牌裁切加工（無圓角）', cost: cutCost });
    }

    // 2. Board
    const bc = window.RulesEngine.getBoardConfig(project);
    const bSize = specs.boardNeeded ? bc.printSheetTier : 'NONE';
    if (bSize === 'A3') {
      const lbl = bc.boardSizeMode === 'CUSTOM' ? `棋盤／地圖：${bc.sizeLabel}` : 'A3 棋盤／冒險地圖（厚紙輸出）';
      items.push({ key: 'board', name: lbl, cost: Number(u.boardA3) });
    } else if (bSize === 'A4') {
      const lbl = bc.boardSizeMode === 'CUSTOM' ? `棋盤／地圖：${bc.sizeLabel}` : 'A4 棋盤／任務紀錄板（厚紙輸出）';
      items.push({ key: 'board', name: lbl, cost: Number(u.boardA4) });
    }

    // 3. Tokens / Generic components
    if (specs.needsPaperTokens || po.usePaperTokens) {
      items.push({ key: 'paperTokens', name: '厚紙棋片／立牌印製', cost: Number(u.tokenSheetPaper) });
    }
    const genericNeeded = specs.needsDice > 0 || specs.needsMeeples > 0 || specs.needsCubes > 0;
    if (genericNeeded) {
      const estPack = Math.min(
        Number(u.genericComponentsPack),
        Math.round(specs.needsDice * Number(u.dicePerUnit) + specs.needsMeeples * Number(u.meeplePerUnit) + specs.needsCubes * Number(u.cubeTokenPerUnit))
      );
      items.push({ key: 'generic', name: `公版零配件（骰${specs.needsDice}/米寶${specs.needsMeeples}/方塊${specs.needsCubes}）`, cost: Math.max(10, estPack) });
    }

    // 4. Rulebook, box, cover, reserve
    items.push({ key: 'rulebook', name: '遊戲規則書（A4 折頁）', cost: Number(u.rulebookA4) });
    items.push({ key: 'box', name: '公版紙盒', cost: Number(u.genericBox) });
    items.push({ key: 'cover', name: '客製化盒面封面貼紙', cost: Number(u.coverSticker) });
    items.push({ key: 'misc', name: '其他加工及預備費用', cost: Number(u.miscAndReserve) });

    // Shared amortized costs
    const sharedPerStudent = Math.round((Number(u.sharedSetupFee || 0) + Number(u.sharedShippingFee || 0)) / classSize);
    if (sharedPerStudent > 0) {
      items.push({ key: 'shared', name: `共同開機費與運費分攤（÷${classSize}人）`, cost: sharedPerStudent });
    }

    const subtotal = items.reduce((s, x) => s + x.cost, 0);
    const tax = Math.round(subtotal * (Number(u.taxRatePercent || 0) / 100));
    if (tax > 0) items.push({ key: 'tax', name: `營業稅預估（${u.taxRatePercent}%）`, cost: tax });
    const total = subtotal + tax;

    const suggestions = [];
    if (total > limit) {
      if (bSize === 'A3') suggestions.push(`將 A3 棋盤改為 A4 尺寸（可省約 ${Number(u.boardA3) - Number(u.boardA4)} 元）`);
      if (po.cornerRounding && specs.cardCount > 0) suggestions.push(`取消卡牌導圓角加工，改為直角裁切（可省約 ${Number(u.cardCuttingAndCornerBase) - Number(u.cardCuttingNoCornerBase)} 元）`);
      if (po.cardDoubleSided !== false && specs.cardCount > 0) suggestions.push('評估改採單面彩色卡牌並搭配現成不透明卡套');
      if (specs.cardCount > 18) suggestions.push('適度精簡卡牌總張數（例如從 27 張調整為 18–24 張）');
      suggestions.push('棋子改用厚紙棋片、確認皆採公版紙盒與共用卡背以降低成本');
    }

    return {
      items,
      total,
      limit,
      overBudget: total > limit,
      remaining: limit - total,
      suggestions,
      specs,
      boardSize: bSize,
      disclaimer: DATA.pricing.disclaimer
    };
  }

  function summarizeClass(projects, settings, classFilter) {
    const cfg = settings || window.WorkshopStore.loadTeacherSettings();
    const studentProjects = projects.filter(p => !p.isDemo);
    let list = studentProjects.length > 0 ? studentProjects : projects;
    const isUsingDemoFallback = studentProjects.length === 0;
    if (classFilter && classFilter !== 'ALL') {
      if (classFilter === 'DEMO') list = projects.filter(p => p.isDemo);
      else list = studentProjects.filter(p => (p.className || '生態選修A班') === classFilter);
    }

    const stats = {
      count: list.length,
      isUsingDemoFallback: isUsingDemoFallback && (!classFilter || classFilter === 'ALL'),
      byTemplate: { A: 0, B: 0, C: 0, D: 0, E: 0 },
      totalCards: 0,
      boardsA3: 0,
      boardsA4: 0,
      totalPieces: 0,
      tokenSheetsA4: 0,
      totalDice: 0,
      totalMeeples: 0,
      totalCubes: 0,
      totalBoxes: list.length,
      totalCovers: list.length,
      totalRulebooks: list.length,
      totalCost: 0,
      classBudgetLimit: Number(cfg.studentTargetBudget || 300) * Number(cfg.classSize || 14),
      approvedCount: 0,
      rows: []
    };

    list.forEach(p => {
      const b = calculate(p, cfg);
      stats.byTemplate[p.templateId] = (stats.byTemplate[p.templateId] || 0) + 1;
      stats.totalCards += b.specs.cardCount;
      if (b.boardSize === 'A3') stats.boardsA3++;
      if (b.boardSize === 'A4') stats.boardsA4++;
      const pieces = Number(b.specs.piecesCount || 0);
      stats.totalPieces += pieces;
      if (pieces > 0) stats.tokenSheetsA4 += Math.ceil(pieces / 16);
      stats.totalDice += b.specs.needsDice;
      stats.totalMeeples += b.specs.needsMeeples;
      stats.totalCubes += b.specs.needsCubes;
      stats.totalCost += b.total;
      if (p.status === 'approved' || p.teacherReview?.status === 'approved') stats.approvedCount++;
      stats.rows.push({
        className: p.className || (p.isDemo ? '示範作品' : '未分班'),
        studentCode: p.studentCode,
        designerName: window.WorkshopStore?.designers?.(p) || p.designerName || p.studentCode,
        gameName: p.world?.gameName || '未命名',
        templateId: p.templateId,
        version: p.version || 'V1',
        status: p.teacherReview?.status || p.status || 'draft',
        cards: b.specs.cardCount,
        board: b.boardSize === 'NONE' ? 'NONE' : (window.RulesEngine.getBoardConfig(p).boardSizeMode === 'CUSTOM' ? `${window.RulesEngine.getBoardConfig(p).widthCm}×${window.RulesEngine.getBoardConfig(p).heightCm}cm(${b.boardSize})` : b.boardSize),
        pieces,
        dice: b.specs.needsDice,
        meeples: b.specs.needsMeeples,
        cubes: b.specs.needsCubes,
        box: 1,
        cost: b.total
      });
    });
    return stats;
  }

  function exportClassCsv(projects, settings, classFilter) {
    const stats = summarizeClass(projects, settings, classFilter);
    const header = ['班別', '學生代號', '設計師姓名', '桌遊名稱', '模板', '版本', '審核狀態', '卡牌張數', '棋盤尺寸', '動物棋片(枚)', '六面骰(顆)', '米寶(個)', '資源方塊(個)', '公版紙盒(個)', '預估單套費用(TWD)'];
    const lines = [header.join(',')];
    stats.rows.forEach(r => {
      lines.push([
        r.className, r.studentCode, r.designerName, r.gameName, `模板${r.templateId}`, r.version, r.status,
        r.cards, r.board, r.pieces, r.dice, r.meeples, r.cubes, r.box, r.cost
      ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    });
    lines.push(['合計', '', `${stats.count}套`, '', '', '', `已核准${stats.approvedCount}`, stats.totalCards, `A3:${stats.boardsA3}/A4:${stats.boardsA4}`, stats.totalPieces, stats.totalDice, stats.totalMeeples, stats.totalCubes, stats.totalBoxes, stats.totalCost].join(','));
    return '\uFEFF' + lines.join('\n');
  }

  window.BudgetEngine = {
    calculate,
    summarizeClass,
    exportClassCsv
  };
})();
