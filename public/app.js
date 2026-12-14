const s=io({reconnection:true}),$=id=>document.getElementById(id),avatars=['🎩','🦊','🐸','🐺','👑','🐼','🐱','🦄','🦉','🤖'];
let icon='🎩',myId=null,code=null,state=null,choice=null,bet=50,lastRound=0;
const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function toast(message){$('toast').textContent=message;$('toast').classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').classList.remove('show'),3300)}
function show(section){['home','lobby','game','finish'].forEach(id=>$(id).classList.toggle('hide',id!==section))}
for(const value of avatars){const b=document.createElement('button');b.textContent=value;b.setAttribute('aria-label','Avatar '+value);b.className=value===icon?'selected':'';b.onclick=()=>{icon=value;document.querySelectorAll('.avatars button').forEach(x=>x.classList.toggle('selected',x===b))};$('avatars').append(b)}
$('name').value=localStorage.getItem('paradiseName')||'';
const invite=new URLSearchParams(location.search).get('room');if(invite)$('code').value=invite.toUpperCase().slice(0,6);
function connectRoom(action){const name=$('name').value.trim()||'Guest';localStorage.setItem('paradiseName',name);let details={name,avatar:icon};if(action==='join'){details.code=$('code').value.trim().toUpperCase();if(details.code.length!==6)return toast('Enter your room code')}
 s.emit(action,details,r=>{if(!r?.ok)return toast(r?.error||'Connection failed');myId=r.id;code=r.code;localStorage.setItem('paradiseSession',JSON.stringify({id:myId,code}));history.replaceState(null,'','?room='+code);show('lobby')})}
$('create').onclick=()=>connectRoom('create');$('join').onclick=()=>connectRoom('join');$('code').onkeydown=e=>{if(e.key==='Enter')connectRoom('join')};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(location.origin+'/?room='+code);toast('Invite link copied')}catch{toast('Share code '+code)}};
$('start').onclick=()=>s.emit('start');$('again').onclick=()=>s.emit('again');
document.querySelectorAll('[data-rounds]').forEach(b=>b.onclick=()=>s.emit('rounds',Number(b.dataset.rounds)));
function playersHTML(players){return players.map(p=>'<div class="person"><span>'+safe(p.avatar)+'</span>'+safe(p.name)+(p.id===state.host?'<small>👑 HOST</small>':'')+(!p.connected?'<small>OFFLINE</small>':'')+'</div>').join('')}
function render(r){const previous=state;state=r;code=r.code;const me=r.players.find(p=>p.id===myId),host=r.host===myId;
 if(r.stage==='lobby'){show('lobby');$('roomcode').textContent=r.code;$('count').textContent=r.players.length+'/12';$('players').innerHTML=playersHTML(r.players);$('settings').classList.toggle('hide',!host);$('start').classList.toggle('hide',!host);$('waiting').classList.toggle('hide',host);document.querySelectorAll('[data-rounds]').forEach(b=>b.classList.toggle('selected',+b.dataset.rounds===r.rounds));return}
 if(r.stage==='finished'){show('finish');$('again').classList.toggle('hide',!host);$('finishwait').classList.toggle('hide',host);renderFinish(r);return}
 show('game');$('roundLabel').textContent='ROUND '+r.round+' / '+r.rounds;$('modeTitle').textContent={dice:'DICE DUEL',highlow:'HIGH OR LOW',wheel:'FORTUNE WHEEL',vault:'TREASURE VAULT'}[r.mode]||'THE PARADISE TABLE';
 $('balance').textContent=(me?.chips??0).toLocaleString();$('scores').innerHTML=[...r.players].sort((a,b)=>b.chips-a.chips).map(p=>'<div class="score">'+safe(p.avatar)+' '+safe(p.name)+' <b>'+p.chips.toLocaleString()+'</b> '+(p.locked?'✓':'')+'</div>').join('');
 if(r.stage==='results'){renderResults(r);return}
 if(r.round!==lastRound||previous?.stage!=='playing'){lastRound=r.round;choice=null;bet=50;renderGame()}
 if(me?.locked){$('submit').disabled=true;$('submit').textContent='CHOICE LOCKED ✓'}else{$('submit').disabled=false;$('submit').textContent='LOCK IN CHOICE →'}
 for(const b of document.querySelectorAll('[data-bet]'))b.disabled=+b.dataset.bet>(me?.chips??0);
}
function renderGame(){if(!state)return;const mode=state.mode;
 $('roundresults').classList.add('hide');$('choices').classList.remove('hide');$('betrow').classList.remove('hide');$('submit').classList.remove('hide');
 const title={dice:'PREDICT THE DICE TOTAL',highlow:'HIGH OR LOW?',wheel:'PICK THE WINNING SEGMENT',vault:'CHOOSE THE HIDDEN TREASURE'}[mode];
 const info={dice:'Two dice will roll. An exact match pays 5× your chips.',highlow:'A card from 1–13 will appear. High is 8–13. Low is 1–7. Correct picks pay 2×.',wheel:'One of six numbered segments wins. An exact match pays 5×.',vault:'One of four vaults contains treasure. The correct choice pays 4×.'}[mode];
 $('prompt').textContent=title;$('instructions').textContent=info;
 const options=mode==='dice'?[2,3,4,5,6,7,8,9,10,11,12]:mode==='highlow'?['HIGH','LOW']:mode==='wheel'?[0,1,2,3,4,5]:[0,1,2,3];
 $('choices').innerHTML='';for(const val of options){let b=document.createElement('button');b.textContent=mode==='vault'?'🔒 '+(val+1):mode==='wheel'?'✦ '+(val+1):val;b.onclick=()=>{choice=val;document.querySelectorAll('#choices button').forEach(x=>x.classList.toggle('selected',x===b))};$('choices').append(b)}
 document.querySelectorAll('[data-bet]').forEach(b=>b.classList.toggle('selected',+b.dataset.bet===bet));
}
document.querySelectorAll('[data-bet]').forEach(b=>b.onclick=()=>{bet=+b.dataset.bet;document.querySelectorAll('[data-bet]').forEach(x=>x.classList.toggle('selected',x===b))});
$('submit').onclick=()=>{if(choice===null)return toast('Choose an answer first');s.emit('pick',{choice,bet},r=>{if(!r?.ok)return toast(r?.error||'Cannot lock choice');$('submit').disabled=true;$('submit').textContent='CHOICE LOCKED ✓';toast('Your prediction is locked')})};
function renderResults(r){$('choices').classList.add('hide');$('betrow').classList.add('hide');$('submit').classList.add('hide');$('roundresults').classList.remove('hide');
 let reveal=r.mode==='dice'?r.draw?.target:r.mode==='highlow'?r.draw?.card:r.mode==='wheel'?Number(r.draw?.segment)+1:Number(r.draw?.treasure)+1;
 $('prompt').textContent='ROUND RESULTS';$('instructions').textContent=r.mode==='highlow'?'Revealed card':'Winning result';
 $('roundresults').innerHTML='<div class="reveal">'+safe(reveal)+'</div>'+r.results.map((p,i)=>'<div class="resultrow"><span>'+safe(p.avatar)+' '+safe(p.name)+' · '+(p.bet?'PICK '+safe(p.guess):'NO PICK')+'</span><strong>'+(p.net>=0?'+':'')+p.net+' CHIPS</strong></div>').join('')}
