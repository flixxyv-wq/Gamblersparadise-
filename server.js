import express from 'express';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {randomBytes,randomInt} from 'node:crypto';
const app=express(),http=createServer(app),io=new Server(http),rooms=new Map();
app.use(express.static('public'));app.get('/health',(_,res)=>res.json({ok:true}));
const modes=['twentyone'];
const token=()=>randomBytes(18).toString('hex'), card=()=>({rank:randomInt(1,14),suit:['♠','♥','♣','♦'][randomInt(4)]});
const players=r=>[...r.players.values()], connected=r=>players(r).filter(p=>p.sid);
const total=cards=>cards.reduce((n,c)=>n+Math.min(10,c.rank),0);
function bjTotal(cards){let n=total(cards);if(cards.some(c=>c.rank===1)&&n+10<=21)n+=10;return n}
function shoe(){const cards=[];for(let d=0;d<6;d++)for(const suit of ['♠','♥','♣','♦'])for(let rank=1;rank<=13;rank++)cards.push({rank,suit});for(let i=cards.length-1;i>0;i--){const j=randomInt(i+1);[cards[i],cards[j]]=[cards[j],cards[i]]}return cards}
function draw(r){if(!r.shoe?.length)r.shoe=shoe();return r.shoe.pop()}
function bjNatural(cards){return cards.length===2&&bjTotal(cards)===21}
function question(){return {prompt:'Hit or stand.',options:['Hit','Stand','Double','Split']}}
function actions(p){if(p.locked)return [];const h=p.hands[p.active];return ['Hit','Stand',...(h.length===2?['Double']:[]),...(p.hands.length===1&&h.length===2&&Math.min(10,h[0].rank)===Math.min(10,h[1].rank)?['Split']:[])]}
function advance(p){p.active++;p.locked=p.active>=p.hands.length;if(!p.locked&&bjTotal(p.hands[p.active])===21)advance(p)}
function state(r){const q=r.q?{...r.q}:null;if(q)delete q.answer;if(r.mode==='twentyone'&&q){q.dealer=r.stage==='playing'?[r.dealer[0],null]:r.dealer;q.dealerTotal=r.stage==='playing'?null:bjTotal(r.dealer);q.hands=players(r).map(p=>({id:p.id,cards:p.hands[Math.min(p.active,p.hands.length-1)],total:bjTotal(p.hands[Math.min(p.active,p.hands.length-1)]),hands:p.hands.map(h=>({cards:h,total:bjTotal(h)})),active:p.active,actions:r.stage==='playing'?actions(p):[]}));}return {code:r.code,host:r.host,mode:r.mode,stage:r.stage,round:r.round,rounds:r.rounds,endsAt:r.endsAt,q,results:r.results,players:players(r).map(({id,name,score,sid,locked})=>({id,name,score,connected:!!sid,locked}))}}
const emit=r=>io.to(r.code).emit('state',state(r));
function settle(r){if(r.stage!=='playing')return;clearTimeout(r.timer);r.stage='results';if(r.mode==='twentyone'){while(bjTotal(r.dealer)<17)r.dealer.push(draw(r));const d=bjTotal(r.dealer);r.results=players(r).map(p=>{const outcomes=p.hands.map(h=>{const n=bjTotal(h),natural=p.hands.length===1&&bjNatural(h),dn=bjNatural(r.dealer);return n>21?'Bust':natural&&dn?'Draw':natural?'Blackjack':dn?'Dealer wins':d>21||n>d?'Win':n===d?'Draw':'Dealer wins'});const outcome=outcomes.join(' / ');const correct=outcomes.some(x=>x==='Win'||x==='Blackjack');if(correct)p.score+=100;return {id:p.id,name:p.name,correct,score:p.score,outcome}})}else r.results=players(r).map(p=>{const correct=p.pick===r.q.answer;if(correct)p.score+=100;return {id:p.id,name:p.name,correct,score:p.score}});r.endsAt=Date.now()+4500;emit(r);r.timer=setTimeout(()=>next(r),4500)}
function next(r){clearTimeout(r.timer);if(r.round>=r.rounds){r.stage='finished';r.endsAt=null;emit(r);return}r.round++;r.stage='playing';r.q=r.mode==='twentyone'?{prompt:'Hit or stand. Get closer to 21 than the dealer.',options:['Hit','Stand','Double','Split']}:question(r.mode);if(r.mode==='twentyone'){if(!r.shoe||r.shoe.length<100)r.shoe=shoe();r.dealer=[draw(r),draw(r)]};r.results=[];const duration=r.mode==='twentyone'?35000:18000;r.endsAt=Date.now()+duration;for(const p of players(r)){p.locked=false;p.pick=null;if(r.mode==='twentyone'){p.hands=[[draw(r),draw(r)]];p.active=0;p.locked=bjTotal(p.hands[0])===21}}emit(r);r.timer=setTimeout(()=>settle(r),duration);if(r.mode==='twentyone'&&(bjNatural(r.dealer)||connected(r).every(p=>p.locked)))settle(r)}
function locate(s){for(const r of rooms.values())for(const p of players(r))if(p.sid===s.id)return {r,p}}
const err=(ack,error)=>ack?.({ok:false,error});
function attach(s,r,p,ack){const old=io.sockets.sockets.get(p.sid);if(old&&old!==s)old.leave(r.code);p.sid=s.id;s.join(r.code);ack?.({ok:true,code:r.code,id:p.id,secret:p.secret});emit(r)}
function make(name){return {id:token(),secret:token(),name:String(name||'Guest').trim().slice(0,18)||'Guest',score:0,locked:false,pick:null,sid:null}}
io.on('connection',s=>{
 s.on('create',({name}={},ack)=>{if(locate(s))return err(ack,'Already in a room');let code;do{code=randomBytes(3).toString('hex').toUpperCase()}while(rooms.has(code));const p=make(name),r={code,host:p.id,players:new Map([[p.id,p]]),mode:'twentyone',stage:'lobby',round:0,rounds:8,q:null,results:[]};rooms.set(code,r);attach(s,r,p,ack)});
 s.on('join',({code,name,id,secret}={},ack)=>{const r=rooms.get(String(code||'').toUpperCase());if(!r)return err(ack,'Room not found');const p=r.players.get(id);if(p&&p.secret===secret)return attach(s,r,p,ack);if(locate(s)||r.stage!=='lobby'||r.players.size>=12)return err(ack,'Room unavailable');const n=make(name);r.players.set(n.id,n);attach(s,r,n,ack)});
 s.on('settings',({mode,rounds}={})=>{const f=locate(s);if(!f||f.p.id!==f.r.host||f.r.stage!=='lobby')return;if(modes.includes(mode))f.r.mode=mode;if([4,8,12,16].includes(rounds))f.r.rounds=rounds;emit(f.r)});
 s.on('start',()=>{const f=locate(s);if(!f||f.p.id!==f.r.host||f.r.stage!=='lobby'||connected(f.r).length<2)return;f.r.round=0;for(const p of players(f.r))p.score=0;next(f.r)});
 s.on('pick',({choice}={},ack)=>{const f=locate(s);if(!f||f.r.stage!=='playing'||f.p.locked||Date.now()>f.r.endsAt||!actions(f.p).includes(choice))return err(ack,'Choice unavailable');if(f.r.mode==='twentyone'){const p=f.p,h=p.hands[p.active];if(choice==='Split'){p.hands=[[h[0],draw(f.r)],[h[1],draw(f.r)]];p.active=0;if(h[0].rank===1){p.active=2;p.locked=true}else if(bjTotal(p.hands[0])===21)advance(p)}else if(choice==='Stand')advance(p);else{h.push(draw(f.r));if(choice==='Double'||bjTotal(h)>=21)advance(p)}}else{f.p.pick=choice;f.p.locked=true;}ack?.({ok:true});emit(f.r);if(connected(f.r).every(p=>p.locked))settle(f.r)});
 s.on('again',()=>{const f=locate(s);if(!f||f.p.id!==f.r.host||f.r.stage!=='finished')return;f.r.stage='lobby';f.r.round=0;f.r.q=null;f.r.results=[];for(const p of players(f.r)){p.score=0;p.locked=false}emit(f.r)});
 s.on('disconnect',()=>{const f=locate(s);if(!f)return;f.p.sid=null;emit(f.r);setTimeout(()=>{if(f.p.sid)return;if(!connected(f.r).length){clearTimeout(f.r.timer);rooms.delete(f.r.code);return}if(f.r.stage==='lobby'){f.r.players.delete(f.p.id);if(f.r.host===f.p.id)f.r.host=connected(f.r)[0].id;emit(f.r)}},120000)});
});http.listen(process.env.PORT||3000);
