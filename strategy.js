/* Rule engines: chess.js 1.4.0 (Jeff Hlywa) and xiangqi.js (lengyanyu258):
   see vendor matching BSD-2-Clause notices. Original classroom interface. */
(() => {
  'use strict';
  const bank=window.GameBank ||= {};
  const western=['白','黑'], eastern=['紅','黑'];
  const names={p:'兵',n:'馬',b:'象',r:'車',q:'后',k:'王'};
  const icon={w:{p:'♙',n:'♘',b:'♗',r:'♖',q:'♕',k:'♔'},b:{p:'♟',n:'♞',b:'♝',r:'♜',q:'♛',k:'♚'}};
  const xq={r:{p:'兵',n:'傌',b:'相',r:'俥',c:'炮',k:'帥',a:'仕'},b:{p:'卒',n:'馬',b:'象',r:'車',c:'砲',k:'將',a:'士'}};
  const next=(g,e)=>g.turn()===(e?'r':'w')?0:1;
  const chk=(g,e)=>e?g.in_check():g.isCheck();
  const moves=(g,square)=>g.moves({verbose:true,...(square?{square}:{})});
  const start=e=>{const Engine=e?(window.EcoXiangqi||(typeof Xiangqi==='function'?Xiangqi:null)):window.EcoChess;return {g:Engine?new Engine():null,turn:0,selected:null,last:null,promotion:null,done:''};};
  function play(s,move,e){
    const g=s.g;
    if(e)g.move({from:move.from,to:move.to});
    else g.move({from:move.from,to:move.to,...(move.promotion?{promotion:move.promotion}:{})});
    s.last=[move.from,move.to];s.promotion=null;s.selected=null;s.turn=next(g,e);
    const resultNames=e?eastern:western;
    if(e){
      if(!g.moves().length)s.done=(chk(g,true)?'將死！':'困斃！')+resultNames[1-s.turn]+'方獲勝。';
      else if(g.in_threefold_repetition())s.done='同一局面出現三次，這個教學版判和。';
      else if(g.in_draw())s.done='棋局和棋。';
    }else{
      if(g.isCheckmate())s.done='將死！'+resultNames[1-s.turn]+'方獲勝。';
      else if(g.isStalemate())s.done='無合法走法但沒有被將軍，逼和。';
      else if(g.isInsufficientMaterial())s.done='剩下的棋子不能完成將死，和棋。';
      else if(g.isThreefoldRepetition())s.done='相同局面第三次出現，和棋。';
      else if(g.isDrawByFiftyMoves())s.done='雙方各走五十步都沒吃子或走兵，和棋。';
    }
  }
  function act(s,a,v,e){
    if(s.done||!s.g)return;
    if(a==='agree'){s.done='雙方同意，和棋。';return;}
    if(a==='promote'&&s.promotion){const m=s.promotion.find(x=>x.promotion===v);if(m)play(s,m,false);return;}
    if(a==='cancel'){s.promotion=null;return;}
    if(a!=='square'||s.promotion)return;
    if(v===s.selected){s.selected=null;return;}
    const options=s.selected?moves(s.g,s.selected).filter(m=>m.to===v):[];
    if(options.length>1&&!e){s.promotion=options;return;}
    if(options.length){play(s,options[0],e);return;}
    const p=s.g.get(v);if(p?.color===s.g.turn())s.selected=v;
  }
  function render(s,e){
    if(!s.g)return '<p role="alert">棋局規則檔沒有載入，請重新整理頁面。</p>';
    const n=e?9:8, height=e?10:8, files=e?'abcdefghi':'abcdefgh', mnames=e?eastern:western;
    const available=new Set(s.selected?moves(s.g,s.selected).map(m=>m.to):[]);
    const status=s.done||(chk(s.g,e)?mnames[s.turn]+'方被將軍！':'輪到'+mnames[s.turn]+'方。');
    const prompt=s.promotion?'選擇升變的棋子。':s.selected?(available.size?'點標示的格子，完成這一步。':'這枚棋子目前不能動，換一枚試試。'):'先點自己的棋子，再點可走到的位置。';
    const controls=s.promotion?'<div class="actions" aria-label="升變選擇">'+['q','r','b','n'].map(k=>'<button type="button" data-a="promote" data-v="'+k+'">'+names[k]+'</button>').join('')+'<button type="button" data-a="cancel">返回</button></div>':'';
    const cells=Array.from({length:n*height},(_,i)=>{
      const r=Math.floor(i/n),c=i%n,sq=files[c]+(e?9-r:8-r),p=s.g.get(sq);
      const own=p?.color===s.g.turn(),chosen=s.selected===sq,legal=available.has(sq);
      const text=p?(e?xq:icon)[p.color][p.type]:'';
      const actual=e?(p?.color==='r'?'紅方':'黑方')+text:(p?.color==='w'?'白方':'黑方')+names[p?.type];
      const label=sq+(p?'，'+actual:'，空位')+(legal?'，可走到':'')+(chosen?'，已選定':'');
      const bg=e?((r===4||r===5)?'#c9ded5':((r<3||r>6)&&c>=3&&c<=5?'#efcf9b':'#f7e2bb')):(r+c)%2?'#8caa98':'#f1edd9';
      const color=e?(p?.color==='r'?'#a11222':'#121d29'):'#121d29';
      const border=chosen?'inset 0 0 0 4px #da8f11':legal?'inset 0 0 0 3px #22794b':s.last?.includes(sq)?'inset 0 0 0 2px #55866a':'none';
      const token=e&&p?'<span aria-hidden="true" style="width:86%;height:86%;border:1px solid currentColor;border-radius:100%;background:#fff7e5;display:grid;place-items:center;margin:auto">'+text+'</span>':text;
      return '<button type="button" class="cell" data-a="square" data-v="'+sq+'" aria-label="'+label+'" aria-pressed="'+chosen+'" '+((s.done||s.promotion||(!own&&!legal))?'disabled':'')+' style="background:'+bg+';color:'+color+';box-shadow:'+border+';min-width:0;min-height:0;aspect-ratio:1;padding:0;opacity:1;line-height:1;font-size:clamp(.75rem,'+(e?'4vw':'5vw')+',2rem)">'+(token||(legal?'<span aria-hidden="true">·</span>':''))+'</button>';
    });
    return '<p aria-live="polite"><strong>'+status+'</strong>'+(s.done?'':' '+prompt)+'</p>'+controls+'<div class="grid board" style="--cols:'+n+';max-width: min(100%, 35rem)">'+cells.join('')+'</div>'+(!s.done?(e?'<p>淺青色兩排隔著楚河漢界，中間深色三列是雙方的九宮區。</p>':'')+'<details><summary>其他操作</summary><button type="button" data-a="agree" aria-label="雙方同意和棋">雙方同意和棋</button></details>':'');
  }
  bank.chess={
    title:'西洋棋',kind:'棋子走法・將死',
    rules:[
      '開局：白方先下；網頁由同一個人輪流操控兩方。目標是將死對方的王。不會真的吃掉對方的王。',
      '輪到你：點自己的棋子，棋盤會標出可到的位置；再點其中一格。可以吃掉落點上的對手棋子，不能吃自己的棋子。王若被攻擊（將軍），這一步必須解除。',
      '王往任一方向走一格。后沿橫、直、斜任一方向走；車沿橫或直走；象沿斜線走。都不能越過棋子。馬走日字，可跳過棋子。',
      '兵通常向前一格，起步且路上無棋時也可走兩格。兵只向前斜一格吃子。若敵兵剛從起始位走兩格，停在己方兵旁邊，己兵可在緊接的一步以吃過路兵方式斜入它剛經過的格子。',
      '兵走到底線時，選擇升成后、車、象或馬。沒有王車移動紀錄，而且中間無棋時，可把王向該車方向移兩格進行王車易位；王不能正在被將軍，也不能經過或停在被攻擊的格子。',
      '將軍且對方無合法解法時獲勝。對方無合法走法但未被將軍、子力不足、雙方同意，都可和棋。此網頁把三次重複與連續五十回合無兵移動或吃子直接判和。'
    ],
    start:()=>start(false),render:s=>render(s,false),act:(s,a,v)=>act(s,a,v,false)
  };
  bank.xiangqi={
    title:'象棋',kind:'棋子走法・將死或困斃',
    rules:[
      '開局：紅方先下，輪流一步。棋子落在棋線交點。棋盤中間是楚河漢界，兩端的中央 3×3 格是九宮。',
      '輪到你：點自己的棋子，再點合法位置。落在對手棋的位置就是吃子。不可以讓自己的帥／將留下來被攻擊，也不可以讓帥、將在同一條直線上無棋相隔。',
      '帥／將只在九宮內直走一格；仕／士只在九宮內斜走一格。相／象沿斜線走兩格，不能過河，中間若有棋就不能走。',
      '車可以橫直走不限格數，不能跨棋。馬走日字，若先走的第一格有棋，該方向就不能走（蹩馬腳）。炮不吃子時像車；吃子時，中間必須恰好隔一枚任一方的棋。',
      '兵／卒每次前進一格，過河後可以左右走一格，永遠不能倒退。',
      '對方被將軍且無法解開叫將死。就算未被將軍，沒棋可走也輸（困斃）。本教學版同一局面第三次出現判和，不另裁定正式賽的長將或長捉；雙方也可同意和棋。'
    ],
    start:()=>start(true),render:s=>render(s,true),act:(s,a,v)=>act(s,a,v,true)
  };
})();
