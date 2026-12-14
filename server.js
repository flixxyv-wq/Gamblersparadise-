import express from 'express';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {randomBytes,randomInt} from 'node:crypto';

const app=express();
const httpServer=createServer(app);
const io=new Server(httpServer);
const rooms=new Map();
app.use(express.static('public'));
app.get('/health',(_req,res)=>res.json({ok:true,game:'Gamblers Paradise',rooms:rooms.size}));

const START_CHIPS=1000, MAX_PLAYERS=12,MODES=['dice','highlow','wheel','vault'];
const clean=s=>String(s??'').trim().replace(/[<>\x00-\x1f]/g,'').slice(0,18)||'Guest';
const list=r=>[...r.players.values()];
const randomCode=()=>randomBytes(3).toString('hex').toUpperCase();
const randomID=()=>randomBytes(16).toString('hex');
const present=r=>({code:r.code,host:r.host,stage:r.stage,round:r.round,rounds:r.rounds,mode:r.mode,endsAt:r.endsAt,players:list(r).map(p=>({id:p.id,name:p.name,avatar:p.avatar,chips:p.chips,connected:!!p.sid,locked:!!p.locked})),results:r.results,draw:r.draw});
function broadcast(r){io.to(r.code).emit('state',present(r))}
function getPlayer(socket){for(const r of rooms.values())for(const p of r.players.values())if(p.sid===socket.id)return {r,p};return null}
function sendError(ack,message){if(typeof ack==='function')ack({ok:false,error:message})}
function currentMode(r){return MODES[(r.round-1)%MODES.length]}
function roll(r){const mode=r.mode;
 if(mode==='dice')return {target:randomInt(1,7)+randomInt(1,7)};
 if(mode==='highlow')return {card:randomInt(1,14)};
 if(mode==='wheel')return {segment:randomInt(0,6)};
 return {treasure:randomInt(0,4)};
}
function settle(r){if(r.stage!=='playing')return;
 r.draw=roll(r);r.stage='results';r.endsAt=Date.now()+6500;
 r.results=list(r).map(p=>{let win=false,bonus=0,guess=p.pick?.choice??'—',bet=p.pick?.bet??0;
 if(p.pick){if(r.mode==='dice'){win=Number(guess)===r.draw.target;bonus=win?bet*5:0}
 if(r.mode==='highlow'){win=guess===(r.draw.card>=8?'HIGH':'LOW');bonus=win?bet*2:0}
 if(r.mode==='wheel'){win=Number(guess)===r.draw.segment;bonus=win?bet*5:0}
 if(r.mode==='vault'){win=Number(guess)===r.draw.treasure;bonus=win?bet*4:0}}
 p.chips+=bonus;
 return {id:p.id,name:p.name,avatar:p.avatar,guess,bet,win,won:bonus,net:bonus-bet,chips:p.chips}}).sort((a,b)=>b.net-a.net);
 broadcast(r);io.to(r.code).emit('settled',{draw:r.draw,results:r.results});
 clearTimeout(r.timer);r.timer=setTimeout(()=>nextRound(r),6500);
}
function nextRound(r){clearTimeout(r.timer);if(r.round>=r.rounds){r.stage='finished';r.mode=null;r.endsAt=null;r.draw=null;broadcast(r);return}
 r.round++;r.mode=currentMode(r);r.stage='playing';r.results=[];r.draw=null;r.endsAt=Date.now()+16000;
 for(const p of r.players.values()){p.pick=null;p.locked=false;if(p.chips<10)p.chips+=150}
 broadcast(r);r.timer=setTimeout(()=>settle(r),16000);
}
function resetGame(r){clearTimeout(r.timer);r.round=0;r.mode=null;r.results=[];r.draw=null;r.endsAt=null;r.stage='lobby';for(const p of r.players.values()){p.chips=START_CHIPS;p.pick=null;p.locked=false}broadcast(r)}
io.on('connection',socket=>{
 socket.on('create',({name,avatar,rounds}={},ack)=>{let code;do{code=randomCode()}while(rooms.has(code));let id=randomID();
 const p={id,name:clean(name),avatar:String(avatar||'🎩').slice(0,4),sid:socket.id,chips:START_CHIPS,locked:false,pick:null};
 const r={code,host:id,players:new Map([[id,p]]),round:0,rounds:[4,8,12,16].includes(+rounds)?+rounds:8,stage:'lobby',mode:null,results:[],endsAt:null,draw:null,timer:null};
 rooms.set(code,r);socket.join(code);ack?.({ok:true,code,id});broadcast(r)});
 socket.on('join',({code,name,avatar,id}={},ack)=>{const r=rooms.get(String(code||'').trim().toUpperCase());if(!r)return sendError(ack,'Room not found');
 let p=id?r.players.get(id):null;
 if(p){const old=io.sockets.sockets.get(p.sid);if(old&&old.id!==socket.id){old.leave(r.code);old.emit('sessionMoved')}p.sid=socket.id;socket.join(r.code);ack?.({ok:true,code:r.code,id:p.id});broadcast(r);return}
 if(r.stage!=='lobby')return sendError(ack,'Game already started. Reconnect with your existing session.');
 if(r.players.size>=MAX_PLAYERS)return sendError(ack,'Room is full');
 const newId=randomID();p={id:newId,name:clean(name),avatar:String(avatar||'🎩').slice(0,4),sid:socket.id,chips:START_CHIPS,locked:false,pick:null};
 r.players.set(newId,p);socket.join(r.code);ack?.({ok:true,code:r.code,id:newId});broadcast(r)});
 socket.on('rounds',count=>{const f=getPlayer(socket);if(!f||f.r.stage!=='lobby'||f.p.id!==f.r.host||![4,8,12,16].includes(+count))return;f.r.rounds=+count;broadcast(f.r)});
 socket.on('start',()=>{const f=getPlayer(socket);if(!f||f.p.id!==f.r.host||f.r.stage!=='lobby')return;if(list(f.r).filter(p=>p.sid).length<2){socket.emit('notice','Invite at least one other player to begin.');return}f.r.round=0;nextRound(f.r)});
 socket.on('pick',({choice,bet}={},ack)=>{const f=getPlayer(socket);if(!f)return sendError(ack,'Not in a room');const {r,p}=f;
 if(r.stage!=='playing'||p.locked||Date.now()>r.endsAt)return sendError(ack,'This round is closed');
 const stake=Number(bet);if(!Number.isInteger(stake)||stake<10||stake>Math.min(200,p.chips))return sendError(ack,'Invalid chip amount');
 const choices=r.mode==='dice'?[2,3,4,5,6,7,8,9,10,11,12]:r.mode==='highlow'?['HIGH','LOW']:r.mode==='wheel'?[0,1,2,3,4,5]:[0,1,2,3];
 if(!choices.includes(choice))return sendError(ack,'Invalid choice');
 p.chips-=stake;p.pick={choice,bet:stake};p.locked=true;ack?.({ok:true});broadcast(r);
 if(list(r).filter(x=>x.sid).every(x=>x.locked))settle(r);
 });
 socket.on('again',()=>{const f=getPlayer(socket);if(!f||f.p.id!==f.r.host||f.r.stage!=='finished')return;resetGame(f.r)});
 socket.on('disconnect',()=>{const f=getPlayer(socket);if(!f)return;const {r,p}=f;p.sid=null;broadcast(r);
 setTimeout(()=>{if(p.sid)return;if(r.stage==='lobby'){r.players.delete(p.id);if(r.host===p.id)r.host=list(r)[0]?.id;if(!r.players.size){clearTimeout(r.timer);rooms.delete(r.code)}else broadcast(r)}},60000);
 });
});
httpServer.listen(process.env.PORT||3000,()=>console.log('Gamblers Paradise online'));
