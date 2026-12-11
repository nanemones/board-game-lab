/* Original classroom implementations. See CARDS-SOURCES.md for interface references. */
(() => {
  const G=window.GameBank=window.GameBank||{};
  const who=p=>'玩家 '+(p+1);
  function shuffle(list){const a=list.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
  function btn(action,val,display,label,disabled=false,style='',extra=''){
    return '<button type="button" class="cell '+extra+'" data-a="'+action+'" data-v="'+val+'" aria-label="'+label+'"'+(style?' style="'+style+'"':'')+(disabled?' disabled':'')+'>'+display+'</button>';
  }
  const mark=['葉','花','蛙','蟲','鳥','魚','果','種'];
  G.memory={
    title:'記憶翻牌',kind:'記憶 × 配對',
    players:['輪到玩家 1','輪到玩家 2'],
    rules:['準備：16 張卡蓋牌排成 4×4。每種圖記恰好有兩張。玩家 1 先。','輪到你：點兩張尚未配對的卡。兩張相同就得到 1 分；配對成功保留翻開，且你可以再翻一次。','兩張不同，記住位置，再按「蓋回並換人」。同一張不能重複翻。','全部 8 組配對完成時結束，得到較多配對的玩家贏；同分平手。'],
    start(){return {turn:0,deck:shuffle([...mark,...mark]),paired:Array(16).fill(false),picked:[],points:[0,0],done:''};},
    render(s){
      return '<p>玩家 1：'+s.points[0]+' 組　玩家 2：'+s.points[1]+' 組</p><p>'+(!s.done?(s.picked.length===2?'記住兩張的位置，再換人。':(s.picked.length===1?'再翻一張。':'翻開兩張，找相同的圖記。')):'所有卡片都已配對。')+'</p><div class="grid board" style="--cols:4;max-width:28rem">'+s.deck.map((m,i)=>{
        const matched=s.paired[i], revealed=matched||s.picked.includes(i);
        return btn('reveal',i,revealed?m:'？','第 '+(i+1)+' 張'+(revealed?' '+m:' 未翻開'),Boolean(s.done||matched||revealed||s.picked.length===2),matched?'background:#dcfce7;color:#14532d;opacity:1':revealed?'background:#fef3c7;color:#78350f;opacity:1':'');
      }).join('')+'</div>'+(s.picked.length===2?'<p class="actions"><button type="button" class="primary" data-a="pass">蓋回並換人</button></p>':'');
    },
    act(s,a,v){
      if(s.done)return;
      const i=Number(v);
      if(a==='pass'&&s.picked.length===2){s.picked=[];s.turn=1-s.turn;return who(s.turn)+'，輪到你翻牌。';}
      if(a!=='reveal'||!Number.isInteger(i)||i<0||i>15||s.paired[i]||s.picked.length===2||s.picked.includes(i))return;
      s.picked.push(i);
      if(s.picked.length!==2)return;
      const [x,y]=s.picked;
      if(s.deck[x]!==s.deck[y])return '這兩張不同。';
      s.paired[x]=s.paired[y]=true;s.picked=[];s.points[s.turn]++;
      if(s.points[0]+s.points[1]===8)s.done=s.points[0]===s.points[1]?'平手！':who(s.points[0]>s.points[1]?0:1)+'獲勝！';
      return s.done||'配對成功，再翻一次！';
    }
  };
  const span=n=>Array.from({length:n},(_,i)=>i+1);
  const lines=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  G.bingo={
    title:'賓果',kind:'叫號 × 連線',
    players:['輪到玩家 1','輪到玩家 2'],
    rules:['這是課堂雙人 3×3 版。每人一張不同排列的卡，從 1 至 12 挑 9 個不重複的數字填入。沒有免費格。','玩家 1 先抽號。每回合只抽 1 個，所有抽過的號碼都留在畫面上。','抽完後，兩位玩家都能點自己的卡，標記任何已經叫過的號碼。沒有叫過不能標記；再次點擊可以取消。','按「檢查連線並換人」才結算。先在自己的卡完成任一橫、直或斜線就贏；同一回合同時達成則平手。若全數抽完仍沒有連線，可繼續補標再檢查。'],
    start(){return {turn:0,deck:shuffle(span(12)),cards:[shuffle(span(12)).slice(0,9),shuffle(span(12)).slice(0,9)],marked:[[],[]],called:[],phase:'draw',done:''};},
    render(s){
      return '<p>已叫號碼：'+(s.called.length?s.called.join('、'):'尚未抽號')+'</p><p>'+(!s.done?(s.phase==='draw'?'先抽一個號碼。':'兩張卡都能標記，再一起檢查連線。'):'本局結束。')+'</p><div style="display:flex;flex-wrap:wrap;gap:1rem">'+s.cards.map((card,p)=>'<section style="flex:1 1 12rem;min-width:0"><h3>'+who(p)+'</h3><div class="grid board" style="--cols:3;max-width:18rem">'+card.map((n,i)=>{
        const on=s.marked[p].includes(i),ok=s.called.includes(n);
        return btn('mark',p*10+i,n,who(p)+' 第 '+(i+1)+' 格 '+n+(on?' 已標記':''),Boolean(s.done||!ok||s.phase!=='mark'),on?'background:#bbf7d0;color:#14532d;opacity:1':'');
      }).join('')+'</div></section>').join('')+'</div>'+(!s.done?'<p class="actions"><button type="button" class="primary" data-a="'+(s.phase==='draw'?'draw':'settle')+'">'+(s.phase==='draw'?'抽號':'檢查連線並換人')+'</button></p>':'');
    },
    act(s,a,v){
      if(s.done)return;
      if(a==='draw'&&s.phase==='draw'&&s.deck.length){const n=s.deck.pop();s.called.push(n);s.phase='mark';return '抽到 '+n+'。兩張卡都可以標記。';}
      if(a==='mark'&&s.phase==='mark'){
        const x=Number(v),p=Math.floor(x/10),i=x%10;
        if(!Number.isInteger(x)||!s.cards[p]||!s.called.includes(s.cards[p][i]))return;
        s.marked[p]=s.marked[p].includes(i)?s.marked[p].filter(j=>j!==i):[...s.marked[p],i];return;
      }
      if(a==='settle'&&s.phase==='mark'){
        const win=s.marked.map(m=>lines.some(line=>line.every(i=>m.includes(i))));
        if(win[0]||win[1])return s.done=win.every(Boolean)?'兩位同時賓果，平手！':who(win[0]?0:1)+'賓果！';
        if(!s.deck.length)return '號碼已全抽出。補上你們漏標的數字，再檢查。';
        s.phase='draw';s.turn=1-s.turn;return who(s.turn)+'抽下一個號碼。';
      }
    }
  };
  const colors=['紅','黃','綠','藍'], bg=['#fee2e2','#fef08a','#dcfce7','#dbeafe'];
  const actionLabel={skip:'跳過',rev:'反轉',draw2:'抽二',wild:'變色',draw4:'變色抽四'};
  const cardName=c=>(c.color<0?'':colors[c.color]+' ')+(actionLabel[c.face]??c.face);
  const cardView=c=>cardName(c);
  const deck=()=>{
    const list=[];
    for(let c=0;c<4;c++){
      list.push({color:c,face:'0'});
      for(const face of ['1','2','3','4','5','6','7','8','9','skip','rev','draw2'])list.push({color:c,face},{color:c,face});
    }
    for(let i=0;i<4;i++)list.push({color:-1,face:'wild'},{color:-1,face:'draw4'});
    return shuffle(list);
  };
  const top=s=>s.pile[s.pile.length-1];
  function playOK(s,c){return c.face==='draw4'?!s.hands[s.turn].some(k=>k.color===s.color):c.color<0||c.color===s.color||c.face===top(s).face;}
  function draw(s,p,n){
    let count=0;
    for(let i=0;i<n;i++){
      if(!s.deck.length&&s.pile.length>1)s.deck=shuffle(s.pile.splice(0,s.pile.length-1));
      if(s.deck.length){s.hands[p].push(s.deck.pop());count++;}
    }
    return count;
  }
  function finishPlay(s,c){
    const p=s.turn,q=1-p;
    if(c.face==='draw2')draw(s,q,2);
    if(c.face==='draw4')draw(s,q,4);
    if(!s.hands[p].length)return s.done=who(p)+'率先出完牌，獲勝！';
    const keeps=['skip','rev','draw2','draw4'].includes(c.face),uno=s.hands[p].length===1?' 剩 1 張！':'';
    s.turn=keeps?p:q;
    if (c.face==='draw2'||c.face==='draw4')return who(q)+'抽牌並跳過。'+uno;
    if(keeps)return who(q)+'跳過。'+uno;
    return uno||who(s.turn)+'，換你出牌。';
  }
  G.uno={
    title:'UNO（配色出牌）',kind:'手牌管理 × 顏色與符號',
    players:['輪到玩家 1','輪到玩家 2'],
    rules:['準備：雙方各發 7 張；翻出一張數字牌當起始牌，玩家 1 先。畫面只顯示當前玩家的手牌；一人可直接切換角色操作。','輪到你：可以出同顏色、同數字或同功能符號的牌，也可用變色牌。按一張亮起的牌就能出牌。','也可以不出牌，改按「抽 1 張」。若新抽的那張可出，可立即打出；也可以按「保留並換人」。抽完不能改出原本手上的牌。牌庫用完就洗回除了最上面一張以外的棄牌。','跳過、反轉：雙人局對手都跳過一次。抽二：對手抽 2 張並跳過。不能疊加抽牌懲罰。','變色：選下一個顏色後換人。變色抽四：只有手上沒有目前顏色時才能出；選色後對手抽 4 張並跳過，不另設質疑。','本版是單局練習。剩 1 張會自動顯示，不必喊牌；出完即獲勝。無加總計分。'],
    start(){
      const s={turn:0,deck:deck(),pile:[],hands:[[],[]],color:0,drawn:-1,pending:'',done:''};
      draw(s,0,7);draw(s,1,7);
      const at=s.deck.findIndex(c=>/^\d$/.test(c.face));const [c]=s.deck.splice(at,1);s.pile=[c];s.color=c.color;return s;
    },
    render(s){
      const hand=s.hands[s.turn];
      const status=s.pending?'選一個顏色再繼續。':s.drawn>=0?'可出剛抽的牌，或保留它並換人。':'點選亮起的可出手牌，或抽 1 張。';
      const topCard=top(s);
      return '<p>牌堆頂：<strong class="uno-swatch" style="background:'+(bg[topCard.color]||'#f3e8ff')+'">'+cardName(topCard)+'</strong>　目前顏色：<strong class="uno-swatch" style="background:'+bg[s.color]+'">'+colors[s.color]+'</strong></p><p>玩家 1：'+s.hands[0].length+' 張　玩家 2：'+s.hands[1].length+' 張</p><p>'+(!s.done?status:'本局結束。')+'</p><div class="grid board" style="--cols:4;max-width:42rem">'+hand.map((c,i)=>{
        const disabled=Boolean(s.done||s.pending||!playOK(s,c)||(s.drawn>=0&&s.drawn!==i));
        return btn('play',i,cardView(c),cardName(c)+(disabled?'（目前不可出）':'（可出）'),disabled,'min-height:3.25rem;padding:.25rem;background:'+(bg[c.color]||'#f3e8ff')+';color:#1e293b;font-size:clamp(.84rem,2.5vw,1.05rem);aspect-ratio:auto;'+(disabled?'opacity:.42':'border:2px solid #1b6654;box-shadow:0 2px 6px rgba(21,62,52,.18);font-weight:700'));
      }).join('')+'</div>'+(!s.done?(s.pending?'<p class="actions">'+colors.map((c,i)=>'<button type="button" data-a="color" data-v="'+i+'" style="background:'+bg[i]+';color:#1e293b;font-weight:700">'+c+'色</button>').join('')+'</p>':'<p class="actions"><button type="button" data-a="'+(s.drawn>=0?'pass':'draw')+'">'+(s.drawn>=0?'保留並換人':'抽 1 張')+'</button></p>'):'');
    },
    act(s,a,v){
      if(s.done)return;
      const n=Number(v);
      if(s.pending){
        if(a!=='color'||!Number.isInteger(n)||n<0||n>3)return;
        s.color=n;s.pending='';return finishPlay(s,top(s));
      }
      if(a==='pass'&&s.drawn>=0){s.drawn=-1;s.turn=1-s.turn;return who(s.turn)+'，換你。';}
      if(a==='draw'&&s.drawn<0){
        const hand=s.hands[s.turn];if(!draw(s,s.turn,1)){s.turn=1-s.turn;return '沒有可抽的牌，本次換人。';}
        const i=hand.length-1;
        if(playOK(s,hand[i])){s.drawn=i;return '抽到 '+cardName(hand[i])+'，可以出這張。';}
        s.turn=1-s.turn;return '抽到 '+cardName(hand[i])+'，不能出，換人。';
      }
      if(a!=='play'||!Number.isInteger(n)||(s.drawn>=0&&s.drawn!==n))return;
      const hand=s.hands[s.turn], c=hand[n];
      if(!c||!playOK(s,c))return;
      hand.splice(n,1);s.pile.push(c);s.drawn=-1;
      if(c.color<0&&hand.length){s.pending=c.face;return '請選下一個顏色。';}
      if(c.color>=0)s.color=c.color;return finishPlay(s,c);
    }
  };
})();