function renderFinish(r){const ranking=[...r.players].sort((a,b)=>b.chips-a.chips),winner=ranking[0];if(!winner)return;
 $('winner').innerHTML='<div class="cup">🏆</div><h2>'+safe(winner.avatar)+' '+safe(winner.name)+'</h2><p>'+winner.chips.toLocaleString()+' FICTIONAL CHIPS</p>';
 $('leaderboard').innerHTML=ranking.map((p,i)=>'<div class="leaderrow"><span>'+(['🥇','🥈','🥉'][i]||'#'+(i+1))+' '+safe(p.avatar)+' '+safe(p.name)+'</span><strong>'+p.chips.toLocaleString()+'</strong></div>').join('')}
s.on('state',render);s.on('notice',toast);s.on('sessionMoved',()=>{toast('This session moved to another device');localStorage.removeItem('paradiseSession');show('home')});
setInterval(()=>{if(!state||!['playing','results'].includes(state.stage))return;let ms=Math.max(0,state.endsAt-Date.now()),duration=state.stage==='results'?6500:16000;$('clock').textContent=(ms/1000).toFixed(1);$('bar').style.width=Math.min(100,100*ms/duration)+'%'},100);
s.on('connect',()=>{let old;try{old=JSON.parse(localStorage.getItem('paradiseSession')||'null')}catch{}
 if(old?.code&&old?.id)s.emit('join',{code:old.code,id:old.id,name:localStorage.getItem('paradiseName')},r=>{if(!r?.ok){localStorage.removeItem('paradiseSession');return}myId=r.id;code=r.code})});
