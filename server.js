import express from 'express';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {randomBytes,randomInt} from 'node:crypto';
const app=express(),http=createServer(app),io=new Server(http),rooms=new Map();
app.use(express.static('public'));app.get('/health',(_,res)=>res.json({ok:true}));
const modes=['twentyone','compare','poker','dice','wheel','memory'];
const token=()=>randomBytes(18).toString('hex'), card=()=>({rank:randomInt(1,14),suit:['♠','♥','♣','♦'][randomInt(4)]});
const players=r=>[...r.players.values()], connected=r=>players(r).filter(p=>p.sid);
const total=cards=>cards.reduce((n,c)=>n+Math.min(10,c.rank),0);
function bjTotal(cards){let n=total(cards);if(cards.some(c=>c.rank===1)&&n+10<=21)n+=10;return n}
function bjNatural(cards){return cards.length===2&&bjTotal(cards)===21}
function question(mode){
 if(mode==='twentyone'){const cards=[card(),card(),card()];return {cards,prompt:'What is the total? Ace = 1, face cards = 10.',options:[''+total(cards),''+(total(cards)+1),''+(total(cards)-1)].sort(()=>Math.random()-.5),answer:''+total(cards)}}
 if(mode==='compare'){const cards=[card(),card(),card(),card()],a=total(cards.slice(0,2))%10,b=total(cards.slice(2))%10;return {cards,prompt:'Which pair has the higher last digit of its total?',options:['Left','Right','Equal'],answer:a===b?'Equal':a>b?'Left':'Right'}}
 if(mode==='poker'){const rank=randomInt(1,14),other=rank===13?1:rank+1,cards=[{rank,suit:'♠'},{rank,suit:'♥'},{rank:other,suit:'♣'},card(),card()];return {cards,prompt:'How many cards have the same rank as the first card?',options:['2','3','4','5'],answer:''+cards.filter(c=>c.rank===rank).length}}
 if(mode==='dice'){const dice=[randomInt(1,7),randomInt(1,7)];return {dice,prompt:'Add the two dice.',options:Array.from({length:11},(_,i)=>''+(i+2)),answer:''+(dice[0]+dice[1])}}
 if(mode==='wheel'){const segment=randomInt(0,6);return {segment,prompt:'Identify the numbered segment at the pointer.',options:['1','2','3','4','5','6'],answer:''+(segment+1)}}
 const cards=Array.from({length:4},card);return {cards,prompt:'Remember the first card’s suit.',options:['♠','♥','♣','♦'],answer:cards[0].suit};
}
function state(r){const q=r.q?{...r.q}:null;if(q)delete q.answer;if(r.mode==='twentyone'&&q){q.dealer=r.stage==='playing'?[r.dealer[0],null]:r.dealer;q.hands=players(r).map(p=>({id:p.id,cards:p.hand,total:bjTotal(p.hand||[])}));}return {code:r.code,host:r.host,mode:r.mode,stage:r.stage,round:r.round,rounds:r.rounds,endsAt:r.endsAt,q,results:r.results,players:players(r).map(({id,name,score,sid,locked})=>({id,name,score,connected:!!sid,locked}))}}
const emit=r=>io.to(r.code).emit('state',state(r));
function settle(r){if(r.stage!=='playing')return;clearTimeout(r.timer);r.stage='results';if(r.mode==='twentyone'){while(bjTotal(r.dealer)<17)r.dealer.push(card());const d=bjTotal(r.dealer);r.results=players(r).map(p=>{const n=bjTotal(p.hand),natural=bjNatural(p.hand),dn=bjNatural(r.dealer);const outcome=n>21?'Bust':natural&&dn?'Draw':natural?'Blackjack':dn?'Dealer wins':d>21||n>d?'Win':n===d?'Draw':'Dealer wins';const correct=outcome==='Win'||outcome==='Blackjack';if(correct)p.score+=100;return {id:p.id,name:p.name,correct,score:p.score,outcome}})}else r.results=players(r).map(p=>{const correct=p.pick===r.q.answer;if(correct)p.score+=100;return {id:p.id,name:p.name,correct,score:p.score}});r.endsAt=Date.now()+4500;emit(r);r.timer=setTimeout(()=>next(r),4500)}
function next(r){clearTimeout(r.timer);if(r.round>=r.rounds){r.stage='finished';r.endsAt=null;emit(r);return}r.round++;r.stage='playing';r.q=r.mode==='twentyone'?{prompt:'Hit or stand. Get closer to 21 than the dealer.',options:['Hit','Stand']}:question(r.mode);if(r.mode==='twentyone')r.dealer=[card(),card()];r.results=[];const duration=r.mode==='twentyone'?35000:18000;r.endsAt=Date.now()+duration;for(const p of players(r)){p.locked=false;p.pick=null;if(r.mode==='twentyone'){p.hand=[card(),card()];p.locked=bjTotal(p.hand)===21}}emit(r);r.timer=setTimeout(()=>settle(r),duration);if(r.mode==='twentyone'&&connected(r).every(p=>p.locked))settle(r)}
function locate(s){for(const r of rooms.values())for(const p of players(r))if(p.sid===s.id)return {r,p}}
const err=(ack,error)=>ack?.({ok:false,error});
function attach(s,r,p,ack){const old=io.sockets.sockets.get(p.sid);if(old&&old!==s)old.leave(r.code);p.sid=s.id;s.join(r.code);ack?.({ok:true,code:r.code,id:p.id,secret:p.secret});emit(r)}
function make(name){return {id:token(),secret:token(),name:String(name||'Guest').trim().slice(0,18)||'Guest',score:0,locked:false,pick:null,sid:null}}
io.on('connection',s=>{
 s.on('create',({name}={},ack)=>{if(locate(s))return err(ack,'Already in a room');let code;do{code=randomBytes(3).toString('hex').toUpperCase()}while(rooms.has(code));const p=make(name),r={code,host:p.id,players:new Map([[p.id,p]]),mode:'twentyone',stage:'lobby',round:0,rounds:8,q:null,results:[]};rooms.set(code,r);attach(s,r,p,ack)});
 s.on('join',({code,name,id,secret}={},ack)=>{const r=rooms.get(String(code||'').toUpperCase());if(!r)return err(ack,'Room not found');const p=r.players.get(id);if(p&&p.secret===secret)return attach(s,r,p,ack);if(locate(s)||r.stage!=='lobby'||r.players.size>=12)return err(ack,'Room unavailable');const n=make(name);r.players.set(n.id,n);attach(s,r,n,ack)});
 s.on('settings',({mode,rounds}={})=>{const f=locate(s);if(!f||f.p.id!==f.r.host||f.r.stage!=='lobby')return;if(modes.includes(mode))f.r.mode=mode;if([4,8,12,16].includes(rounds))f.r.rounds=rounds;emit(f.r)});
 s.on('start',()=>{const f=locate(s);if(!f||f.p.id!==f.r.host||f.r.stage!=='lobby'||connected(f.r).length<2)return;f.r.round=0;for(const p of players(f.r))p.score=0;next(f.r)});
 s.on('pick',({choice}={},ack)=>{const f=locate(s);if(!f||f.r.stage!=='playing'||f.p.locked||Date.now()>f.r.endsAt||!f.r.q.options.includes(choice))return err(ack,'Choice unavailable');if(f.r.mode==='twentyone'){if(choice==='Hit'){f.p.hand.push(card());f.p.locked=bjTotal(f.p.hand)>=21}else f.p.locked=true}else{f.p.pick=choice;f.p.locked=true;}ack?.({ok:true});emit(f.r);if(connected(f.r).every(p=>p.locked))settle(f.r)});
 s.on('again',()=>{const f=locate(s);if(!f||f.p.id!==f.r.host||f.r.stage!=='finished')return;f.r.stage='lobby';f.r.round=0;f.r.q=null;f.r.results=[];for(const p of players(f.r)){p.score=0;p.locked=false}emit(f.r)});
 s.on('disconnect',()=>{const f=locate(s);if(!f)return;f.p.sid=null;emit(f.r);setTimeout(()=>{if(f.p.sid)return;if(!connected(f.r).length){clearTimeout(f.r.timer);rooms.delete(f.r.code);return}if(f.r.stage==='lobby'){f.r.players.delete(f.p.id);if(f.r.host===f.p.id)f.r.host=connected(f.r)[0].id;emit(f.r)}},120000)});
});http.listen(process.env.PORT||3000);
