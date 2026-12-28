// node --test tests/workshop-tiles.cjs
const test=require('node:test');
const assert=require('node:assert/strict');
global.window=global;
for (const name of ['data-bundle','store','rules-engine','print-exporter','draft-merge']) {
  require('../workshop/js/'+name+'.js');
}
const blank=id=>WorkshopStore.buildBlankProject('QA','測試',id);
const {tileTransparency,drawBoard}=PrintExporter;

test('existing board fills are unchanged until the student chooses a transparency',()=>{
  for(const [t,percent] of [['A',22],['B',14],['E',12]]) {
    const p=blank(t);
    assert.equal(tileTransparency(p),percent);
    if(t==='A') assert.equal(tileTransparency(p,true),15);
    assert.equal(p.printOptions.tileTransparency,undefined);
    for(const [raw,expected] of [[0,0],[50,50],[100,100],[-1,0],[101,100],[null,percent]]) {
      p.printOptions.tileTransparency=raw;
      assert.equal(tileTransparency(p),expected);
    }
  }
});

test('preview and export paint the same fills and keep text and lines opaque',()=>{
  for(const id of ['A','B','E']) {
    const p=blank(id);
    if(id==='A')p.components.terrainCells=[{r:0,c:0,type:'safe_zone'}];
    for (const value of [0,37,50,82,100]) {
      p.printOptions.tileTransparency=value;
      const render=preview=>{
        const fills=[],texts=[],lines=[];
        const ctx={
          globalAlpha:1,save(){},restore(){this.globalAlpha=1;},drawImage(){},
          fillRect(){fills.push(this.fillStyle);},strokeRect(){lines.push(this.globalAlpha);},
          measureText(s){return {width:s.length*5};},strokeText(){},
          fillText(s){texts.push([s,this.globalAlpha]);}
        };
        const page=drawBoard({getContext:()=>ctx},p,100,{},preview);
        return {page,fills,texts,lines};
      };
      const result=render(false);
      assert.deepEqual(result,render(true));
      assert.ok(result.fills.length>2);
      assert.ok(result.fills.slice(2).every(s=>s.endsWith(','+(1-value/100)+')')));
      assert.ok(result.texts.length && result.texts.every(t=>t[1]===1));
      assert.ok(result.lines.length && result.lines.every(v=>v===1));
    }
  }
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
