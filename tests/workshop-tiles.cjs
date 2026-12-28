// node --test tests/workshop-tiles.cjs
const test=require('node:test');
const assert=require('node:assert/strict');
global.window=global;
for (const name of ['data-bundle','store','rules-engine','print-exporter','draft-merge']) {
  require('../workshop/js/'+name+'.js');
}
const blank=id=>WorkshopStore.buildBlankProject('QA','測試',id);
const {tileTransparency,gridLineTransparency,drawBoard}=PrintExporter;

test('all templates default only missing values, without modifying shared or legacy drafts',()=>{
  for(const t of 'ABCDE') {
    const p=blank(t);
    assert.equal(tileTransparency(p),83);
    assert.equal(gridLineTransparency(p),65);
    assert.equal(p.printOptions.tileTransparency,undefined);
    assert.equal(p.printOptions.gridLineTransparency,undefined);
    for(const [options,tile,grid] of [
      [undefined,83,65], [{},83,65], [{tileTransparency:22},22,65],
      [{gridLineTransparency:0},83,0], [{tileTransparency:0,gridLineTransparency:100},0,100],
      [{tileTransparency:100,gridLineTransparency:0},100,0],
      [{tileTransparency:37,gridLineTransparency:82,boardSize:'A3'},37,82]
    ]) {
      const draft={templateId:t,printOptions:options};
      const original=structuredClone(draft);
      assert.equal(tileTransparency(draft),tile);
      assert.equal(gridLineTransparency(draft),grid);
      assert.deepEqual(draft,original);
    }
    for(const [raw,expected] of [[0,0],[50,50],[100,100],[-1,0],[101,100],[null,83]]) {
      p.printOptions.tileTransparency=raw;
      assert.equal(tileTransparency(p),expected);
    }
  }
});

test('preview and export fade grid lines independently from fills and text',()=>{
  for(const id of 'ABCDE') {
    const p=blank(id);
    if(id==='A')p.components.terrainCells=[{r:0,c:0,type:'safe_zone'}];
    for (const value of [83,0,37,50,82,100]) {
      if (value!==83) p.printOptions.tileTransparency=value;
      const render=preview=>{
        const fills=[],texts=[],lines=[],images=[],outlines=[];
        const ctx={
          globalAlpha:1,save(){},restore(){this.globalAlpha=1;},drawImage(){images.push(this.globalAlpha);},
          fillRect(){fills.push(this.fillStyle);},beginPath(){},rect(){},moveTo(){},lineTo(){},
          stroke(){lines.push(this.globalAlpha);},
          measureText(s){return {width:s.length*5};},strokeText(s){outlines.push(s);},
          fillText(s){texts.push([s,this.globalAlpha]);}
        };
        const page=drawBoard({getContext:()=>ctx},p,100,{width:480,height:600},preview);
        return {page,fills,texts,lines,images,outlines};
      };
      const result=render(false);
      assert.deepEqual(result,render(true));
      assert.ok(result.fills.length>2);
      assert.ok(result.fills.slice(2).every(s=>s.endsWith(','+(1-value/100)+')')));
      assert.ok(result.texts.length && result.texts.every(t=>t[1]===1));
      assert.ok(result.lines.length && result.lines.every(v=>v===0.35));
      assert.deepEqual(result.images,[1]);
      if (value===83) {
        p.printOptions.tileTransparency=83;
        p.printOptions.gridLineTransparency=65;
        assert.deepEqual(render(false),result);
        delete p.printOptions.tileTransparency;
        delete p.printOptions.gridLineTransparency;
      }
      for(const v of [0,37,82,100]) {
        p.printOptions.gridLineTransparency=v;
        const board=render(false);
        assert.deepEqual(board,render(true));
        assert.deepEqual(board.texts,result.texts);
        assert.deepEqual(board.fills,result.fills);
        assert.deepEqual(board.lines,v===100?[]:result.lines.map(()=>1-v/100));
      }
      delete p.printOptions.gridLineTransparency;
    }
  }
});

test('all five templates validate grid percentages without changing board requirements',()=>{
  for(const id of 'ABCDE') {
    const p=blank(id);
    assert.equal(gridLineTransparency(p),65);
    assert.equal(p.printOptions.gridLineTransparency,undefined);
    for(const [raw,expected] of [[0,0],[36.6,37],[Infinity,65],[-1,0],[155,100],['95',65],[null,65]]) {
      p.printOptions.gridLineTransparency=raw;
      assert.equal(gridLineTransparency(p),expected);
    }
    const mat='CD'.includes(id);
    assert.equal(RulesEngine.getComponentSpecs(p).boardNeeded,!mat);
    assert.equal(PrintExporter.boardAssetId(p),id+(mat?'-COVER-01':'-BOARD-01'));
    if(mat) assert.equal(RulesEngine.getBoardConfig(p).printSheetTier,'NONE');
  }
});

test('line and tile opacity merge separately, preserving conflicts on the same setting',()=>{
  const base=blank('C'),a=structuredClone(base),b=structuredClone(base);
  a.printOptions.gridLineTransparency=100;
  b.printOptions.tileTransparency=37;
  const m=DraftMerge.merge(base,a,b);
  assert.deepEqual(m.conflicts,[]);
  assert.equal(gridLineTransparency(m.value),100);
  assert.equal(tileTransparency(m.value),37);
  b.printOptions.gridLineTransparency=0;
  assert.deepEqual(DraftMerge.merge(base,a,b).conflicts,[['printOptions','gridLineTransparency']]);
});

test('transparency merges independently from a classmate editing a title',()=>{
  const base=blank('A'),a=structuredClone(base),b=structuredClone(base);
  a.printOptions.tileTransparency=0;
  b.world.gameName='潺潺溪水';
  const m=DraftMerge.merge(base,a,b);
  assert.equal(m.conflicts.length,0);
  assert.equal(m.value.printOptions.tileTransparency,0);
  assert.equal(m.value.world.gameName,b.world.gameName);
  b.printOptions.tileTransparency=75;
  assert.deepEqual(DraftMerge.merge(base,a,b).conflicts,[['printOptions','tileTransparency']]);
});
