// Run with node --test tests/workshop-rulebook.cjs. No network or real student data.
const test = require('node:test');
const assert = require('node:assert/strict');
global.window = global;
for (const name of ['data-bundle', 'store', 'rules-engine', 'playtest-engine']) {
  require('../workshop/js/' + name + '.js');
}
const rules = window.RulesEngine;
const blank = id => window.WorkshopStore.buildBlankProject('TEST', '測試', id);
const section = (p, n) => rules.generateRulebook(p).sections[n - 1].content;

test('5/3 setup matches actual starting positions, count, repeated pieces and leader order', () => {
  const p = blank('A');
  Object.assign(p.answers, { A01: '4x4', A02: 'asymmetric', A07: 'safe_zone' });
  const pieces = p.components.pieces;
  const ids = pieces.map(piece => piece.id);
  p.components.campNames = { blue: '山林', orange: '溪流' };
  p.components.campRosters = { blue: [ids[1], ids[0], ids[2], ids[3], ids[4]], orange: [ids[3], ids[3], ids[0]] };
  p.components.terrainCells = [{ r: 0, c: 0, type: 'safe_zone' }];
  const before = JSON.stringify(p);
  const setup = section(p, 7);
  assert.match(setup, /4欄×4列/);
  assert.match(setup, /山林.*5 枚/);
  assert.match(setup, /溪流.*3 枚/);
  assert.match(setup, /地形格.*1列1欄/);
  assert.doesNotMatch(section(p, 2) + setup, /3×4|3欄×4列|各 4 枚/);
  assert.equal(rules.getComponentSpecs(p).piecesCount, 8);
  assert.match(section(p, 6), /山林 5 枚.*溪流 3 枚/);
  assert.match(section(p, 12), /溪流陣容（3 枚）/);
  const board = window.PlaytestEngine.createSession(p).board;
  assert.deepEqual(board.map(row => row.map(t => t?.defId)), [
    [undefined, ids[3], ids[0], ids[3]],
    [undefined, undefined, undefined, undefined],
    [undefined, undefined, ids[4], undefined],
    [ids[3], ids[1], ids[0], ids[2]]
  ]);
  board.forEach((row,r) => row.forEach((t,c) => {
    if (t) assert.ok(setup.includes(t.name + (t.isLeader ? '（首領）' : '') + '在' + (r+1) + '列' + (c+1) + '欄'));
  }));
  assert.equal(JSON.stringify(p), before);
});

test('symmetric, custom, missing and oversized team setups', () => {
  const p = blank('A');
  assert.match(section(p, 7), /3欄×4列/);
  assert.equal(section(p, 7).match(/共 4 枚/g).length, 2);
  p.answers.A01 = 'custom';
  p.components.customBoard = { cols: 7, rows: 5 };
  assert.match(section(p, 7), /7欄×5列/);
  assert.match(section(p, 7), /5列4欄/);
  p.answers.A02 = 'asymmetric';
  delete p.components.campRosters; // Simulate an older draft without saved rosters.
  assert.match(section(p, 7), /待確認/);
  const id = p.components.pieces[0].id;
  p.components.campRosters = { blue: [], orange: Array(13).fill(id) };
  assert.match(section(p, 7), /尚未選棋子/);
  assert.match(section(p, 7), /超過/);
});

for (const key of ['A06', 'B07', 'C07', 'D07', 'E07']) {
  test(key + ' supplies the win rule, independent of terrain or question order', () => {
    const p = blank(key[0]);
    const tpl = rules.getTemplate(key[0]);
    const options = id => tpl.questions.find(q => q.id === id).options;
    const variants = key === 'A06' ? options('A07') : [null];
    for (const win of options(key)) for (const terrain of variants) {
      p.answers[key] = win.value;
      if (terrain) p.answers.A07 = terrain.value;
      p.world.playerGoal = '測試目標';
      const result = section(p, 14);
      assert.ok(result.startsWith('【勝利條件】' + win.ruleText));
      assert.ok(result.includes('測試目標'));
      if (terrain) {
        assert.ok(section(p, 8).includes(terrain.ruleText));
        assert.ok(!result.includes(terrain.ruleText));
      }
      if (key === 'E07') assert.ok(result.includes(rules.getOption(tpl, 'E06', p.answers.E06).ruleText));
    }
    delete p.answers[key];
    assert.match(section(p, 14), /尚未選定/);
  });
}

test('non-default map, deck and resource setup', () => {
  const b = blank('B');
  b.answers.B02 = 'custom';
  b.components.customBoard = { tiles: 32 };
  assert.match(section(b, 7), /32 格/);
  const c = blank('C');
  c.answers.C01 = '6';
  assert.match(section(c, 7), /24 張.*12 張.*6 種角色.*2 張/);
  const d = blank('D');
  d.answers.D03 = '9';
  d.answers.D06 = ['none'];
  assert.match(section(d, 7), /27 張.*9 種/);
  const e = blank('E');
  e.answers.E03 = 'water_and_tools';
  e.components.crises = e.components.crises.slice(0, 4);
  assert.match(section(e, 7), /水源.*工具.*各 2 個/);
  assert.match(section(e, 7), /4 張危機卡/);
});
