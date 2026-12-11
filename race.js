/*!
 Interaction references (no copied source/assets in this file):
 https://github.com/necessarylion/boardgames (MIT; shared property/rent and roll/resolve phases)
 https://github.com/Zarboni/BoardVerse (observed board/action layout only, no code reused)
*/
(() => {
  'use strict';
  window.GameBank = window.GameBank || {};
  const die = () => 1 + Math.floor(Math.random() * 6);
  const who = turn => '玩家 ' + (turn + 1);
  const badges = (positions, n) => positions.map((p,i) => p === n ? '<span class="race-seat race-seat-'+i+'" aria-label="'+who(i)+'">'+(i+1)+'</span>' : '').join('');
  const button = (a, label, disabled=false, primary=false) => '<button type="button"'+(primary?' class="primary"':'')+' data-a="'+a+'"'+(disabled?' disabled':'')+'>'+label+'</button>';
  const box = str => '<p class="race-status">'+str+'</p>';
  const controls = content => '<div class="actions race-actions">'+content+'</div>';
  const styles = '<style>.race-board{gap:3px}.race-board .race-cell{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;border:1px solid #71a796;background:#ecf5ec;color:#173f37;border-radius:6px;padding:2px;min-width:0;text-align:center}.race-board .race-square{min-height:clamp(30px,6vw,48px);font-size:clamp(10px,2vw,16px);line-height:1.1}.race-board .race-property{min-height:clamp(50px,9vw,78px);font-size:clamp(11px,2.3vw,19px)}.race-board .race-square.blue{background:#d8eef7}.race-board .race-square.red{background:#f8e2d8}.race-board .race-property.land{background:#e9f2c4}.race-board .race-property.owner-0{border-top:4px solid #205e48}.race-board .race-property.owner-1{border-top:4px solid #633b78}.race-board .race-property.event{background:#f8e5c5}.race-board .race-property.start{background:#d9f0ed}.race-row{display:flex;justify-content:center;gap:2px;flex-wrap:wrap}.race-seat{display:inline-grid;place-items:center;min-width:1.15em;padding:0 .15em;background:#205e48;color:white;border-radius:50%;font-size:.85em;font-weight:bold}.race-seat-1{background:#633b78}.race-info{display:flex;gap:8px 20px;flex-wrap:wrap;margin:.4rem 0}.race-status{margin:.4rem 0 .65rem}.race-actions{margin-top:.6rem}.race-board .note{font-size:.72em}</style>';
  // Classroom demo: compact, original board and self-contained bank.
  const tiles = [
    {t:'start',n:'起點'}, {t:'land',n:'果園',price:80,rent:20},
    {t:'bonus',n:'社區補助'}, {t:'land',n:'咖啡小店',price:100,rent:25},
    {t:'fee',n:'維護費'}, {t:'land',n:'河畔書店',price:120,rent:30},
    {t:'land',n:'自行車站',price:140,rent:35}, {t:'bonus',n:'社區補助'},
    {t:'land',n:'街角市集',price:160,rent:40}, {t:'fee',n:'維護費'},
    {t:'land',n:'山邊旅店',price:180,rent:45}, {t:'land',n:'小火車站',price:200,rent:50}
  ];
  const tileLayout = [0,1,2,3,11,null,null,4,10,null,null,5,9,8,7,6];
  function money(s,to,amt,from) {
    if (to >= 0) s.cash[to] += amt;
    if (from >= 0) {
      s.cash[from] -= amt;
      if (s.cash[from] < 0) {
        s.done = who(1-from) + '獲勝！' + who(from) + '無法付清，宣告破產。';
        s.phase = 'end';
      }
    }
  }
  const monopoly = {
    title:'大富翁（教學版）', kind:'擲骰走格、買地、收租與投資',
    players:['輪到玩家 1','輪到玩家 2'],
    rules:[
      '這是雙人教學版，兩方都由你操作。每人起始 500 元，從起點出發。本版使用一顆骰子與原創小棋盤。',
      '每回合按「擲骰」，沿棋盤順時針走。經過或停在起點可領 100 元。',
      '停在無主地：可以付標價買下，也可以不買。停在對手的地：立即付租金。停在自己的地：可以付 60 元升級一次，往後租金加倍。',
      '停在社區補助格領 50 元，停在維護費格付 40 元。看完結果或完成買地／升級，按「交給下一位」。',
      '現金剛好歸零可以繼續；任何一方付完必繳費用後現金小於 0，就破產，另一方勝。雙方各完成 12 回合仍未破產，用各自的現金＋購地原價＋已投入的升級費比較；同分平手。',
      '這版用來體驗走格、買地、收租與資源取捨，沒有拍賣、玩家間交易、監獄、借貸或抵押。'
    ],
    start(){ return {turn:0,done:'',phase:'roll',pos:[0,0],cash:[500,500],owner:tiles.map(()=>-1),upgrade:tiles.map(()=>false),turns:[0,0],last:0,note:'按「擲骰」開始。'}; },
    render(s){
      const cells = tileLayout.map(i => {
        if(i===null) return '<div></div>';
        const tile = tiles[i]; const sub = tile.t==='land' ? (s.owner[i]<0 ? tile.price+' 元' : who(s.owner[i])+'<br>租 '+(tile.rent*(s.upgrade[i]?2:1))) : (tile.t==='bonus'?'+50':tile.t==='fee'?'−40':'+100');
        const ownerCls = tile.t==='land' && s.owner[i]>=0 ? ' owner-'+s.owner[i] : '';
        return '<div class="race-cell race-property '+(tile.t==='land'?'land':tile.t==='start'?'start':'event')+ownerCls+'"><strong>'+tile.n+'</strong><span class="note">'+sub+'</span><span class="race-row">'+badges(s.pos,i)+'</span></div>';
      }).join('');
      const p=s.turn, idx=s.pos[p], tile=tiles[idx];
      const action = s.phase==='roll' ? button('roll','擲骰',false,true)
        : s.phase==='decide' ? ((s.owner[idx]<0 ? button('buy','買地（'+tile.price+' 元）',s.cash[p]<tile.price,true) : button('upgrade','升級（60 元）',s.cash[p]<60,true)) + button('pass','不花錢，交給下一位'))
        : s.phase==='pass' ? button('pass','交給下一位',false,true) : '';
      return styles+'<div class="race-info">'+s.cash.map((cash,i)=>'<strong><span class="race-seat race-seat-'+i+'" aria-hidden="true">'+(i+1)+'</span> '+who(i)+'：'+cash+' 元（'+s.turns[i]+'/12 回合）</strong>').join('')+'</div>'+box(s.note)+'<div class="grid board race-board" style="--cols:4">'+cells+'</div>'+controls(action);
    },
    act(s,a){
      if(s.done) return;
      const p=s.turn;
      if(a==='roll' && s.phase==='roll'){
        s.last=die(); const total=s.pos[p]+s.last; s.pos[p]=total%tiles.length;
        if(total>=tiles.length) money(s,p,100,-1);
        const i=s.pos[p], tile=tiles[i];
        s.note=who(p)+'擲出 '+s.last+'，走到「'+tile.n+'」。'+(total>=tiles.length?' 經起點領 100 元。':' ');
        s.phase='pass';
        if(tile.t==='land'){
          if(s.owner[i]<0){
            s.phase='decide';
            s.note+='可以買下這塊地，也可以把錢留著。';
          } else if(s.owner[i]!==p) {
            const rent=tile.rent*(s.upgrade[i]?2:1); money(s,s.owner[i],rent,p); s.note+='付租金 '+rent+' 元。';
          } else if(!s.upgrade[i]) {
            s.phase='decide'; s.note+='這是你的地，可以升級讓租金加倍。';
          } else s.note+='這塊地已經升級過。';
        } else if(tile.t==='bonus') { money(s,p,50,-1); s.note+='領 50 元。'; }
        else if(tile.t==='fee') { money(s,-1,40,p); s.note+='付 40 元。'; }
        return s.done || s.note;
      }
      if(s.phase==='decide' && (a==='buy' || a==='upgrade')){
        const i=s.pos[p], tile=tiles[i]; const isBuy=a==='buy'; const cost=isBuy?tile.price:60;
        if(s.cash[p]<cost || (isBuy ? s.owner[i]>=0 : s.owner[i]!==p||s.upgrade[i])) return;
        money(s,-1,cost,p); s.phase='pass';
        if(isBuy) s.owner[i]=p; else s.upgrade[i]=true;
        s.note=who(p)+(isBuy?'買下':'升級')+'「'+tile.n+'」，花了 '+cost+' 元。'; return s.note;
      }
      if(a==='pass' && ['pass','decide'].includes(s.phase)){
        s.turns[p]++;
        if(s.turns.every(x=>x>=12)){
          const total=s.cash.map((cash,i)=>cash+s.owner.reduce((sum,owner,j)=>sum+(owner===i?tiles[j].price+(s.upgrade[j]?60:0):0),0));
          s.done='資產結算：'+who(0)+' '+total[0]+' 元，'+who(1)+' '+total[1]+' 元。'+(total[0]===total[1]?'平手！':who(total[0]>total[1]?0:1)+'獲勝！');
          s.phase='end'; return s.done;
        }
        s.turn=1-p; s.phase='roll'; s.note='輪到'+who(s.turn)+'，按「擲骰」。'; return s.note;
      }
    }
  };
  const ladders={3:22,5:8,11:26,20:29,27:56,36:44,51:67,71:92,80:99};
  const snakes={17:4,19:7,21:9,43:14,49:30,54:34,62:18,64:60,87:24,93:73,95:75,98:79};
  const squareOrder=Array.from({length:10},(_,row)=>{const n=(9-row)*10;return Array.from({length:10},(_,col)=>n+(row%2 ? col+1 : 10-col));}).flat();
  const snakesGame={
    title:'蛇梯棋',kind:'擲骰競速、事件格改變位置',
    players:['輪到玩家 1','輪到玩家 2'],
    rules:[
      '兩人從棋盤外的第 0 格起跑，交替按「擲骰」。骰子幾點就前進幾格，路線沿格號往上，每一列方向相反。',
      '停在梯子起點（↑）要爬到標示的上方格，停在蛇頭（↓）要滑到標示的下方格；只經過不觸發。每回合最多移動一次蛇或梯子。兩人可停在同一格。',
      '擲出 6 不加擲。若擲出的點數會超過 100，這回合不移動。先剛好抵達第 100 格的人勝。'
    ],
    start(){return {turn:0,done:'',pos:[0,0],note:'兩位玩家都在第 0 格，按「擲骰」開始。'};},
    render(s){
      const items=squareOrder.map(n=>'<div aria-label="第 '+n+' 格'+(ladders[n]?'，梯子到第 '+ladders[n]+' 格':snakes[n]?'，蛇到第 '+snakes[n]+' 格':'')+'" class="race-cell race-square '+(ladders[n]?'blue':snakes[n]?'red':'')+'"><strong>'+n+'</strong>'+(ladders[n]?'<span class="note">↑'+ladders[n]+'</span>':snakes[n]?'<span class="note">↓'+snakes[n]+'</span>':'')+'<span class="race-row">'+badges(s.pos,n)+'</span></div>').join('');
      return styles+'<div class="race-info">'+s.pos.map((n,i)=>'<strong><span class="race-seat race-seat-'+i+'" aria-hidden="true">'+(i+1)+'</span> '+who(i)+'：'+n+' 格</strong>').join('')+'</div>'+box(s.note)+'<div class="grid board race-board" style="--cols:10">'+items+'</div>'+controls(button('roll','擲骰',!!s.done,true));
    },
    act(s,a){
      if(s.done||a!=='roll') return;
      const p=s.turn,d=die(),next=s.pos[p]+d;
      s.note=who(p)+'擲出 '+d+'。';
      if(next>100) s.note+=' 超過 100，這回合留在原地。';
      else {
        s.pos[p]=ladders[next]||snakes[next]||next;
        s.note+=ladders[next]?' 從 '+next+' 格爬到 '+s.pos[p]+' 格。':snakes[next]?' 從 '+next+' 格滑到 '+s.pos[p]+' 格。':' 走到第 '+s.pos[p]+' 格。';
      }
      if(s.pos[p]===100){s.done=who(p)+'率先抵達終點！';return s.done;}
      s.turn=1-p; return s.note;
    }
  };
  Object.assign(window.GameBank,{monopoly,snakes:snakesGame});
})();
