'use strict';
(() => {
const by=id=>document.getElementById(id);
const keys=['reversi','ttt','monopoly','xiangqi','chess','checkers','snakes','uno','memory','bingo','dobutsu'];
const turns={
reversi:['點一個能夾住對手棋子的空格。','一般規則會翻開所有夾住的棋子；入侵版的白方要再挑一顆翻。','如果沒有任何合法步，依畫面提示跳過。'],
ttt:['點一個空格，放上目前這方的符號。','留意橫、直、斜三個連成一線。'],
monopoly:['先按擲骰，確認棋子走到哪一格。','依停留的格子處理買地、地租或其他效果。','照畫面提示完成操作，再換另一方。'],
xiangqi:['先點自己的棋子。','再點合法的目的地。將帥不能留在被將軍的位置。'],
chess:['先點自己的棋子。','再點合法的目的地。到達底線的兵要選擇升變棋子。'],
checkers:['先點自己的棋子，再點合法的移動位置。','若開始連跳，依畫面提示繼續跳或結束。'],
snakes:['點擲骰，棋子自動前進。','停在蛇頭或梯底會自動移動，再換下一方。'],
uno:['查看桌上最上面一張牌的顏色、數字或符號。','點合法的牌出牌；無牌可出時，依提示抽牌。'],
memory:['翻兩張尚未配對的牌。','配對成功繼續；沒配到就按「蓋回並換人」。'],
bingo:['按抽號，把叫到的數字在兩張卡上標記。','按「檢查連線並換人」，看誰先連線。'],
dobutsu:['觀察棋子邊緣圓點的方向，點自己的動物再點亮起格移動。','也可點自己持駒區的俘虜棋子，再點任一空格打入。','抓到對方獅子或讓己方獅子安全抵達對方底線即獲勝。']
};
const bank=window.GameBank??{}, games=keys.filter(k=>bank[k]);
let current, state, feedback='';
const states={};
function fillList(el,items){el.replaceChildren(...items.map(rule=>{const li=document.createElement('li');li.textContent=rule;return li}));}
function render(){
 const g=bank[current];
 by('kind').textContent=g.kind||'同機雙方';
 by('title').textContent=g.title;
 by('turn').textContent=state.done?String(state.done):(g.players?.[state.turn]??(current==='reversi'?(state.turn===0?'輪到黑方':'輪到白方'):current==='xiangqi'?(state.turn===0?'輪到紅方':'輪到黑方'):current==='chess'?(state.turn===0?'輪到白方':'輪到黑方'):(state.turn===0?'輪到玩家 A':'輪到玩家 B')));
 by('now').textContent=by('turn').textContent;
 by('msg').textContent=feedback;
 if(by('nowMsg'))by('nowMsg').textContent=feedback;
 fillList(by('steps'),g.steps||turns[current]||[]);
 by('board').innerHTML=g.render(state);
 [...by('nav').children].forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.game===current)));
}
function pick(k){if(!bank[k])return;current=k;state=states[k]??=(bank[k].start());feedback='';try{history.replaceState(null,'','#'+k);}catch(_){}render();}
for(const k of games){const b=document.createElement('button');b.type='button';b.textContent=bank[k].nav||bank[k].title;b.dataset.game=k;b.onclick=()=>pick(k);by('nav').append(b);}
by('board').addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(!b||b.disabled||!current)return;const key=b.dataset.a,value=b.dataset.v??'';feedback=bank[current].act(state,key,value)||'';render();[...by('board').querySelectorAll('[data-a]')].find(e=>e.dataset.a===key&&(e.dataset.v??'')===value&&!e.disabled)?.focus({preventScroll:true});});
by('reset').onclick=()=>{if(!current)return;states[current]=state=bank[current].start(state);feedback='已重新開始。';render();};
by('rules').onclick=()=>{if(!current)return;by('dialogTitle').textContent=bank[current].title+'：完整規則';fillList(by('ruleList'),bank[current].rules);by('rulesDialog').showModal();};
by('closeRules').onclick=()=>by('rulesDialog').close();
by('rulesDialog').addEventListener('click',e=>{if(e.target===by('rulesDialog'))by('rulesDialog').close();});
if(games.length)pick(games.includes(location.hash.slice(1))?location.hash.slice(1):games[0]);else by('board').textContent='遊戲未載入，請確認資料夾完整。';
})();
