'use strict';
/**
 * playtest-engine.js
 * 五種模板的「動態可遊玩試玩引擎」（含輕量級遊戲動畫特效）：
 * - 模板 A（動物大對決）：棋子彈跳落子、捕捉震動爆發、抵達對岸金光進化
 * - 模板 B（生態冒險島）：六面骰真實翻滾動畫（或移動卡翻牌）、米寶跳躍落格、事件卡 3D 翻牌
 * - 模板 C（動物戰鬥卡）：雙卡飛入對戰擂台同時翻開、勝方金光放大、敗方受擊抖動
 * - 模板 D（生態收藏家）：入手牌滑入彈跳、市場補牌動效、組合得分慶祝光效
 * - 模板 E（生態救援隊）：新回合危機卡警示降臨、生態健康紅/綠閃動、化解危機慶祝與資源彈跳
 */
(function () {
  const DIR_DELTAS = {
    NW: [-1, -1], N: [-1, 0], NE: [-1, 1],
    W: [0, -1], E: [0, 1],
    SW: [1, -1], S: [1, 0], SE: [1, 1],
    N2: [-2, 0], S2: [2, 0], W2: [0, -2], E2: [0, 2],
    JUMP_L1: [-2, -1], JUMP_L2: [-2, 1], JUMP_L3: [2, -1], JUMP_L4: [2, 1]
  };
  const DIR_SYMS = {
    NW: '↖', N: '↑', NE: '↗', W: '←', E: '→', SW: '↙', S: '↓', SE: '↘',
    N2: '↑↑', S2: '↓↓', W2: '←←', E2: '→→'
  };
  const FLIP_DIR_MAP = {
    NW: 'SE', N: 'S', NE: 'SW', W: 'E', E: 'W', SW: 'NE', S: 'N', SE: 'NW',
    N2: 'S2', S2: 'N2', W2: 'E2', E2: 'W2'
  };
  const DIE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

  function renderPieceDirDotsHtml(dirs, flipForTopPlayer) {
    const active = dirs || [];
    const baseDirs = ['NW', 'N', 'NE', 'W', 'E', 'SW', 'S', 'SE'];
    const mapped = new Set();
    const twoStepOn = new Set();
    active.forEach(d => {
      const eff = flipForTopPlayer ? (FLIP_DIR_MAP[d] || d) : d;
      if (eff === 'N2') { mapped.add('N'); twoStepOn.add('N'); }
      else if (eff === 'S2') { mapped.add('S'); twoStepOn.add('S'); }
      else if (eff === 'W2') { mapped.add('W'); twoStepOn.add('W'); }
      else if (eff === 'E2') { mapped.add('E'); twoStepOn.add('E'); }
      else if (baseDirs.includes(eff)) mapped.add(eff);
    });
    return baseDirs.filter(d => mapped.has(d)).map(d => {
      const is2 = twoStepOn.has(d);
      const sym = is2 ? (DIR_SYMS[d + '2'] || DIR_SYMS[d]) : DIR_SYMS[d];
      return `<span class="piece-dir-dot d-${d} ${is2 ? 'is-2step' : ''}" aria-hidden="true">${sym}</span>`;
    }).join('');
  }

  function renderMiniDirGridHtml(dirs) {
    const set = new Set(dirs || []);
    const cells = ['NW', 'N', 'NE', 'W', 'C', 'E', 'SW', 'S', 'SE'];
    return `<div class="mini-dir-grid">${cells.map(k => {
      if (k === 'C') return '<span class="mini-dir-cell mid">★</span>';
      const has2 = set.has(k + '2');
      const has1 = set.has(k);
      if (has2) return `<span class="mini-dir-cell on-2step" title="可走2格">${DIR_SYMS[k]}2</span>`;
      if (has1) return `<span class="mini-dir-cell on">${DIR_SYMS[k]}</span>`;
      return '<span class="mini-dir-cell">·</span>';
    }).join('')}</div>`;
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function detectUnsupported(project) {
    const notes = [];
    const a = project.answers || {};
    const tpl = window.RulesEngine.getTemplate(project.templateId);
    Object.entries(a).forEach(([k, v]) => {
      const q = tpl.questions.find(x => x.id === k);
      const vals = Array.isArray(v) ? v : [v];
      vals.forEach(item => {
        const opt = q && q.options.find(o => o.value === item);
        if (opt && opt.isCustom) {
          notes.push(`題目 ${k} 包含「自訂規則」，網頁試玩無法自動判讀文字效果，請於紙本原型試玩時由雙方口頭執行。`);
        }
      });
    });
    if (project.templateId === 'A' && a.A04 === 'once_special_move') {
      notes.push('A04「每場一次特殊移動」請於紙本原型試玩測試，本網頁模擬器以標準移動為主。');
    }
    if (project.templateId === 'B' && a.B01 === 'branching') {
      notes.push('B01「分岔路線」在網頁試玩中以線性格序模擬，實體岔路體驗請使用紙本原型！');
    }
    return notes;
  }

  // ========================================================
  // TEMPLATE A: 動物大對決 (Move land, Capture burst, Evolve glow)
  // ========================================================
  function startA(project) {
    const a = project.answers || {};
    const bc = window.RulesEngine.getBoardConfig(project);
    const cols = bc.cols, rows = bc.rows;
    const rA = window.RulesEngine.getTemplateARosters(project);
    const board = Array.from({ length: rows }, () => Array(cols).fill(null));
    const terrains = {};
    (project.components.terrainCells || []).forEach(tc => {
      if (tc.r < rows && tc.c < cols) terrains[`${tc.r},${tc.c}`] = tc.type;
    });

    const mid = Math.floor(cols / 2);
    const buildSlotsForRows = (rowOrder) => {
      const slots = [];
      rowOrder.forEach(r => {
        if (r < 0 || r >= rows) return;
        slots.push([r, mid]);
        for (let dc = 1; dc < cols; dc++) {
          if (mid - dc >= 0) slots.push([r, mid - dc]);
          if (mid + dc < cols) slots.push([r, mid + dc]);
        }
      });
      return slots;
    };

    // Blue occupies bottom half rows; Orange occupies top half rows — zero overlap for any 3x3..8x8!
    const halfRows = Math.max(1, Math.floor(rows / 2));
    const blueRowOrder = [];
    const orangeRowOrder = [];
    for (let i = 0; i < halfRows; i++) {
      blueRowOrder.push(rows - 1 - i);
      orangeRowOrder.push(i);
    }
    const blueSlots = buildSlotsForRows(blueRowOrder);
    const orangeSlots = buildSlotsForRows(orangeRowOrder);

    // Put leaders first so leaders always land on the center backline!
    const orderSide = (pieces) => {
      const leaders = pieces.filter(p => p.isLeader);
      const others = pieces.filter(p => !p.isLeader);
      return [...leaders, ...others];
    };
    const blueLineup = orderSide(rA.bluePieces);
    const orangeLineup = orderSide(rA.orangePieces);

    blueLineup.forEach((def, idx) => {
      if (!blueSlots[idx]) return;
      const [br, bc] = blueSlots[idx];
      board[br][bc] = { owner: 0, defId: def.id, name: def.name, isLeader: !!def.isLeader, dirs: (def.dirs || ['N']).slice(), evolved: false };
    });
    orangeLineup.forEach((def, idx) => {
      if (!orangeSlots[idx]) return;
      const [or, oc] = orangeSlots[idx];
      board[or][oc] = { owner: 1, defId: def.id, name: def.name, isLeader: !!def.isLeader, dirs: (def.dirs || ['N']).slice(), evolved: false };
    });

    const summarizeUnique = (arr) => {
      const map = new Map();
      arr.forEach(d => {
        if (!map.has(d.id)) map.set(d.id, { id: d.id, name: d.name, roleType: d.roleType || '', isLeader: !!d.isLeader, dirs: (d.dirs || ['N']).slice(), count: 1 });
        else map.get(d.id).count++;
      });
      return Array.from(map.values());
    };

    return {
      tpl: 'A', cols, rows, board, terrains,
      isAsymmetric: rA.isAsymmetric,
      campNames: rA.campNames,
      blueDefs: summarizeUnique(blueLineup),
      orangeDefs: summarizeUnique(orangeLineup),
      defs: summarizeUnique(rA.usedUniquePieces),
      turn: 0, selected: null, turnCount: 1,
      captured: [0, 0],
      leaderAtEndTurn: [false, false],
      winner: null,
      fx: null, // { r, c, kind: 'move'|'capture'|'evolve', banner }
      log: [`對戰開始！${rA.campNames.blue}（下方，${blueLineup.length} 枚）先攻 vs ${rA.campNames.orange}（上方，${orangeLineup.length} 枚），棋子邊緣箭頭代表移動方向！`],
      rules: a,
      unsupported: detectUnsupported(project)
    };
  }

  function getLegalMovesA(st, r, c) {
    const p = st.board[r][c];
    if (!p || p.owner !== st.turn) return [];
    const dirs = p.evolved ? ['NW', 'N', 'NE', 'W', 'E', 'S'] : p.dirs;
    const moves = [];
    const flip = p.owner === 1 ? -1 : 1;
    const surroundMode = st.rules.A05 === 'surround_two';

    dirs.forEach(d => {
      const delta = DIR_DELTAS[d];
      if (!delta) return;
      const dr = delta[0] * flip;
      const dc = delta[1] * flip;
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= st.rows || nc < 0 || nc >= st.cols) return;
      const tType = st.terrains[`${nr},${nc}`];
      if (tType === 'rock' && !d.startsWith('JUMP')) return;
      if (Math.abs(dr) === 2 && dc === 0 && st.board[r + Math.sign(dr)][c]) return;
      if (Math.abs(dc) === 2 && dr === 0 && st.board[r][c + Math.sign(dc)]) return;
      const target = st.board[nr][nc];
      if (target) {
        if (target.owner === p.owner) return;
        if (surroundMode) return;
        if (tType === 'safe_zone' && !target.isLeader) return;
        if (tType === 'forest' && !target.isLeader && dr !== 0 && dc !== 0) return;
      }
      moves.push([nr, nc]);
    });
    return moves;
  }

  function actA(st, r, c) {
    if (st.winner !== null) return;
    const cell = st.board[r][c];
    if (st.selected) {
      const [sr, sc] = st.selected;
      const legals = getLegalMovesA(st, sr, sc);
      if (legals.some(([lr, lc]) => lr === r && lc === c)) {
        const mover = st.board[sr][sc];
        const target = st.board[r][c];
        st.board[r][c] = mover;
        st.board[sr][sc] = null;
        st.selected = null;
        const moverCamp = mover.owner === 0 ? (st.campNames?.blue || '藍方') : (st.campNames?.orange || '橘方');
        let msg = `${moverCamp}移動「${mover.name}」至 (${r + 1},${c + 1})。`;
        let fxKind = 'move';
        let fxBanner = `🐾 ${mover.name} 移動就位！`;

        if (target && target.owner !== mover.owner) {
          st.captured[mover.owner]++;
          msg += ` 捕捉了「${target.name}」！`;
          fxKind = 'capture';
          fxBanner = `💥 ${mover.name} 捕捉了「${target.name}」！`;
          // Count remaining opponent pieces & opponent leaders
          const opp = 1 - mover.owner;
          let oppRemain = 0, oppLeadersRemain = 0;
          for (let rr = 0; rr < st.rows; rr++) {
            for (let cc = 0; cc < st.cols; cc++) {
              const cp = st.board[rr][cc];
              if (cp && cp.owner === opp) {
                oppRemain++;
                if (cp.isLeader) oppLeadersRemain++;
              }
            }
          }
          if ((target.isLeader && oppLeadersRemain === 0) || oppRemain === 0) {
            st.winner = mover.owner;
            const winReason = target.isLeader ? '捕捉對方首領' : '清除對方全部棋子';
            st.fx = { r, c, kind: 'capture', banner: `🏆 ${winReason}！${moverCamp}獲勝！` };
            st.log.unshift(msg + ` 🎉 ${winReason}，${moverCamp}獲勝！`);
            return;
          }
        }

        if (st.rules.A05 === 'surround_two') {
          [[0, 1], [0, -1], [1, 0], [-1, 0]].forEach(([dr, dc]) => {
            const er = r + dr, ec = c + dc;
            const fr = r + dr * 2, fc = c + dc * 2;
            if (fr >= 0 && fr < st.rows && fc >= 0 && fc < st.cols) {
              const midP = st.board[er][ec];
              const farP = st.board[fr][fc];
              if (midP && midP.owner !== mover.owner && farP && farP.owner === mover.owner) {
                st.board[er][ec] = null;
                st.captured[mover.owner]++;
                msg += ` 夾擊捕捉「${midP.name}」！`;
                fxKind = 'capture';
                fxBanner = `💥 夾擊包圍捕捉「${midP.name}」！`;
                if (midP.isLeader) st.winner = mover.owner;
              }
            }
          });
        }

        if (st.rules.A04 === 'evolve_far_row' && !mover.isLeader && !mover.evolved) {
          if ((mover.owner === 0 && r === 0) || (mover.owner === 1 && r === st.rows - 1)) {
            mover.evolved = true;
            msg += ` ✨「${mover.name}」抵達對岸進化了！`;
            fxKind = 'evolve';
            fxBanner = `✨「${mover.name}」抵達對岸進化升級！`;
          }
        }

        st.fx = { r, c, kind: fxKind, banner: fxBanner };

        if (st.rules.A06 === 'capture_count' && st.captured[mover.owner] >= 3) {
          st.winner = mover.owner;
          st.fx.banner = `🏆 累計捕捉 3 枚棋子，${mover.owner === 0 ? '藍方' : '橘方'}獲勝！`;
          st.log.unshift(msg + ` 🎉 累計捕捉 3 枚棋子，${mover.owner === 0 ? '藍方' : '橘方'}獲勝！`);
          return;
        }

        const nextTurn = 1 - st.turn;
        if (st.rules.A06 === 'leader_reach_end') {
          const oppGoalRow = nextTurn === 0 ? 0 : st.rows - 1;
          let oppLeaderStillAtEnd = false;
          for (let cc = 0; cc < st.cols; cc++) {
            const p = st.board[oppGoalRow][cc];
            if (p && p.owner === nextTurn && p.isLeader) oppLeaderStillAtEnd = true;
          }
          if (oppLeaderStillAtEnd && st.leaderAtEndTurn[nextTurn]) {
            st.winner = nextTurn;
            st.fx.banner = `🏆 ${nextTurn === 0 ? '藍方' : '橘方'}首領守住對岸獲勝！`;
            st.log.unshift(msg + ` 🎉 ${nextTurn === 0 ? '藍方' : '橘方'}首領成功守住對岸獲勝！`);
            return;
          }
          const myGoalRow = mover.owner === 0 ? 0 : st.rows - 1;
          st.leaderAtEndTurn[mover.owner] = mover.isLeader && r === myGoalRow;
        }

        st.turn = nextTurn;
        st.turnCount++;
        if (st.turnCount > 40) {
          st.winner = st.captured[0] > st.captured[1] ? 0 : (st.captured[1] > st.captured[0] ? 1 : -1);
          msg += ' 滿 40 回合結算！';
        }
        st.log.unshift(msg);
        return;
      }
    }
    st.fx = null;
    if (cell && cell.owner === st.turn) st.selected = [r, c];
    else st.selected = null;
  }

  // ========================================================
  // TEMPLATE B: 生態冒險島 (Animated Dice Roll + Pawn Hop + Event Card Flip)
  // ========================================================
  function startB(project) {
    const a = project.answers || {};
    const size = window.RulesEngine.getBoardConfig(project).mapTilesCount;
    const baseTiles = (project.components.mapTiles || []).slice(0, size);
    while (baseTiles.length < size) {
      baseTiles.push({ index: baseTiles.length + 1, type: 'normal', label: `生態格 ${baseTiles.length + 1}`, desc: '平安前進' });
    }
    if (a.B01 !== 'loop') baseTiles[baseTiles.length - 1].type = 'finish';
    return {
      tpl: 'B',
      tiles: baseTiles,
      eventsDeck: shuffle(project.components.events || []),
      discard: [],
      players: [
        { name: '探險家 1（藍）', pos: 0, res: 2, laps: 0, skip: false },
        { name: '探險家 2（橘）', pos: 0, res: 2, laps: 0, skip: false }
      ],
      turn: 0, round: 1, lastRoll: null, rolling: false, rollingFace: 0,
      lastLandedPos: null, lastEvent: null, fxBanner: '',
      winner: null, rules: a,
      log: ['冒險出發！兩位探險家站在起點，請按「擲骰前進」。'],
      unsupported: detectUnsupported(project)
    };
  }

  function finishMoveB(st, roll) {
    const p = st.players[st.turn];
    const opp = st.players[1 - st.turn];
    st.rolling = false;
    st.lastRoll = roll;
    let nextPos = p.pos + roll;
    const maxIdx = st.tiles.length - 1;
    let msg = `${p.name} ${st.rules.B03 === 'move_cards' ? '打出移動卡' : '擲出'} ${roll} 步，`;

    if (st.rules.B01 === 'loop') {
      if (nextPos >= st.tiles.length) {
        p.laps++; p.res++;
        msg += '繞島一圈獲得 1 資源，';
      }
      nextPos = nextPos % st.tiles.length;
    } else if (nextPos > maxIdx) {
      nextPos = maxIdx;
    }
    p.pos = nextPos;
    const tile = st.tiles[p.pos];
    msg += `停在第 ${tile.index} 格「${tile.label}」。`;
    st.fxBanner = `${p.name} 前進 ${roll} 步 → 抵達「${tile.label}」！`;

    if (p.pos === opp.pos && p.pos > 0) {
      if (st.rules.B06 === 'mutual_help') { p.res++; opp.res++; msg += ' 與夥伴相遇互助各 +1 資源！'; }
      if (st.rules.B06 === 'mutual_hinder' && opp.res > 0) { opp.res--; p.res++; msg += ' 踩到對手拿走 1 個資源！'; }
    }

    let extraTurn = false;
    st.lastEvent = null;
    if (tile.type === 'forward') { p.pos = Math.min(maxIdx, p.pos + 2); msg += ' 順風再前進 2 格！'; st.fxBanner = '💨 順風前進再加 2 格！'; }
    else if (tile.type === 'backward') { p.pos = Math.max(0, p.pos - 2); msg += ' 遇阻後退 2 格。'; st.fxBanner = '🌧️ 泥濘遇阻後退 2 格！'; }
    else if (tile.type === 'reward') { p.res += 2; msg += ' 獎勵格 +2 資源！'; st.fxBanner = '🌟 獎勵格！獲得 +2 資源！'; }
    else if (tile.type === 'resource') { p.res += 1; msg += ' 採集 +1 資源。'; st.fxBanner = '🌿 採集成功！+1 資源！'; }
    else if (tile.type === 'crisis') {
      if (p.res > 0) { p.res--; msg += ' 危機格消耗 1 資源化解。'; st.fxBanner = '⚠️ 遭遇危機，消耗 1 資源化解！'; }
      else { p.pos = Math.max(0, p.pos - 1); msg += ' 資源不足後退 1 格。'; st.fxBanner = '⚠️ 資源不足，後退 1 格！'; }
    } else if (tile.type === 'rest') { p.skip = true; msg += ' 休息觀察生態，下回合暫停一次。'; }
    else if (tile.type === 'event') {
      if (st.eventsDeck.length === 0) { st.eventsDeck = shuffle(st.discard); st.discard = []; }
      const ev = st.eventsDeck.pop();
      if (ev) {
        st.discard.push(ev);
        st.lastEvent = ev;
        msg += ` 抽到事件「${ev.name}」：${ev.effectText}`;
        st.fxBanner = `🎴 翻開事件卡「${ev.name}」！`;
        const v = Number(ev.effectValue || 1);
        if (ev.effectType === 'gain_resource') p.res += v;
        else if (ev.effectType === 'lose_resource') p.res = Math.max(0, p.res - v);
        else if (ev.effectType === 'move_forward') p.pos = Math.min(maxIdx, p.pos + v);
        else if (ev.effectType === 'move_backward') p.pos = Math.max(0, p.pos - v);
        else if (ev.effectType === 'roll_again') extraTurn = true;
        else if (ev.effectType === 'help_player') { p.res += v; opp.res += v; }
      }
    }
    st.lastLandedPos = p.pos;

    const winRule = st.rules.B07 || 'first_finish';
    if (winRule === 'first_finish' && p.pos >= maxIdx && st.rules.B01 !== 'loop') st.winner = st.turn;
    if (winRule === 'collect_resource' && p.res >= 8) st.winner = st.turn;
    if (winRule === 'finish_and_quest' && p.pos >= maxIdx && p.res >= 5) st.winner = st.turn;

    if (st.winner !== null) {
      st.fxBanner = `🏆 ${p.name} 達成目標獲勝！`;
      st.log.unshift(msg + ` 🎉 ${p.name} 達成目標獲勝！`);
      return;
    }

    if (!extraTurn) {
      st.turn = 1 - st.turn;
      if (st.turn === 0) st.round++;
      if ((winRule === 'highest_score' && st.round > 10) || st.round > 20) {
        const s0 = st.players[0].res + st.players[0].laps * 4 + (st.players[0].pos >= maxIdx ? 4 : 0);
        const s1 = st.players[1].res + st.players[1].laps * 4 + (st.players[1].pos >= maxIdx ? 4 : 0);
        st.winner = s0 > s1 ? 0 : (s1 > s0 ? 1 : -1);
        msg += ` 回合結束結算（${s0} vs ${s1} 分）！`;
      }
    } else {
      msg += ' ✨ 再動一次！';
    }
    st.log.unshift(msg);
  }

  function actB(st, rerender) {
    if (st.winner !== null || st.rolling) return;
    const p = st.players[st.turn];
    if (p.skip) {
      p.skip = false;
      st.lastEvent = null;
      st.fxBanner = `🏕️ ${p.name} 休息觀察生態一回合`;
      st.log.unshift(`${p.name} 本回合在休息格觀察生態，下回合恢復行動。`);
      st.turn = 1 - st.turn;
      if (st.turn === 0) st.round++;
      if (rerender) rerender();
      return;
    }

    const finalRoll = st.rules.B03 === 'move_cards' ? (1 + Math.floor(Math.random() * 4)) : (st.rules.B03 === 'fixed_ap' ? 3 : (1 + Math.floor(Math.random() * 6)));
    if (typeof rerender === 'function' && st.rules.B03 !== 'fixed_ap') {
      st.rolling = true;
      st.lastEvent = null;
      st.fxBanner = st.rules.B03 === 'move_cards' ? '🎴 正在抽出移動卡...' : '🎲 骰子滾動中...';
      let ticks = 0;
      const maxTicks = 5;
      const step = () => {
        st.rollingFace = Math.floor(Math.random() * (st.rules.B03 === 'move_cards' ? 4 : 6));
        rerender();
        ticks++;
        if (ticks < maxTicks) {
          setTimeout(step, 75);
        } else {
          finishMoveB(st, finalRoll);
          rerender();
        }
      };
      step();
    } else {
      finishMoveB(st, finalRoll);
    }
  }

  // ========================================================
  // TEMPLATE C: 動物戰鬥卡 (Dual Card Clash Arena + Win Pop / Hit Shake)
  // ========================================================
  function startC(project) {
    const a = project.answers || {};
    const tpl = window.RulesEngine.getTemplate('C');
    const cOpt = window.RulesEngine.getOption(tpl, 'C01', a.C01 || '3') || { roles: 3, copiesPerPlayer: 3 };
    const roleDefs = (project.components.cards || []).slice(0, cOpt.roles);
    const makeDeck = () => {
      const d = [];
      roleDefs.forEach(c => {
        for (let i = 0; i < cOpt.copiesPerPlayer; i++) d.push({ ...c });
      });
      return shuffle(d);
    };
    const d0 = makeDeck(), d1 = makeDeck();
    return {
      tpl: 'C', rules: a,
      decks: [d0, d1],
      hands: [d0.splice(0, 3), d1.splice(0, 3)],
      wins: [0, 0],
      hp: [10, 10],
      lastLost: [false, false],
      round: 1,
      lastBattle: null,
      winner: null,
      log: ['雙方各抽 3 張手牌！請玩家 A 點選要出戰的角色卡，看看雙卡在擂台上的精彩對決！'],
      unsupported: detectUnsupported(project)
    };
  }

  function attrBeats(a1, a2) {
    const pairs = [['水', '陸'], ['陸', '空'], ['空', '水'], ['肉食', '草食'], ['草食', '雜食'], ['雜食', '肉食'], ['海洋', '森林'], ['森林', '草原'], ['草原', '海洋']];
    return pairs.some(([x, y]) => x === a1 && y === a2);
  }

  function actC(st, cardIdx) {
    if (st.winner !== null) return;
    if (!st.hands[0][cardIdx] || st.hands[1].length === 0) return;
    const c0 = st.hands[0].splice(cardIdx, 1)[0];
    const bIdx = Math.floor(Math.random() * st.hands[1].length);
    const c1 = st.hands[1].splice(bIdx, 1)[0];

    let atk0 = Number(c0.atk), def0 = Number(c0.def), spd0 = Number(c0.spd);
    let atk1 = Number(c1.atk), def1 = Number(c1.def), spd1 = Number(c1.spd);
    const skills = Array.isArray(st.rules.C05) ? st.rules.C05 : [];
    const notes = [];

    if (st.rules.C06 === 'element_rps' && st.rules.C02 !== 'none') {
      if (attrBeats(c0.attr, c1.attr)) { atk0++; notes.push(`A屬性剋制(${c0.attr}>${c1.attr}) 攻+1`); }
      if (attrBeats(c1.attr, c0.attr)) { atk1++; notes.push(`B屬性剋制(${c1.attr}>${c0.attr}) 攻+1`); }
    }
    if (skills.includes('bonus_atk')) {
      if (spd0 > spd1) { atk0++; notes.push('A高速加攻+1'); }
      if (spd1 > spd0) { atk1++; notes.push('B高速加攻+1'); }
    }
    if (skills.includes('bonus_def')) {
      if (st.lastLost[0]) { def0 += 2; notes.push('A逆轉防禦+2'); }
      if (st.lastLost[1]) { def1 += 2; notes.push('B逆轉防禦+2'); }
    }

    let roundWin = -1;
    if (st.rules.C06 === 'hp_damage' && st.rules.C03 === 'with_hp') {
      const dmg0 = Math.max(1, atk0 - def1);
      const dmg1 = Math.max(1, atk1 - def0);
      if (spd0 >= spd1) {
        st.hp[1] = Math.max(0, st.hp[1] - dmg0);
        if (st.hp[1] > 0) st.hp[0] = Math.max(0, st.hp[0] - dmg1);
      } else {
        st.hp[0] = Math.max(0, st.hp[0] - dmg1);
        if (st.hp[0] > 0) st.hp[1] = Math.max(0, st.hp[1] - dmg0);
      }
      roundWin = dmg0 > dmg1 ? 0 : (dmg1 > dmg0 ? 1 : -1);
      notes.push(`傷害 A→B:${dmg0} / B→A:${dmg1}`);
    } else if (st.rules.C06 === 'single_stat') {
      const statKeys = ['攻', '防', '速'];
      const pick = (st.round - 1) % 3;
      const v0 = [atk0, def0, spd0][pick], v1 = [atk1, def1, spd1][pick];
      roundWin = v0 > v1 ? 0 : (v1 > v0 ? 1 : -1);
      notes.push(`比「${statKeys[pick]}」：${v0} vs ${v1}`);
    } else {
      const b0 = atk0 > def1;
      const b1 = atk1 > def0;
      if (b0 && !b1) roundWin = 0;
      else if (b1 && !b0) roundWin = 1;
      else roundWin = spd0 > spd1 ? 0 : (spd1 > spd0 ? 1 : -1);
    }

    if (roundWin === 0) {
      st.wins[0]++; st.lastLost = [false, true];
      if (skills.includes('heal_hp') && st.rules.C03 === 'with_hp') st.hp[0] = Math.min(10, st.hp[0] + 1);
    } else if (roundWin === 1) {
      st.wins[1]++; st.lastLost = [true, false];
      if (skills.includes('heal_hp') && st.rules.C03 === 'with_hp') st.hp[1] = Math.min(10, st.hp[1] + 1);
    } else {
      st.lastLost = [false, false];
    }

    if (st.decks[0].length) st.hands[0].push(st.decks[0].pop());
    if (st.decks[1].length) st.hands[1].push(st.decks[1].pop());

    st.lastBattle = { c0, c1, atk0, def0, spd0, atk1, def1, spd1, roundWin, notes, roundNo: st.round };
    const targetWins = st.rules.C07 === 'win_5_rounds' ? 5 : (st.rules.C07 === 'defeat_count' ? 4 : 3);
    if (st.rules.C03 === 'with_hp' && st.rules.C07 === 'zero_hp') {
      if (st.hp[1] <= 0) st.winner = 0;
      else if (st.hp[0] <= 0) st.winner = 1;
    } else {
      if (st.wins[0] >= targetWins) st.winner = 0;
      else if (st.wins[1] >= targetWins) st.winner = 1;
    }
    if (st.winner === null && st.hands[0].length === 0) {
      st.winner = st.wins[0] > st.wins[1] ? 0 : (st.wins[1] > st.wins[0] ? 1 : -1);
    }
    st.log.unshift(`第 ${st.round} 回合：${c0.name} vs ${c1.name} → ${roundWin === 0 ? '玩家A勝' : (roundWin === 1 ? '玩家B勝' : '平手')} ${notes.length ? '(' + notes.join('；') + ')' : ''}`);
    st.round++;
  }

  // ========================================================
  // TEMPLATE D: 生態收藏家 (Card Deal Bounce + Set Score Celebration)
  // ========================================================
  function startD(project) {
    const a = project.answers || {};
    const speciesN = Number(a.D03 || 6);
    const copies = speciesN === 9 ? 3 : 4;
    const defs = (project.components.cards || []).slice(0, speciesN);
    let deck = [];
    defs.forEach(c => {
      for (let i = 0; i < copies; i++) deck.push({ ...c, uid: `${c.id}-${i}` });
    });
    if (Array.isArray(a.D06) && a.D06.includes('wild')) {
      deck.push({ id: 'D-WILD-1', name: '萬用生態卡', category: 'WILD', habitat: '全棲地', isWild: true, uid: 'w1' });
      deck.push({ id: 'D-WILD-2', name: '萬用生態卡', category: 'WILD', habitat: '全棲地', isWild: true, uid: 'w2' });
    }
    deck = shuffle(deck);
    return {
      tpl: 'D', rules: a, deck,
      market: deck.splice(0, 3),
      players: [
        { name: '收藏家 1', hand: deck.splice(0, 3), score: 0, sets: 0 },
        { name: '收藏家 2', hand: deck.splice(0, 3), score: 0, sets: 0 }
      ],
      turn: 0, round: 1, pickedThisTurn: false,
      lastCardUid: null, lastMarketRefillUid: null, fxBanner: '',
      winner: null,
      log: ['生態市場開張！請點選桌面市場 1 張卡或「從牌庫盲抽」，集滿 3 張即可按下「組合得分」。'],
      unsupported: detectUnsupported(project)
    };
  }

  function findValidSetD(hand, comboMode) {
    if (hand.length < 3) return null;
    for (let i = 0; i < hand.length; i++) {
      for (let j = i + 1; j < hand.length; j++) {
        for (let k = j + 1; k < hand.length; k++) {
          const trio = [hand[i], hand[j], hand[k]];
          const wilds = trio.filter(c => c.isWild).length;
          if (wilds > 1) continue;
          const nonWild = trio.filter(c => !c.isWild);
          const cats = new Set(nonWild.map(c => c.category));
          const names = new Set(nonWild.map(c => c.name));
          if (comboMode === 'same_species') {
            if (names.size === 1) return { indices: [i, j, k], pts: 4, label: '相同物種復育組 (+4分)' };
          } else if (comboMode === 'same_habitat') {
            if (cats.size === 1) return { indices: [i, j, k], pts: 3, label: '相同棲地組 (+3分)' };
          } else if (comboMode === 'diff_species') {
            if (names.size === nonWild.length) return { indices: [i, j, k], pts: cats.size + wilds >= 3 ? 3 : 2, label: '多樣物種組' };
          } else if (cats.size + wilds >= 3) {
            const pts = comboMode === 'food_chain' ? 4 : 3;
            return { indices: [i, j, k], pts, label: comboMode === 'food_chain' ? '完整食物鏈 (+4分)' : '三大分類多樣組 (+3分)' };
          }
        }
      }
    }
    return null;
  }

  function actD(st, action, idx) {
    if (st.winner !== null) return;
    const p = st.players[st.turn];
    st.lastCardUid = null;
    st.lastMarketRefillUid = null;
    st.fxBanner = '';

    if (action === 'take_market' && !st.pickedThisTurn) {
      const card = st.market.splice(idx, 1)[0];
      if (!card) return;
      p.hand.push(card);
      st.lastCardUid = card.uid;
      if (st.deck.length) {
        const rep = st.deck.pop();
        st.market.push(rep);
        st.lastMarketRefillUid = rep.uid;
      }
      st.pickedThisTurn = true;
      st.fxBanner = `🎴 收藏入手：「${card.name}」！`;
      st.log.unshift(`${p.name} 從市場拿取了「${card.name}（${card.category}）」。`);
    } else if (action === 'draw_deck' && !st.pickedThisTurn) {
      const card = st.deck.pop();
      if (card) {
        p.hand.push(card);
        st.lastCardUid = card.uid;
        st.fxBanner = `✨ 牌庫盲抽獲得：「${card.name}」！`;
        st.log.unshift(`${p.name} 從牌庫抽到了「${card.name}」。`);
      }
      st.pickedThisTurn = true;
    } else if (action === 'score_set') {
      const found = findValidSetD(p.hand, st.rules.D05 || 'diff_eco_role');
      if (!found) { st.log.unshift('目前手牌尚未湊齊符合規則的 3 張組合！'); return; }
      found.indices.sort((a, b) => b - a).forEach(rm => p.hand.splice(rm, 1));
      p.score += found.pts;
      p.sets++;
      st.fxBanner = `🎉 成功打出【${found.label}】！總分來到 ${p.score} 分！`;
      st.log.unshift(`✨ ${p.name} 成功打出【${found.label}】！目前總分 ${p.score} 分。`);
      if (st.rules.D07 === 'target_score' && p.score >= 9) {
        st.winner = st.turn;
        st.fxBanner = `🏆 ${p.name} 率先達到 9 分獲勝！`;
        st.log.unshift(`🎉 ${p.name} 率先達到 9 分獲勝！`);
      }
    } else if (action === 'end_turn' && st.pickedThisTurn) {
      while (p.hand.length > 6) p.hand.pop();
      st.pickedThisTurn = false;
      st.turn = 1 - st.turn;
      if (st.turn === 0) st.round++;
      if (st.round > 8 || (st.deck.length === 0 && st.market.length === 0)) {
        const s0 = st.players[0].score, s1 = st.players[1].score;
        st.winner = s0 > s1 ? 0 : (s1 > s0 ? 1 : -1);
        st.fxBanner = `🏁 結算：收藏家1 (${s0}分) vs 收藏家2 (${s1}分)`;
        st.log.unshift(`🏁 遊戲結束結算：收藏家1 (${s0}分) vs 收藏家2 (${s1}分)！`);
      }
    }
  }

  // ========================================================
  // TEMPLATE E: 生態救援隊 (Crisis Drop + HP Damage/Heal Flash + Resolve Pop)
  // ========================================================
  function startE(project) {
    const a = project.answers || {};
    const crises = a.E05 === 'scheduled_round' ? (project.components.crises || []).slice() : shuffle(project.components.crises || []);
    const actionsPerRound = a.E07 === 'clear_all_crises' ? 3 : 2;
    const first = crises.shift();
    let health = 5;
    let res = 4;
    const active = [];
    const logs = ['合作救援啟動！全隊共同守護生態健康值。'];
    let newCrisisId = null;
    if (first) {
      active.push(first);
      newCrisisId = first.id;
      health = Math.max(0, health - Number(first.healthPenalty || 0));
      res = Math.max(0, res - Number(first.resourcePenalty || 0));
      logs.unshift(`第 1 回合危機降臨：「${first.name}」→ ${first.immediateEffect}`);
    }
    return {
      tpl: 'E', rules: a,
      health, maxHealth: 8, resources: res, shield: 0,
      round: 1, maxRounds: 6,
      actionsLeft: actionsPerRound, actionsPerRound,
      crisisDeck: crises, activeCrises: active, resolvedCount: 0,
      roles: project.components.roles || [],
      outcome: null,
      fx: { hp: first && first.healthPenalty ? 'dmg' : null, res: null, newCrisisId, banner: first ? `🚨 第 1 回合危機來襲：${first.name}！` : '' },
      log: logs,
      unsupported: detectUnsupported(project)
    };
  }

  function actE(st, action, crisisIdx) {
    if (st.outcome) return;
    if (st.actionsLeft <= 0 && action !== 'next_round') return;
    st.fx = { hp: null, res: null, newCrisisId: null, banner: '' };

    if (action === 'collect') {
      st.resources += 2;
      st.actionsLeft--;
      st.fx = { hp: null, res: 'heal', newCrisisId: null, banner: '📦 收集資源成功！共用資源 +2！' };
      st.log.unshift('📦 團隊執行「收集資源」：共用資源 +2！');
    } else if (action === 'protect') {
      const cost = st.roles.some(r => (r.ability || '').includes('保護生態')) ? 1 : 2;
      if (st.resources < cost) { st.fx.banner = `⚠️ 資源不足（需要 ${cost} 個資源）`; st.log.unshift(`資源不足（需要 ${cost} 個資源）！`); return; }
      st.resources -= cost;
      st.health = Math.min(st.maxHealth, st.health + 1);
      st.actionsLeft--;
      st.fx = { hp: 'heal', res: null, newCrisisId: null, banner: `💚 保護生態成功！健康值恢復至 ${st.health}！` };
      st.log.unshift(`💚 執行「保護生態」（花費 ${cost} 資源）：生態健康 +1（目前 ${st.health}）！`);
    } else if (action === 'shield') {
      if (st.resources < 3) { st.fx.banner = '⚠️ 建立護盾需要 3 個資源'; st.log.unshift('資源不足（建立護盾需 3 個資源）！'); return; }
      st.resources -= 3;
      st.health = Math.min(st.maxHealth, st.health + 1);
      st.shield++;
      st.actionsLeft--;
      st.fx = { hp: 'heal', res: null, newCrisisId: null, banner: '🛡️ 修復棲地！健康 +1 且獲得 1 枚生態護盾！' };
      st.log.unshift('🛡️ 修復棲地：生態健康 +1 並獲得 1 枚生態護盾！');
    } else if (action === 'resolve') {
      const cr = st.activeCrises[crisisIdx];
      if (!cr) return;
      const cost = Number(cr.resolveCost || 2);
      if (st.resources < cost) { st.fx.banner = `⚠️ 解除「${cr.name}」需要 ${cost} 資源`; st.log.unshift(`資源不足！解決「${cr.name}」需要 ${cost} 個資源。`); return; }
      st.resources -= cost;
      st.activeCrises.splice(crisisIdx, 1);
      st.resolvedCount++;
      st.actionsLeft--;
      st.fx = { hp: null, res: 'heal', newCrisisId: null, banner: `✅ 成功化解「${cr.name}」！累計化解 ${st.resolvedCount} 個危機！` };
      st.log.unshift(`✅ 成功化解危機「${cr.name}」（花費 ${cost} 資源）！累計化解 ${st.resolvedCount} 個。`);
    } else if (action === 'next_round') {
      if (st.activeCrises.length >= 3) {
        if (st.shield > 0) { st.shield--; st.log.unshift('🛡️ 生態護盾抵擋了累積危機的扣血！'); }
        else { st.health = Math.max(0, st.health - 1); st.fx.hp = 'dmg'; st.log.unshift('⚠️ 場上累積 ≥3 個危機，生態健康 -1！'); }
      }
      const target = st.rules.E07 === 'clear_all_crises' ? 6 : (st.rules.E07 === 'restore_eco_health' ? 3 : 4);
      if (st.health <= 0) { st.outcome = 'lose'; st.fx.banner = '💔 生態健康歸零，救援失敗！'; st.log.unshift('💔 生態健康歸零，本次救援失敗！試著調整分工再挑戰！'); return; }
      if (st.rules.E07 === 'restore_eco_health' && st.health >= 8 && st.resolvedCount >= 3) {
        st.outcome = 'win'; st.fx.banner = '🎉 生態健康滿分，全隊大勝利！'; st.log.unshift('🎉 生態健康恢復滿分且達成任務，全隊共同獲勝！'); return;
      }
      if (st.round >= st.maxRounds) {
        st.outcome = (st.resolvedCount >= target && st.health > 0) ? 'win' : 'lose';
        st.fx.banner = st.outcome === 'win' ? `🎉 任務完成！全隊共同勝利！` : `💔 差一點點，再合作挑戰一次！`;
        st.log.unshift(st.outcome === 'win' ? `🎉 第 6 回合結束，成功化解 ${st.resolvedCount} 個危機，全隊共同勝利！` : `💔 第 6 回合結束只化解 ${st.resolvedCount}/${target} 個危機，差一點就成功了！`);
        return;
      }
      st.round++;
      st.actionsLeft = st.actionsPerRound;
      const nextC = st.crisisDeck.shift();
      if (nextC) {
        st.activeCrises.push(nextC);
        let pen = Number(nextC.healthPenalty || 0);
        if (pen > 0 && st.shield > 0) { pen--; st.shield--; }
        st.health = Math.max(0, st.health - pen);
        st.resources = Math.max(0, st.resources - Number(nextC.resourcePenalty || 0));
        st.fx = { hp: pen > 0 ? 'dmg' : null, res: nextC.resourcePenalty ? 'dmg' : null, newCrisisId: nextC.id, banner: `🚨 第 ${st.round} 回合新危機：「${nextC.name}」！` };
        st.log.unshift(`第 ${st.round} 回合危機：「${nextC.name}」→ ${nextC.immediateEffect}`);
        if (st.health <= 0) { st.outcome = 'lose'; st.fx.banner = '💔 生態健康歸零，全隊失敗！'; st.log.unshift('💔 生態健康歸零，全隊失敗！'); }
      }
    }

    if (!st.outcome && st.rules.E07 === 'clear_all_crises' && st.resolvedCount >= 6 && st.health > 0) {
      st.outcome = 'win';
      st.fx.banner = '🎉 全部 6 大生態危機已化解，全隊大勝利！';
      st.log.unshift('🎉 全部 6 大生態危機已化解，全隊大勝利！');
    }
  }

  function createSession(project) {
    if (project.templateId === 'A') return startA(project);
    if (project.templateId === 'B') return startB(project);
    if (project.templateId === 'C') return startC(project);
    if (project.templateId === 'D') return startD(project);
    return startE(project);
  }

  function renderHtml(st) {
    const unsupHtml = (st.unsupported || []).length
      ? `<div class="alert alert-warn"><strong>📝 試玩範圍提示：</strong><br>${st.unsupported.map(esc).join('<br>')}</div>`
      : '';
    const logHtml = `<div style="max-height:135px;overflow:auto;background:#f4f8f5;border:1px solid var(--line);border-radius:8px;padding:8px;font-size:0.86rem;margin-top:0.7rem;">
      <strong>📜 試玩紀錄：</strong>
      ${st.log.slice(0, 8).map(l => `<div>• ${esc(l)}</div>`).join('')}
    </div>`;

    if (st.tpl === 'A') {
      const legals = st.selected ? getLegalMovesA(st, st.selected[0], st.selected[1]) : [];
      let cells = '';
      for (let r = 0; r < st.rows; r++) {
        for (let c = 0; c < st.cols; c++) {
          const p = st.board[r][c];
          const tType = st.terrains[`${r},${c}`] || '';
          const isSel = st.selected && st.selected[0] === r && st.selected[1] === c;
          const isLeg = legals.some(([lr, lc]) => lr === r && lc === c);
          let fxCls = '';
          if (st.fx && st.fx.r === r && st.fx.c === c) {
            fxCls = st.fx.kind === 'capture' ? 'anim-capture-burst' : (st.fx.kind === 'evolve' ? 'anim-evolve-glow' : 'anim-piece-land');
          }
          const cls = `play-cell ${p ? 'p' + p.owner : ''} ${isSel ? 'selected' : ''} ${isLeg ? 'legal' : ''} ${tType ? 'terrain-' + tType : ''} ${fxCls}`;
          const effDirs = p ? (p.evolved ? ['NW', 'N', 'NE', 'W', 'E', 'S'] : p.dirs) : [];
          const dirDots = p ? renderPieceDirDotsHtml(effDirs, p.owner === 1) : '';
          const bName = st.campNames?.blue || '藍方';
          const oName = st.campNames?.orange || '橘方';
          cells += `<button type="button" class="${cls}" data-pt-act="A" data-r="${r}" data-c="${c}">
            ${dirDots}
            ${tType ? `<span style="font-size:0.66rem;color:#475569;">${esc(tType)}</span>` : ''}
            ${p ? `<strong style="font-size:0.82rem;line-height:1.15;">${p.isLeader ? '👑' : ''}${esc(p.name)}</strong><span style="font-size:0.66rem;opacity:0.85;">${esc(p.owner === 0 ? bName : oName)}${p.evolved ? '★進化' : ''}</span>` : '<span style="color:#b0c4b8;">·</span>'}
          </button>`;
        }
      }
      const bName = st.campNames?.blue || '藍方';
      const oName = st.campNames?.orange || '橘方';
      const renderSideCards = (list, borderCol) => list.map(d => `<div class="piece-roster-item" style="border-color:${borderCol};">
        ${renderMiniDirGridHtml(d.dirs)}
        <div style="min-width:0;">
          <div style="font-weight:800;font-size:0.86rem;">${d.isLeader ? '👑 ' : ''}${esc(d.name)}${d.count > 1 ? ` ×${d.count}` : ''}</div>
          <div style="font-size:0.74rem;color:var(--muted);">${esc(d.roleType || '角色')}</div>
          <div style="font-size:0.74rem;color:var(--teal);font-weight:700;">${(d.dirs || []).map(k => DIR_SYMS[k] || k).join(' ')}</div>
        </div>
      </div>`).join('');

      const rosterStrip = st.isAsymmetric ? `
        <div style="margin-top:0.7rem;">
          <div style="font-size:0.84rem;font-weight:700;color:#1d4ed8;margin-bottom:0.3rem;">🔵 ${esc(bName)}（下方）陣容與移動方向：</div>
          <div class="piece-roster-strip">${renderSideCards(st.blueDefs || [], '#93c5fd')}</div>
          <div style="font-size:0.84rem;font-weight:700;color:#c2410c;margin:0.55rem 0 0.3rem;">🟠 ${esc(oName)}（上方，盤面上箭頭上下顛倒對面）陣容與移動方向：</div>
          <div class="piece-roster-strip">${renderSideCards(st.orangeDefs || [], '#fdba74')}</div>
        </div>` : ((st.defs || []).length ? `
        <div style="margin-top:0.7rem;">
          <div style="font-size:0.84rem;font-weight:700;color:var(--pine);margin-bottom:0.3rem;">🐾 動物棋子移動方向面板（棋片四周箭頭＝此動物可移動的方向；橘方為上下顛倒對面方向）：</div>
          <div class="piece-roster-strip">${renderSideCards(st.defs, 'var(--line)')}</div>
        </div>` : '');
      return `${unsupHtml}
        ${st.fx?.banner ? `<div class="fx-banner">${esc(st.fx.banner)}</div>` : ''}
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.5rem;">
          <strong>${st.winner !== null ? (st.winner === -1 ? '🤝 和局！' : `🎉 ${esc(st.winner === 0 ? bName : oName)}獲勝！`) : `第 ${st.turnCount} 步｜輪到：${st.turn === 0 ? `🔵 ${esc(bName)}（下方）` : `🟠 ${esc(oName)}（上方）`}`}</strong>
          <span>已捕捉：${esc(bName)} ${st.captured[0]} ｜ ${esc(oName)} ${st.captured[1]}</span>
        </div>
        <div class="play-grid" style="grid-template-columns:repeat(${st.cols},1fr);max-width:${st.cols >= 6 ? '580px' : '460px'};">${cells}</div>
        ${rosterStrip}
        ${logHtml}`;
    }

    if (st.tpl === 'B') {
      const faceIdx = st.rolling ? st.rollingFace : Math.max(0, Math.min(5, (st.lastRoll || 1) - 1));
      const dieVisual = st.rules.B03 === 'move_cards'
        ? `<div class="dice-stage ${st.rolling ? 'anim-dice-roll' : (st.lastRoll ? 'anim-card-flip' : '')}"><span class="dice-face">🎴</span><span>${st.rolling ? '抽移動卡中...' : (st.lastRoll ? `移動卡：${st.lastRoll} 步` : '等待抽卡')}</span></div>`
        : `<div class="dice-stage"><span class="dice-face ${st.rolling ? 'anim-dice-roll' : (st.lastRoll ? 'anim-dice-land' : '')}">${DIE_FACES[faceIdx]}</span><span>${st.rolling ? '擲骰滾動中...' : (st.lastRoll ? `擲出 ${st.lastRoll} 點` : '準備擲骰')}</span></div>`;

      const tilesHtml = st.tiles.map((t, i) => {
        const who = st.players.filter(p => p.pos === i).map(p => p.name.includes('1') ? '🔵' : '🟠').join('');
        const hopped = !st.rolling && st.lastLandedPos === i ? 'anim-pawn-hop' : '';
        return `<div class="map-tile-btn t-${esc(t.type)} ${hopped}" style="border:1.5px solid #9db6a8;cursor:default;">
          <div style="display:flex;justify-content:space-between;width:100%;"><strong>#${t.index}</strong><span>${who}</span></div>
          <div>${esc(t.label)}</div>
        </div>`;
      }).join('');
      return `${unsupHtml}
        ${st.fxBanner ? `<div class="fx-banner">${esc(st.fxBanner)}</div>` : ''}
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.6rem;margin-bottom:0.65rem;">
          <div>
            <strong>第 ${st.round} 回合</strong> ｜
            🔵 ${esc(st.players[0].name)}：第 ${st.players[0].pos + 1} 格・資源 ${st.players[0].res} ｜
            🟠 ${esc(st.players[1].name)}：第 ${st.players[1].pos + 1} 格・資源 ${st.players[1].res}
          </div>
          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
            ${dieVisual}
            <button type="button" class="btn-primary" data-pt-act="B" ${(st.winner !== null || st.rolling) ? 'disabled' : ''}>🎲 ${esc(st.players[st.turn].name)} 擲骰行動</button>
          </div>
        </div>
        ${st.lastEvent ? `<div class="alert alert-info anim-card-flip"><strong>🎴 翻開事件卡「${esc(st.lastEvent.name)}」：</strong>${esc(st.lastEvent.story)} → <strong>${esc(st.lastEvent.effectText)}</strong></div>` : ''}
        <div class="map-editor-grid">${tilesHtml}</div>
        ${logHtml}`;
    }

    if (st.tpl === 'C') {
      const lb = st.lastBattle;
      const arenaHtml = lb ? `
        <div class="battle-arena">
          <div class="battle-card-box anim-clash-left ${lb.roundWin === 0 ? 'is-winner anim-win-pop' : (lb.roundWin === 1 ? 'is-loser anim-hit-shake' : '')}">
            <div style="font-size:0.78rem;font-weight:700;color:var(--teal);">🔵 玩家 A 出戰 ${lb.roundWin === 0 ? '🏆 勝！' : (lb.roundWin === 1 ? '💥 落敗' : '🤝 平手')}</div>
            <div style="font-size:1.1rem;font-weight:800;margin:2px 0;">${esc(lb.c0.name)} ${lb.c0.attr ? `[${esc(lb.c0.attr)}]` : ''}</div>
            <div style="font-size:0.9rem;font-weight:700;">⚔️攻 ${lb.atk0} ｜ 🛡️防 ${lb.def0} ｜ ⚡速 ${lb.spd0}</div>
          </div>
          <div class="battle-vs">VS<div style="font-size:0.76rem;color:var(--muted);">第 ${lb.roundNo} 回合</div></div>
          <div class="battle-card-box anim-clash-right ${lb.roundWin === 1 ? 'is-winner anim-win-pop' : (lb.roundWin === 0 ? 'is-loser anim-hit-shake' : '')}">
            <div style="font-size:0.78rem;font-weight:700;color:var(--amber);">🟠 玩家 B 出戰 ${lb.roundWin === 1 ? '🏆 勝！' : (lb.roundWin === 0 ? '💥 落敗' : '🤝 平手')}</div>
            <div style="font-size:1.1rem;font-weight:800;margin:2px 0;">${esc(lb.c1.name)} ${lb.c1.attr ? `[${esc(lb.c1.attr)}]` : ''}</div>
            <div style="font-size:0.9rem;font-weight:700;">⚔️攻 ${lb.atk1} ｜ 🛡️防 ${lb.def1} ｜ ⚡速 ${lb.spd1}</div>
          </div>
        </div>
        ${lb.notes.length ? `<div class="fx-banner">⚡ ${esc(lb.notes.join(' ｜ '))}</div>` : ''}` : '';

      const handHtml = st.hands[0].map((c, i) => `
        <button type="button" class="opt-choice anim-card-deal" data-pt-act="C" data-idx="${i}" ${st.winner !== null ? 'disabled' : ''}>
          <span class="opt-title">🃏 ${esc(c.name)} ${c.attr ? `[${esc(c.attr)}]` : ''}</span>
          <span class="opt-eff">⚔️攻 ${c.atk} ｜ 🛡️防 ${c.def} ｜ ⚡速 ${c.spd}</span>
          <span class="opt-eff" style="font-size:0.78rem;">${esc(c.skillName || '')}</span>
        </button>`).join('');
      return `${unsupHtml}
        <div class="alert alert-info">
          <strong>對戰計分：</strong>玩家 A 勝 ${st.wins[0]} 場 vs 玩家 B 勝 ${st.wins[1]} 場
          ${st.rules.C03 === 'with_hp' ? ` ｜ ❤️ 生命值 A:${st.hp[0]} / B:${st.hp[1]}` : ''}
          ｜ 剩餘牌庫：${st.decks[0].length} 張
          ${st.winner !== null ? ` ｜ <strong>${st.winner === -1 ? '🤝 平手' : (st.winner === 0 ? '🎉 玩家 A 獲勝！' : '🎉 玩家 B 獲勝！')}</strong>` : ''}
        </div>
        ${arenaHtml}
        <p><strong>點選一張手牌翻開出戰：</strong></p>
        <div class="opt-cards">${handHtml || '<p>手牌已用完。</p>'}</div>
        ${logHtml}`;
    }

    if (st.tpl === 'D') {
      const p = st.players[st.turn];
      const canScore = !!findValidSetD(p.hand, st.rules.D05 || 'diff_eco_role');
      return `${unsupHtml}
        ${st.fxBanner ? `<div class="fx-banner">${esc(st.fxBanner)}</div>` : ''}
        <div class="alert alert-info">
          <strong>第 ${st.round}/8 回合｜輪到 ${esc(p.name)}</strong> ｜
          收藏家1：${st.players[0].score}分(${st.players[0].sets}組) ｜ 收藏家2：${st.players[1].score}分(${st.players[1].sets}組) ｜ 牌庫剩 ${st.deck.length} 張
        </div>
        <div style="margin-bottom:0.5rem;"><strong>🛒 公開生態市場（${st.pickedThisTurn ? '本回合已拿牌' : '請選 1 張或盲抽'}）：</strong></div>
        <div class="grid-3" style="margin-bottom:0.7rem;">
          ${st.market.map((c, i) => `<button type="button" class="opt-choice ${st.lastMarketRefillUid === c.uid ? 'anim-card-flip' : ''}" data-pt-act="D" data-sub="take_market" data-idx="${i}" ${st.pickedThisTurn || st.winner !== null ? 'disabled' : ''}>
            <span class="badge badge-info">${esc(c.category)}</span>
            <span class="opt-title">${esc(c.name)}</span>
          </button>`).join('')}
        </div>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.7rem;">
          <button type="button" data-pt-act="D" data-sub="draw_deck" ${st.pickedThisTurn || st.winner !== null || st.deck.length === 0 ? 'disabled' : ''}>🎴 從牌庫盲抽 1 張</button>
          <button type="button" class="btn-gold ${canScore ? 'anim-win-pop' : ''}" data-pt-act="D" data-sub="score_set" ${!canScore || st.winner !== null ? 'disabled' : ''}>✨ 組合 3 張得分！</button>
          <button type="button" class="btn-primary" data-pt-act="D" data-sub="end_turn" ${!st.pickedThisTurn || st.winner !== null ? 'disabled' : ''}>結束回合 →</button>
        </div>
        <div><strong>✋ ${esc(p.name)} 目前手牌（${p.hand.length} 張）：</strong>
          ${p.hand.map(c => `<span class="badge badge-ok ${st.lastCardUid === c.uid ? 'anim-card-deal' : ''}" style="margin:2px;">${esc(c.name)} (${esc(c.category)})</span>`).join('')}
        </div>
        ${logHtml}`;
    }

    // Template E
    const fx = st.fx || {};
    const hpCls = fx.hp === 'dmg' ? 'anim-hp-dmg' : (fx.hp === 'heal' ? 'anim-hp-heal' : '');
    const resCls = fx.res === 'dmg' ? 'anim-hp-dmg' : (fx.res === 'heal' ? 'anim-hp-heal' : '');
    return `${unsupHtml}
      ${fx.banner ? `<div class="fx-banner">${esc(fx.banner)}</div>` : ''}
      <div class="alert ${st.outcome === 'win' ? 'alert-ok anim-win-pop' : (st.outcome === 'lose' ? 'alert-err anim-hit-shake' : 'alert-info')}">
        <strong>第 ${st.round}/${st.maxRounds} 回合</strong> ｜
        <span class="${hpCls}">🌿 生態健康：<strong>${st.health}/${st.maxHealth}</strong></span> ｜
        <span class="${resCls}">📦 共用資源：<strong>${st.resources}</strong></span> ｜
        🛡️ 護盾：${st.shield} ｜
        ✅ 已化解危機：<strong>${st.resolvedCount}</strong> ｜
        ⚡ 本回合剩餘行動：<strong>${st.actionsLeft}</strong>
      </div>
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.8rem;">
        <button type="button" data-pt-act="E" data-sub="collect" ${st.actionsLeft <= 0 || st.outcome ? 'disabled' : ''}>📦 收集資源 (+2)</button>
        <button type="button" data-pt-act="E" data-sub="protect" ${st.actionsLeft <= 0 || st.outcome ? 'disabled' : ''}>💚 保護生態 (+1健康)</button>
        <button type="button" data-pt-act="E" data-sub="shield" ${st.actionsLeft <= 0 || st.outcome ? 'disabled' : ''}>🛡️ 修復棲地 (花3資源)</button>
        <button type="button" class="btn-primary" data-pt-act="E" data-sub="next_round" ${st.outcome ? 'disabled' : ''}>進入下一回合 →</button>
      </div>
      <div><strong>⚠️ 場上待解決危機（點選即可支付資源解除）：</strong></div>
      <div class="opt-cards" style="margin-top:0.4rem;">
        ${st.activeCrises.map((cr, i) => `<button type="button" class="opt-choice ${fx.newCrisisId === cr.id ? 'anim-crisis-drop' : ''}" data-pt-act="E" data-sub="resolve" data-idx="${i}" ${st.actionsLeft <= 0 || st.outcome ? 'disabled' : ''}>
          <span class="opt-title">⚠️ ${esc(cr.name)}</span>
          <span class="opt-eff">登場影響：${esc(cr.immediateEffect)}</span>
          <span class="badge badge-warn">解除需 ${cr.resolveCost} 資源</span>
        </button>`).join('') || '<p style="color:var(--ok);">目前場上無未解危機！太棒了！</p>'}
      </div>
      ${logHtml}`;
  }

  function handleAction(st, ds, rerender) {
    if (ds.ptAct === 'A') { actA(st, Number(ds.r), Number(ds.c)); if (rerender) rerender(); }
    else if (ds.ptAct === 'B') { actB(st, rerender); }
    else if (ds.ptAct === 'C') { actC(st, Number(ds.idx)); if (rerender) rerender(); }
    else if (ds.ptAct === 'D') { actD(st, ds.sub, Number(ds.idx)); if (rerender) rerender(); }
    else if (ds.ptAct === 'E') { actE(st, ds.sub, Number(ds.idx)); if (rerender) rerender(); }
  }

  window.PlaytestEngine = {
    createSession,
    renderHtml,
    handleAction,
    detectUnsupported
  };
})();
