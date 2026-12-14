import express from 'express';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {randomBytes,randomInt} from 'node:crypto';
const app=express(),server=createServer(app),io=new Server(server),rooms=new Map();
app.use(express.static('public'));
app.get('/health',(req,res)=>res.json({ok:true,rooms:rooms.size}));
const modes=['reaction','math','colour','number','memory','risk'],colors=['RED','BLUE','GREEN','YELLOW','PURPLE','ORANGE'];
const clean=s=>String(s||'Player').replace(/[<>\x00-\x1f]/g,'').trim().slice(0,18)||'Player';
const all=r=>[...r.players.values()];
const state=r=>({code:r.code,host:r.host,stage:r.stage,round:r.round,rounds:r.rounds,mode:r.game?.mode||null,endsAt:r.endsAt,results:r.results,players:all(r).map(p=>({id:p.id,name:p.name,avatar:p.avatar,score:p.score,connected:!!p.sid,answered:!!p.answered}))});
const emit=r=>io.to(r.code).emit('room',state(r));
const found=s=>{for(const r of rooms.values())for(const p of all(r))if(p.sid===s.id)return [r,p];return null};
const shuffle=a=>{for(let i=a.length-1;i>0;i--){let j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a};
function question(mode){
 if(mode==='math'){let a=randomInt(2,31),b=randomInt(2,20),op=['+','-','×'][randomInt(3)],v=op==='+'?a+b:op==='-'?a-b:a*b,opts=new Set([v]);while(opts.size<4){let n=v+randomInt(-17,18);if(n!==v)opts.add(n)}return {prompt:a+' '+op+' '+b+' = ?',choices:shuffle([...opts].map(String)),answer:String(v)}}
 if(mode==='colour'){let word=colors[randomInt(6)],ink=colors[randomInt(6)];return {prompt:word,ink,choices:colors,answer:ink,helper:'Tap the TEXT colour, not the word!'}}
 if(mode==='number'){let target=randomInt(11,89),opts=new Set([target]);while(opts.size<12)opts.add(randomInt(10,100));return {prompt:'FIND '+target,choices:shuffle([...opts].map(String)),answer:String(target)}}
 if(mode==='memory'){let seq=Array.from({length:randomInt(4,7)},()=>randomInt(1,5));return {prompt:'Memorise the sequence',sequence:seq,answer:seq.join('')}}
 if(mode==='risk')return {prompt:'Choose a vault',choices:['SAFE','BOLD','WILD'],answer:null};
 return {prompt:'WAIT FOR GREEN...',answer:'GO'};
}
function schedule(r,fn,ms){clearTimeout(r.timer);r.timer=setTimeout(fn,ms)}
function startRound(r){r.round++;if(r.round>r.rounds)return finish(r);r.stage='intro';r.results=null;r.answers=new Map();r.game={mode:modes[(r.round-1)%modes.length]};r.endsAt=Date.now()+2500;all(r).forEach(p=>p.answered=false);emit(r);schedule(r,()=>activate(r),2500)}
function activate(r){r.stage='playing';let mode=r.game.mode;r.game={mode,...question(mode),startedAt:Date.now()};r.game.goAt=mode==='reaction'?Date.now()+randomInt(1900,4300):Date.now();let duration=mode==='memory'?12000:mode==='reaction'?10500:mode==='risk'?8500:11000;r.endsAt=Date.now()+duration;emit(r);let q={...r.game};delete q.answer;delete q.sequence;delete q.goAt;io.to(r.code).emit('question',q);
 if(mode==='memory'){io.to(r.code).emit('reveal',{sequence:r.game.sequence});setTimeout(()=>{if(r.stage==='playing'&&r.game.mode==='memory')io.to(r.code).emit('hideMemory')},4000)}
 if(mode==='reaction')setTimeout(()=>{if(r.stage==='playing'&&r.game.mode==='reaction')io.to(r.code).emit('go',{})},r.game.goAt-Date.now());
 schedule(r,()=>endRound(r),duration)
}
function score(r,p,answer){let g=r.game,elapsed=Date.now()-g.startedAt,earned=0,detail='Wrong answer';
 if(g.mode==='risk'){const options={SAFE:[90,90],BOLD:[65,190],WILD:[38,400]},[chance,reward]=options[answer];earned=randomInt(100)<chance?reward:0;detail=earned?'Vault opened!':'Empty vault!'}
 else if(g.mode==='reaction'){if(Date.now()<g.goAt)detail='Too early!';else if(answer==='GO'){earned=Math.max(30,Math.round(300-(Date.now()-g.goAt)/12));detail='Fast reaction!'}}
 else if(answer===g.answer){earned=Math.max(65,Math.round((g.mode==='memory'?290:250)-elapsed/65));detail='Correct!'}
 p.score+=earned;p.answered=true;r.answers.set(p.id,{answer,earned,detail});return {earned,detail};
}
function endRound(r){if(r.stage!=='playing')return;r.stage='results';r.results=all(r).map(p=>({id:p.id,name:p.name,answer:r.answers.get(p.id)?.answer||'—',earned:r.answers.get(p.id)?.earned||0,detail:r.answers.get(p.id)?.detail||'No answer'})).sort((a,b)=>b.earned-a.earned);r.endsAt=Date.now()+4800;io.to(r.code).emit('roundResults',{results:r.results});emit(r);schedule(r,()=>startRound(r),4800)}
function finish(r){r.stage='finished';r.game=null;r.endsAt=0;emit(r);io.to(r.code).emit('gameOver',{leaderboard:all(r).sort((a,b)=>b.score-a.score).map(p=>({id:p.id,name:p.name,avatar:p.avatar,score:p.score}))})}
io.on('connection',socket=>{
 socket.on('create',({name,avatar,rounds}={},ack=()=>{})=>{let code;do{code=randomBytes(3).toString('hex').toUpperCase()}while(rooms.has(code));let id=randomBytes(12).toString('hex'),p={id,name:clean(name),avatar:String(avatar||'🦊').slice(0,4),sid:socket.id,score:0};let r={code,host:id,stage:'lobby',round:0,rounds:[6,12,18].includes(+rounds)?+rounds:6,players:new Map([[id,p]]),endsAt:0,results:null};rooms.set(code,r);socket.join(code);ack({ok:true,code,id});emit(r)});
 socket.on('join',({code,id,name,avatar}={},ack=()=>{})=>{let r=rooms.get(String(code||'').toUpperCase().trim());if(!r)return ack({ok:false,error:'Room not found'});let p=id&&r.players.get(id);if(p){const old=io.sockets.sockets.get(p.sid);if(old&&old.id!==socket.id){old.leave(r.code);old.emit('errorMessage','Session joined elsewhere')}p.sid=socket.id;socket.join(r.code);ack({ok:true,code:r.code,id:p.id});emit(r);if(r.stage==='playing'){let q={...r.game};delete q.answer;delete q.sequence;delete q.goAt;socket.emit('question',q);if(r.game.mode==='reaction'&&Date.now()>=r.game.goAt)socket.emit('go',{});if(r.game.mode==='memory'&&Date.now()-r.game.startedAt>4000)socket.emit('hideMemory')}return}
 if(r.stage!=='lobby')return ack({ok:false,error:'Game in progress; use your original device to reconnect'});if(r.players.size>=12)return ack({ok:false,error:'Room full'});id=randomBytes(12).toString('hex');r.players.set(id,{id,name:clean(name),avatar:String(avatar||'🦊').slice(0,4),sid:socket.id,score:0});socket.join(r.code);ack({ok:true,code:r.code,id});emit(r)});
 socket.on('rounds',n=>{let f=found(socket);if(!f)return;let[r,p]=f;if(r.stage==='lobby'&&p.id===r.host&&[6,12,18].includes(+n)){r.rounds=+n;emit(r)}});
 socket.on('start',()=>{let f=found(socket);if(!f)return;let[r,p]=f;if(p.id!==r.host||r.stage!=='lobby')return;r.round=0;all(r).forEach(x=>x.score=0);startRound(r)});
 socket.on('answer',(value,ack=()=>{})=>{let f=found(socket);if(!f)return ack({ok:false});let[r,p]=f;if(r.stage!=='playing'||p.answered||Date.now()>r.endsAt)return ack({ok:false});let a=String(value??'').slice(0,40),g=r.game;if(g.mode==='reaction'&&a!=='GO'||g.mode==='risk'&&!['SAFE','BOLD','WILD'].includes(a)||['math','colour','number'].includes(g.mode)&&!g.choices.includes(a)||g.mode==='memory'&&!/^\d{1,10}$/.test(a))return ack({ok:false});let result=score(r,p,a);ack({ok:true,...result});emit(r);if(all(r).filter(x=>x.sid).every(x=>x.answered))schedule(r,()=>endRound(r),700)});
 socket.on('restart',()=>{let f=found(socket);if(!f)return;let[r,p]=f;if(r.stage!=='finished'||p.id!==r.host)return;r.stage='lobby';r.round=0;r.game=null;all(r).forEach(x=>{x.score=0;x.answered=false});emit(r)});
 socket.on('disconnect',()=>{let f=found(socket);if(!f)return;let[r,p]=f;p.sid=null;emit(r);setTimeout(()=>{if(p.sid)return;if(r.stage==='lobby'){r.players.delete(p.id);if(r.host===p.id)r.host=all(r)[0]?.id;if(!r.players.size){clearTimeout(r.timer);rooms.delete(r.code)}else emit(r)}},60000)});
});
server.listen(process.env.PORT||3000,()=>console.log('Chaos Club running'));
