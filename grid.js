/* Interaction references (concept only; no code or graphics copied):
   https://github.com/rohittopagi/Tic-Tac-Toe
   https://github.com/Libin-Labs/reversi-rules
   https://chinesecheckers.plyyard.com/two-player/
   https://github.com/forgitaboutit/sternhalma-aka-chinese-checkers
*/
(() => {
'use strict';
const bank=window.GameBank ||= {};
const actor=n=>n===0?'玩家一':'玩家二';
const button=(a,v,label,body,attrs='')=>`<button type="button" class="cell" data-a="${a}" data-v="${v}" aria-label="${label}" ${attrs}>${body}</button>`;
const WIN=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
bank.ttt={
  title:'井字棋', kind:'輪流落子・三格連線',
  players:['輪到玩家一（×）','輪到玩家二（○）'],
  rules:['兩人各用一種符號。玩家一用 ×，玩家二用 ○，由 × 先下。','每回合點一個空格放自己的符號。已放的符號不能移動或蓋掉。','先把自己的三個符號排成一條橫線、直線或斜線就贏。九格填滿都沒連線，就是平手。'],
  start:()=>({turn:0,b:Array(9).fill(-1),wins:[]}),
  render:s=>`<p>${s.done||'點一個空格，試著連成三格。'}</p><div class="grid board" style="--cols:3;max-width:380px">${s.b.map((p,i)=>button('put',i,`第${i+1}格${p<0?'，空格':p===0?'，叉':'，圈'}`,p<0?'':p===0?'×':'○',`${p>=0||s.done?'disabled':''} ${s.wins.includes(i)?'style="background:#ffd465;color:#163528"':''}`)).join('')}</div>`,
  act(s,a,v){ const i=Number(v); if(a!=='put'||s.done||s.b[i]!==-1)return; s.b[i]=s.turn;s.wins=WIN.find(line=>line.every(k=>s.b[k]===s.turn))||[];if(s.wins.length){s.done=actor(s.turn)+'先連成三格，獲勝！';return;}if(!s.b.includes(-1)){s.done='九格都填滿，平手！';return;}s.turn^=1; }
};
const dirs=[[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
function flips(b,i,p){
  if(b[i]!==-1)return [];const a=[];for(const [dy,dx] of dirs){let y=(i>>3)+dy,x=(i&7)+dx,tmp=[];while(x>=0&&x<8&&y>=0&&y<8&&b[y*8+x]===1-p){tmp.push(y*8+x);x+=dx;y+=dy;}if(x>=0&&x<8&&y>=0&&y<8&&b[y*8+x]===p)a.push(...tmp);}return a;
}
function rStart(prev=false){const eco=typeof prev==='boolean'?prev:Boolean(prev?.eco);const b=Array(64).fill(-1);b[27]=b[36]=1;b[28]=b[35]=0;return {turn:0,b,eco,pending:null,passed:null,done:null};}
function rFinish(s){s.pending=null;s.passed=null;const other=1-s.turn;if(s.b.some((p,i)=>p===-1&&flips(s.b,i,other).length)){s.turn=other;return;}if(s.b.some((p,i)=>p===-1&&flips(s.b,i,s.turn).length)){s.passed=other;return;}const b=s.b.filter(x=>x===0).length,w=s.b.filter(x=>x===1).length;s.done=b===w?`黑白各 ${b} 顆，平手！`:`${b>w?'黑':'白'}方獲勝！黑 ${b} 顆、白 ${w} 顆。`;}
function piece(p){return p<0?'':`<span aria-hidden="true" style="display:block;width:72%;max-width:45px;aspect-ratio:1;margin:auto;border-radius:50%;background:${p===0?'#12251f':'#fff'};box-shadow:0 1px 3px #16352880"></span>`;}
bank.reversi={
 title:'黑白棋', kind:'夾住翻面・兩種規則',
 rules:['兩人各用黑、白棋，中央依對角擺四枚，由黑方先下；黑方是玩家一，白方是玩家二。','每回合在空格下一枚棋。新棋必須在橫、直或斜線上，與另一枚己方棋夾住一顆以上連續的對方棋。標記小圓點的位置可以下。','經典版：落子後將所有方向夾到的對方棋都翻成自己的顏色。','外來種入侵版：黑棋代表外來水草占據區，白棋代表原生棲地。黑方仍翻所有被夾到的棋；白方落子後只選一顆被夾到的黑棋翻白。棋盤上有金框的棋都可以選。這是用規則模擬擴散快、復育慢的課堂版本。','一方沒有合法落點時跳過。雙方都不能下時結束，棋子較多的一方勝出；一樣多就是平手。切換玩法會開新局。'],
 start:rStart,
 render(s){
   const b=s.b.filter(x=>x===0).length,w=s.b.filter(x=>x===1).length;
   const msg=s.pending?'請點一顆有金框的黑棋翻成白棋。':s.passed!==null?`${s.passed===0?'黑':'白'}方沒有合法落點，跳過這一回合。`:'點有小圓點的空格落子。';
   return `<div class="actions"><button type="button" data-a="mode" data-v="classic" aria-pressed="${!s.eco}">經典版</button><button type="button" data-a="mode" data-v="eco" aria-pressed="${s.eco}">外來種入侵版</button></div><p>黑方 ${b} 顆　白方 ${w} 顆</p><p aria-live="polite">${s.done||msg}</p><div class="grid board" style="--cols:8;max-width:530px">${s.b.map((p,i)=>{
      const choice=!!s.pending?.includes(i),legal=!s.done&&!s.pending&&p<0&&flips(s.b,i,s.turn).length>0,position=`第${(i>>3)+1}列第${(i&7)+1}行`;
      return button(choice?'flip':'put',i,position+(choice?'，可翻回':legal?'，可落子':p<0?'，空格':p===0?'，黑棋':'，白棋'),piece(p)+(legal?'<span aria-hidden="true">·</span>':''),`${choice||legal?'':'disabled'} style="min-width:0;min-height:0;aspect-ratio:1;background:${choice?'#e7ba42':'#6ba779'};${choice?'box-shadow:inset 0 0 0 3px #b87600;':''}padding:0;color:#13331d;font-weight:bold;font-size:1.5rem;opacity:1"`);
   }).join('')}</div>`;
 },
 act(s,a,v){if(a==='mode'){const eco=v==='eco';if(s.eco!==eco){Object.assign(s,rStart(eco));return eco?'已切換為外來種入侵版，開新局。':'已切換為經典版，開新局。';}return;}const i=Number(v);if(s.done)return;if(a==='flip'&&s.pending?.includes(i)){s.b[i]=1;rFinish(s);return s.done||(s.passed!==null?`${s.passed===0?'黑':'白'}方無合法落點，跳過。`:'白方已選一顆翻白，換黑方。');}if(a!=='put'||s.pending)return;const f=flips(s.b,i,s.turn);if(!f.length)return;s.b[i]=s.turn; if(s.eco&&s.turn===1&&f.length>1){s.pending=f;return '已落子，請點一顆有金框的黑棋翻成白棋。';}f.forEach(k=>s.b[k]=s.turn);rFinish(s);if(s.done)return s.done;if(s.passed!==null)return `${s.passed===0?'黑':'白'}方沒有合法落點，跳過這一回合。`;}
};
const lengths=[1,2,3,4,13,12,11,10,9,10,11,12,13,4,3,2,1];
const rows=lengths.map((n,y)=>Array.from({length:n},(_,i)=>[12-(n-1)+2*i,y]));
const key=(x,y)=>x+'_'+y, list=rows.flat(), valid=new Set(list.map(([x,y])=>key(x,y)));
const hd=[[2,0],[-2,0],[1,1],[-1,1],[1,-1],[-1,-1]];
function hMoves(s,k,jumpOnly=false){
 const [x,y]=k.split('_').map(Number);const opts=[];
 for(const [dx,dy] of hd){
  const neighbor=key(x+dx,y+dy),jump=key(x+2*dx,y+2*dy);
  if(!valid.has(neighbor))continue;
  if(!jumpOnly&&s.b[neighbor]===undefined)opts.push([neighbor,false]);
  if(s.b[neighbor]!==undefined&&valid.has(jump)&&s.b[jump]===undefined&&!s.seen.includes(jump))opts.push([jump,true]);
 }
 return opts;
}
function hGoalCount(s,p){const target=p===0?rows.slice(-4):rows.slice(0,4);return target.flat().filter(([x,y])=>s.b[key(x,y)]===p).length;}
function hFinish(s){if(hGoalCount(s,s.turn)===10){s.done=`${actor(s.turn)}的十顆棋都進到對面，獲勝！`;}else{s.turn^=1;}s.select=null;s.chain=false;s.seen=[];}
const hColor=(p)=>p===0?'#a53435':'#2a59a5';
bank.checkers={
 title:'中國跳棋',kind:'相鄰移動・連跳到家',
 players:['輪到玩家一（紅方）','輪到玩家二（藍方）'],
 rules:['雙人星形棋盤。玩家一（紅方）和玩家二（藍方）各有 10 顆棋，從相對的兩個三角角落出發；紅方先走。','每一回合只動一顆。先點你的棋，再點亮起的空位。可以走到旁邊一格並結束，或跳過相鄰的一顆棋，落到同一直線後面一格的空位。','兩色棋都可以當跳板，跳過不吃棋。跳了一次後可用同一顆棋繼續跳、可以換方向，或按「結束連跳」把回合交給對方。本教學版同一串連跳不能重回已到過的格子。','可以穿過其他角落，也可以走出目的地。先把 10 顆全移進正對面的三角角落獲勝。'],
 start(){const b={};rows.forEach((r,y)=>{if(y<4||y>12)r.forEach(([x,Y])=>{b[key(x,Y)]=y<4?0:1;});});return {b,turn:0,select:null,chain:false,seen:[]};},
 render(s){
  const options=new Set(s.select?hMoves(s,s.select,s.chain).map(a=>a[0]):[]);
  return `<p>紅方已進家 ${hGoalCount(s,0)}/10　藍方已進家 ${hGoalCount(s,1)}/10</p><p aria-live="polite">${s.done||(s.chain?'可以接著跳，也可以結束回合。':s.select?'點亮起的空格，走一步或跳過一顆棋。':'點一下你要移動的棋。')}</p><div class="actions">${s.chain&&!s.done?'<button type="button" class="primary" data-a="end">結束連跳</button>':''}</div><div class="halma" style="max-width:650px;margin:auto;padding:5px;background:#f0e5c4;border-radius:12px">${rows.map((r,y)=>`<div style="display:flex;justify-content:center">${r.map(([x,Y])=>{
   const k=key(x,Y),p=s.b[k],selected=s.select===k,ok=options.has(k),home=y<4?'#f5b9b5':y>12?'#a8c7e8':'#ceb987';
   return button('move',k,`第${y+1}列，${p===undefined?'空格':p===0?'紅棋':'藍棋'}${ok?'，可移到這裡':''}`,`<span aria-hidden="true" style="display:block;width:75%;aspect-ratio:1;margin:auto;border-radius:100%;background:${ok?'#ffcd51':p===undefined?home:hColor(p)};${selected?'outline:2px solid #172938;outline-offset:2px;':''}"></span>`,`style="flex:0 0 7.69%;aspect-ratio:1;min-width:0;min-height:0;border:0;padding:0;background:transparent;opacity:1" ${(!ok&&(p!==s.turn||s.chain)||s.done)?'disabled':''}`);
  }).join('')}</div>`).join('')}</div>`;
 },
 act(s,a,v){
   if(s.done)return;
   if(a==='end'&&s.chain){hFinish(s);return;}
   if(a!=='move'||!valid.has(v))return;
   if(s.b[v]===s.turn&&!s.chain){s.select=s.select===v?null:v;s.seen=s.select?[s.select]:[];return;}
   if(!s.select)return;
   const opt=hMoves(s,s.select,s.chain).find(([k])=>k===v);if(!opt)return;
   delete s.b[s.select];s.b[v]=s.turn;s.select=v;s.seen.push(v);
   if(opt[1]&&hGoalCount(s,s.turn)<10){s.chain=true;if(hMoves(s,v,true).length)return;}
   hFinish(s);
 }
};
})();
