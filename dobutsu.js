/* Original classroom implementation of Dobutsu Shogi (動物將棋).
   Rules reference: standard 3x4 Dobutsu Shogi rules; no external code or art copied. */
(() => {
  'use strict';
  const bank = window.GameBank ||= {};
  const names = { l: '獅子', g: '長頸鹿', e: '大象', c: '小雞', h: '母雞' };
  const icons = { l: '🦁', g: '🦒', e: '🐘', c: '🐤', h: '🐔' };
  const handOrder = { g: 0, e: 1, c: 2 };
  const who = p => (p === 0 ? '紅方' : '藍方');
  const dirKey = (dx, dy) => (dy < 0 ? 'n' : dy > 0 ? 's' : '') + (dx < 0 ? 'w' : dx > 0 ? 'e' : '');

  function pieceDirs(type, owner) {
    const f = owner === 0 ? -1 : 1;
    if (type === 'l') return [[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];
    if (type === 'g') return [[0,-1],[-1,0],[1,0],[0,1]];
    if (type === 'e') return [[-1,-1],[1,-1],[-1,1],[1,1]];
    if (type === 'c') return [[0, f]];
    if (type === 'h') return [[-1,f],[0,f],[1,f],[-1,0],[1,0],[0,-f]];
    return [];
  }

  function legalMovesFrom(board, from) {
    const p = board[from];
    if (!p) return [];
    const r = Math.floor(from / 3), c = from % 3;
    const out = [];
    for (const [dx, dy] of pieceDirs(p.t, p.o)) {
      const nc = c + dx, nr = r + dy;
      if (nc < 0 || nc > 2 || nr < 0 || nr > 3) continue;
      const to = nr * 3 + nc;
      if (!board[to] || board[to].o !== p.o) out.push(to);
    }
    return out;
  }

  function isAttacked(board, sq, byOwner) {
    for (let i = 0; i < 12; i++) {
      const p = board[i];
      if (!p || p.o !== byOwner) continue;
      if (legalMovesFrom(board, i).includes(sq)) return true;
    }
    return false;
  }

  function lionPos(board, owner) {
    return board.findIndex(p => p && p.o === owner && p.t === 'l');
  }

  function stateKey(s) {
    const b = s.b.map(p => (p ? p.t + p.o : '.')).join('');
    const h0 = s.hands[0].join(''), h1 = s.hands[1].join('');
    return `${s.turn}|${b}|${h0}|${h1}`;
  }

  function initialBoard() {
    const b = Array(12).fill(null);
    b[0] = { t: 'g', o: 1 }; b[1] = { t: 'l', o: 1 }; b[2] = { t: 'e', o: 1 };
    b[4] = { t: 'c', o: 1 };
    b[7] = { t: 'c', o: 0 };
    b[9] = { t: 'e', o: 0 }; b[10] = { t: 'l', o: 0 }; b[11] = { t: 'g', o: 0 };
    return b;
  }

  function start() {
    const s = { turn: 0, b: initialBoard(), hands: [[], []], sel: null, last: null, done: '', seen: {} };
    s.seen[stateKey(s)] = 1;
    return s;
  }

  const styles = `<style>
.dz-wrap{max-width:348px;margin:.45rem auto}
.dz-tray{display:flex;align-items:center;gap:.45rem;flex-wrap:wrap;min-height:54px;padding:.45rem .6rem;border-radius:.65rem;border:1px solid #c9d8cd;background:#f7f6ed;margin:.45rem 0}
.dz-tray.active{border-color:#1b6654;background:#edf7ef}
.dz-tray-label{font-size:.86rem;font-weight:750;margin-right:.2rem;white-space:nowrap}
.dz-tray-label.p0{color:#a82e24}
.dz-tray-label.p1{color:#1f4e8c}
.dz-empty{font-size:.84rem;color:#5a746c}
.dz-hand-btn{display:inline-flex;align-items:center;gap:.22rem;min-height:40px;padding:.25rem .55rem;border-radius:.55rem;font-size:.92rem;font-weight:700}
.dz-hand-btn.p0{background:#fff5f3;border:2px solid #c94b3f;color:#8f2118}
.dz-hand-btn.p1{background:#f2f7ff;border:2px solid #356bb3;color:#1b447a}
.dz-hand-btn[aria-pressed=true]{box-shadow:0 0 0 3px #da8f11;background:#fff8db}
.dz-board{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;padding:7px;background:#ccb88e;border-radius:.85rem}
.dz-cell{position:relative;width:100%;min-width:0;min-height:0;aspect-ratio:1;padding:5px;border-radius:.55rem;border:1px solid #b59f72;display:grid;place-items:center;opacity:1}
.dz-cell.z1{background:#dceef7}
.dz-cell.z0{background:#fae4d8}
.dz-cell.zm{background:#f6eed8}
.dz-cell.legal{box-shadow:inset 0 0 0 3px #22794b;background:#dff5e5}
.dz-cell.chosen{box-shadow:inset 0 0 0 4px #da8f11}
.dz-cell.last{box-shadow:inset 0 0 0 2px #55866a}
.dz-tile{position:relative;width:100%;height:100%;border-radius:.48rem;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;pointer-events:none;box-shadow:0 1px 3px rgba(0,0,0,.16)}
.dz-tile.p0{background:#fff8f0;border:2px solid #c94b3f;color:#7a1c14}
.dz-tile.p1{background:#f4f8ff;border:2px solid #356bb3;color:#173b6b}
.dz-icon{font-size:clamp(1.25rem,5vw,1.85rem);line-height:1.05}
.dz-name{font-size:clamp(.68rem,2.4vw,.85rem);font-weight:800;line-height:1.05;letter-spacing:.02em}
.dz-dir{font-size:.58rem;line-height:1;opacity:.75}
.dz-dot{position:absolute;width:7px;height:7px;border-radius:50%;pointer-events:none}
.dz-tile.p0 .dz-dot{background:#c94b3f}
.dz-tile.p1 .dz-dot{background:#2d63ad}
.dz-dot.n{top:3px;left:50%;transform:translateX(-50%)}
.dz-dot.s{bottom:3px;left:50%;transform:translateX(-50%)}
.dz-dot.w{left:3px;top:50%;transform:translateY(-50%)}
.dz-dot.e{right:3px;top:50%;transform:translateY(-50%)}
.dz-dot.nw{top:4px;left:4px}
.dz-dot.ne{top:4px;right:4px}
.dz-dot.sw{bottom:4px;left:4px}
.dz-dot.se{bottom:4px;right:4px}
.dz-mark{font-size:1.45rem;font-weight:800;color:#1b6654;pointer-events:none}
.dz-legend{font-size:.86rem;color:#405e56;margin:.45rem 0 0;text-align:center}
</style>`;

  function renderTile(p) {
    const dots = pieceDirs(p.t, p.o)
      .map(([dx, dy]) => `<span class="dz-dot ${dirKey(dx, dy)}" aria-hidden="true"></span>`)
      .join('');
    const arrow = p.o === 0 ? '▲' : '▼';
    return `<span class="dz-tile p${p.o}" aria-hidden="true">${dots}<span class="dz-icon">${icons[p.t]}</span><span class="dz-name">${names[p.t]}</span><span class="dz-dir">${arrow}</span></span>`;
  }

  function renderTray(s, owner) {
    const mine = !s.done && s.turn === owner;
    const items = s.hands[owner];
    const label = owner === 0 ? '紅方（▲ 往上）持駒' : '藍方（▼ 往下）持駒';
    const content = items.length
      ? items.map((t, idx) => {
          const pressed = s.sel?.kind === 'hand' && s.sel.owner === owner && s.sel.idx === idx;
          return `<button type="button" class="dz-hand-btn p${owner}" data-a="hand" data-v="${owner}_${idx}" aria-pressed="${pressed}" aria-label="${who(owner)}持駒：${names[t]}" ${mine ? '' : 'disabled'}>${icons[t]} ${names[t]}</button>`;
        }).join('')
      : '<span class="dz-empty">尚無俘虜棋子</span>';
    return `<div class="dz-tray${mine ? ' active' : ''}" aria-label="${label}"><span class="dz-tray-label p${owner}">${label}：</span>${content}</div>`;
  }

  function render(s) {
    const targets = new Set();
    if (!s.done && s.sel) {
      if (s.sel.kind === 'board') {
        for (const sq of legalMovesFrom(s.b, s.sel.sq)) targets.add(sq);
      } else if (s.sel.kind === 'hand') {
        for (let i = 0; i < 12; i++) if (!s.b[i]) targets.add(i);
      }
    }

    const prompt = s.done
      ? ''
      : s.sel?.kind === 'hand'
        ? '點棋盤上亮起的任一空格，把這枚棋子打入棋盤。'
        : s.sel?.kind === 'board'
          ? (targets.size ? '點亮起的格子移動或吃子，再點原棋可取消。' : '這枚棋子目前沒有可走的位置，換一枚試試。')
          : '點棋盤上自己的動物移動，或點自己持駒區的棋子打入空格。';

    const cells = s.b.map((p, i) => {
      const r = Math.floor(i / 3), c = i % 3;
      const zone = r === 0 ? 'z1' : r === 3 ? 'z0' : 'zm';
      const own = p?.o === s.turn;
      const chosen = s.sel?.kind === 'board' && s.sel.sq === i;
      const legal = targets.has(i);
      const last = !chosen && !legal && s.last?.includes(i);
      const cls = `dz-cell ${zone}${chosen ? ' chosen' : legal ? ' legal' : last ? ' last' : ''}`;
      const posLabel = `第${r + 1}列第${c + 1}行`;
      const desc = p ? `${who(p.o)}${names[p.t]}` : '空格';
      const aria = `${posLabel}，${desc}${legal ? (s.sel?.kind === 'hand' ? '，可打入' : '，可走到') : ''}${chosen ? '，已選定' : ''}`;
      const body = p ? renderTile(p) : (legal ? '<span class="dz-mark" aria-hidden="true">·</span>' : '');
      const disabled = s.done || (!own && !legal);
      return `<button type="button" class="${cls}" data-a="sq" data-v="${i}" aria-label="${aria}" aria-pressed="${chosen}" ${disabled ? 'disabled' : ''}>${body}</button>`;
    }).join('');

    const status = s.done || `輪到${who(s.turn)}（${s.turn === 0 ? '▲ 往上走' : '▼ 往下走'}）。`;
    return `${styles}<p aria-live="polite"><strong>${status}</strong>${prompt ? ' ' + prompt : ''}</p><div class="dz-wrap">${renderTray(s, 1)}<div class="dz-board" role="grid" aria-label="動物將棋 3×4 棋盤">${cells}</div>${renderTray(s, 0)}<p class="dz-legend">棋子邊緣的圓點代表可移動方向。藍底為紅方升變／闖陣底線，粉底為藍方升變／闖陣底線。</p></div>`;
  }

  function finishTurn(s, mover, note) {
    const opp = 1 - mover;
    // Official Try check: if opponent's Lion was already on mover's back rank and mover did not capture it, opponent wins!
    const oppLion = lionPos(s.b, opp);
    if (oppLion >= 0) {
      const oppGoalRow = opp === 0 ? 0 : 3;
      if (Math.floor(oppLion / 3) === oppGoalRow) {
        s.done = `${who(opp)}的獅子在敵陣底線未被吃掉，闖陣獲勝！`;
        return s.done;
      }
    }
    s.turn = opp;
    const k = stateKey(s);
    s.seen[k] = (s.seen[k] || 0) + 1;
    if (s.seen[k] >= 3) {
      s.done = '同一局面出現三次（千日手），雙方和棋。';
      return s.done;
    }
    return note;
  }

  function act(s, a, v) {
    if (s.done) return;
    const p = s.turn;

    if (a === 'hand') {
      const [ownerStr, idxStr] = String(v).split('_');
      const owner = Number(ownerStr), idx = Number(idxStr);
      if (owner !== p || !Number.isInteger(idx) || !s.hands[p][idx]) return;
      if (s.sel?.kind === 'hand' && s.sel.owner === p && s.sel.idx === idx) {
        s.sel = null;
        return;
      }
      s.sel = { kind: 'hand', owner: p, idx };
      return `已選取持駒「${names[s.hands[p][idx]]}」，請點棋盤任一空格打入。`;
    }

    if (a !== 'sq') return;
    const sq = Number(v);
    if (!Number.isInteger(sq) || sq < 0 || sq > 11) return;

    // Case 1: Dropping a captured piece onto an empty square
    if (s.sel?.kind === 'hand') {
      if (s.b[sq]) {
        if (s.b[sq].o === p) {
          s.sel = { kind: 'board', sq };
        }
        return;
      }
      const [type] = s.hands[p].splice(s.sel.idx, 1);
      s.b[sq] = { t: type, o: p };
      s.sel = null;
      s.last = [sq];
      return finishTurn(s, p, `${who(p)}打入「${names[type]}」。`);
    }

    // Case 2: Deselecting currently selected board piece
    if (s.sel?.kind === 'board' && s.sel.sq === sq) {
      s.sel = null;
      return;
    }

    // Case 3: Moving selected board piece to a legal target
    if (s.sel?.kind === 'board' && legalMovesFrom(s.b, s.sel.sq).includes(sq)) {
      const from = s.sel.sq;
      const moving = s.b[from];
      const captured = s.b[sq];
      s.b[from] = null;
      s.b[sq] = moving;
      s.sel = null;
      s.last = [from, sq];

      let note = `${who(p)}移動${names[moving.t]}。`;

      if (captured) {
        if (captured.t === 'l') {
          s.done = `${who(p)}抓到對方的獅子，獲勝！`;
          return s.done;
        }
        const gained = captured.t === 'h' ? 'c' : captured.t;
        s.hands[p].push(gained);
        s.hands[p].sort((x, y) => handOrder[x] - handOrder[y]);
        note = `${who(p)}吃掉對方${names[captured.t]}，收入持駒！`;
      }

      const goalRow = p === 0 ? 0 : 3;
      const destRow = Math.floor(sq / 3);
      if (moving.t === 'c' && destRow === goalRow) {
        moving.t = 'h';
        note += ' 小雞抵達底線，升變為母雞！';
      }

      if (moving.t === 'l' && destRow === goalRow) {
        if (!isAttacked(s.b, sq, 1 - p)) {
          s.done = `${who(p)}的獅子安全抵達敵陣底線（闖陣），獲勝！`;
          return s.done;
        }
        note = `${who(p)}的獅子踏入敵陣底線，但正被對方威脅，尚未成功闖陣！`;
      }

      return finishTurn(s, p, note);
    }

    // Case 4: Selecting one of own pieces on the board
    if (s.b[sq]?.o === p) {
      s.sel = { kind: 'board', sq };
    }
  }

  bank.dobutsu = {
    title: '動物將棋',
    kind: '棋子方向・吃子打入・雙贏法',
    players: ['輪到紅方（▲ 往上）', '輪到藍方（▼ 往下）'],
    steps: [
      '先觀察每枚動物邊緣的圓點，圓點位置就是這枚棋可走的方向。',
      '點棋盤上自己的動物再點亮起格移動；或點自己持駒區的俘虜棋子，再點任一空格打入。',
      '抓到對方獅子，或讓自己的獅子安全走到對面底線，就獲勝！'
    ],
    rules: [
      '開局：3×4 棋盤，雙方各有 4 枚動物棋（獅子、長頸鹿、大象、小雞）。紅方（▲ 往上走）先下，藍方（▼ 往下走）後下，同一裝置輪流操作。',
      '每枚棋子邊緣的圓點就是它每步能走的方向（每次走 1 格）：獅子可走周圍 8 格；長頸鹿可走前後左右 4 格；大象可走四個斜角；小雞只能直往前走 1 格。',
      '小雞升變：小雞「移動」進入對方底線（最上排或最下排）時，立即翻面升變為「母雞」，可走前方三格、左右及正後方共 6 個方向（只有斜後方不能走）。',
      '吃子與打入：移到對手棋子的位置可將它吃掉並放進自己的「持駒區」（吃掉母雞會變回小雞）。輪到自己時，可以放棄移動棋盤上的棋，改把持駒放回棋盤上「任何空格」（打入）。打入底線的小雞不會立刻升變。',
      '兩種獲勝方式：① 吃掉對方的獅子立即獲勝；② 自己的獅子走到對方底線且未被對方棋子攻擊到（闖陣）立即獲勝！若踏入底線時正被威脅，對方下一手若沒有吃掉獅子，也算闖陣成功。',
      '本教學版若同一局面（含持駒與輪次）出現三次（千日手），雙方和棋。'
    ],
    start,
    render,
    act
  };
})();
