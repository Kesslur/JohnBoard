// Invite holders form a mesh. Only signed board records travel, never Discord credentials.
const Swarm=require('hyperswarm')
const crypto=require('node:crypto')
const {hash,encode,decode}=require('./storage')
const express=require('express')
const b64=b=>Buffer.from(b).toString('base64url')
const un=s=>Buffer.from(s,'base64url')
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
const topic=secret=>crypto.createHmac('sha256',secret).update('JohnBoard/topic/1').digest()
const rev=(d)=>[d.id,d.rev]
function waveform(pcm){
 const a=Array(48).fill(0)
 for(let i=0;i<pcm.length;i+=2){
  const j=Math.floor(i*48/pcm.length)
  a[j]=Math.max(a[j],Math.abs(pcm.readInt16LE(i)))
 }
 const max=Math.max(1,...a)
 return JSON.stringify(a.map(x=>Math.round(x*100/max)))
}
function invite(name){
 return 'JB1.'+b64(crypto.randomBytes(32))+'.'+b64(name)
}
function parse(code){
 if(typeof code!=='string'||code.length>320||!/^JB1\.[\w-]{43}\.[\w-]+$/.test(code))throw Error('Invalid invite')
 const [,token,label]=code.split('.'),secret=un(token),name=un(label).toString().trim()
 if(!name||name.length>48||b64(secret)!==token||b64(name)!==label)throw Error('Invalid invite')
 return {id:topic(secret).toString('hex'),secret,name}
}
class Board{
 constructor(db,row,space,options={}){
  this.db=db;this.row=row;this.space=space
  const {secret,id}=parse(row.code)
  this.id=id;this.links=new Set();this.listeners=new Set()
  this.key=crypto.createPrivateKey({key:row.signer,format:'der',type:'pkcs8'})
  this.pub=b64(crypto.createPublicKey(this.key).export({format:'der',type:'spki'}))
  this.q=sql=>db.prepare(sql)
  this.swarm=new Swarm({maxPeers:8,maxParallel:2,...options})
  this.swarm.on('error',()=>{this.error=true})
  this.swarm.on('connection',sock=>this.connect(sock,secret))
  this.swarm.join(topic(secret),{client:true,server:true}).flushed().catch(()=>{this.error=true})
 }
 close(){
  this.closed=true
  for(const s of this.listeners)s.end()
  for(const p of this.links)p.sock.destroy()
  return this.swarm.destroy().catch(()=>{})
 }
 list(){return this.q('select id,rev from jb_clips where room=?').all(this.row.room).map(rev)}
 lookup(id){return this.q('select * from jb_clips where room=? and id=?').get(this.row.room,id)}
 count(){return this.q('select count(*) n from jb_clips where room=? and deleted=0').get(this.row.room).n}
 payload(d){return Buffer.from(JSON.stringify([this.id,d.pub,d.salt,d.rev,d.name,d.tags,d.deleted,d.digest]))}
 save(d,bytes,from){
  if(this.closed||!hex(d.id)||!hex(d.digest)||!hex(d.salt)||typeof d.pub!=='string'||d.pub.length!==59||
   typeof d.sig!=='string'||d.sig.length!==86||!Number.isSafeInteger(d.rev)||d.rev<1||
   ![0,1].includes(d.deleted)||typeof d.name!=='string'||!d.name.trim()||d.name.length>60||
   typeof d.tags!=='string'||d.tags.length>200||hash(this.id+d.pub+d.salt)!==d.id)throw Error('Invalid record')
  const pub=crypto.createPublicKey({key:un(d.pub),format:'der',type:'spki'})
  if(pub.asymmetricKeyType!=='ed25519'||!crypto.verify(null,this.payload(d),pub,un(d.sig)))throw Error('Invalid author')
  const old=this.lookup(d.id)
  if(old&&(old.rev>=d.rev||old.deleted))return
  if(!old&&this.q('select count(*) n from jb_clips where room=?').get(this.row.room).n>=12000)throw Error('Board history full')
  if(!d.deleted&&!old&&this.count()>=1000)throw Error('Board full')
  let wave='[]',duration=0
  if(d.deleted)bytes=null
  else if(old?.digest===d.digest){bytes=old.bytes;wave=old.wave;duration=old.duration}
  else{
   if(!this.space().ok||!bytes||bytes.length>600000||hash(bytes)!==d.digest)throw Error('Audio unavailable')
   const pcm=decode(bytes)
   wave=waveform(pcm);duration=pcm.length/48000
  }
  this.q('insert into jb_clips(room,id,rev,meta,bytes,digest,deleted,wave,duration) values(?,?,?,?,?,?,?,?,?) on conflict(room,id) do update set rev=excluded.rev,meta=excluded.meta,bytes=excluded.bytes,digest=excluded.digest,deleted=excluded.deleted,wave=excluded.wave,duration=excluded.duration')
    .run(this.row.room,d.id,d.rev,JSON.stringify({id:d.id,pub:d.pub,salt:d.salt,rev:d.rev,sig:d.sig,name:d.name,tags:d.tags,digest:d.digest,deleted:d.deleted}),bytes,d.digest,d.deleted,wave,duration)
  for(const link of this.links)if(link!==from)link.send({have:[rev(d)]})
 }
 edit(id,name,tags,pcm,deleted=0){
  const old=id?this.lookup(id):null
  if(id&&(!old||old.deleted))throw Error('Unknown clip')
  const d=old?JSON.parse(old.meta):{pub:this.pub,salt:crypto.randomBytes(32).toString('hex'),rev:0}
  if(d.pub!==this.pub)throw Error('Only the original device can edit this sound')
  d.id=hash(this.id+d.pub+d.salt);d.rev++;d.deleted=deleted
  d.name=String(name||d.name||'Clip').trim().slice(0,60)||'Clip'
  d.tags=String(tags??d.tags??'').slice(0,200)
  const bytes=pcm?encode(pcm):null
  if(bytes){
   d.digest=hash(bytes)
   if(this.q('select 1 from jb_clips where room=? and digest=? and deleted=0').get(this.row.room,d.digest))throw Error('Already on this board')
  }
  d.sig=b64(crypto.sign(null,this.payload(d),this.key))
  this.save(d,bytes)
  return d.id
 }
 connect(sock,secret){
  if(this.closed)return sock.destroy()
  let greeted=false,buf=Buffer.alloc(0),ready=false,waiting='',draining=false,lastPlay=0,lastGet=0
  const queue=new Map(),challenge=b64(crypto.randomBytes(32))
  const proof=(nonce,key)=>b64(crypto.createHmac('sha256',secret).update('JB1/'+nonce+'/'+b64(key)).digest())
  const out=[]
  const send=obj=>{
   if(sock.destroyed)return
   if(draining)return out.length<32?out.push(obj):sock.destroy()
   if(!sock.write(Buffer.from(JSON.stringify(obj)+'\n'))){draining=true;sock.once('drain',()=>{draining=false;while(!draining&&out.length)send(out.shift())})}
  }
  const link={sock,send,queue}
  let timer=setTimeout(()=>sock.destroy(),20000)
  const next=()=>{
   if(sock.destroyed||waiting||!queue.size||this.closed)return
   const [id,v]=queue.entries().next().value
   queue.delete(id)
   const local=this.q('select rev,deleted,digest from jb_clips where room=? and id=?').get(this.row.room,id)
   if(local&&(local.rev>=v||local.deleted))return setImmediate(next)
   waiting=id;send({get:id,digest:local?.digest})
   timer=setTimeout(()=>sock.destroy(),60000)
  }
  const receive=m=>{
   if(this.closed)throw Error()
   if(!ready){
    if(!greeted&&typeof m.hello==='string'&&m.hello.length===43){greeted=true;return send({proof:proof(m.hello,this.swarm.keyPair.publicKey)})}
    if(m.proof!==proof(challenge,sock.remotePublicKey))throw Error()
    clearTimeout(timer);ready=true;this.links.add(link);this.error=false
    return send({have:this.list()})
   }
   if(Array.isArray(m.have)&&m.have.length<=12000){
    for(const [id,v] of m.have){
     if(!hex(id)||!Number.isSafeInteger(v)||queue.size>=12000)throw Error()
     queue.set(id,v)
    }
    next()
   }else if(hex(m.get)){
    const record=this.lookup(m.get)
    if(!record)throw Error()
    const reply={record:JSON.parse(record.meta)}
    if(record.bytes&&record.digest!==m.digest)reply.audio=b64(record.bytes)
    const delay=Math.max(0,lastGet+80-Date.now())
    if(delay>150)throw Error()
    lastGet=Date.now()+delay
    setTimeout(()=>{if(!this.closed)send(reply)},delay)
   }else if(waiting&&m.record?.id===waiting){
    this.save(m.record,m.audio?un(m.audio):null,link)
    clearTimeout(timer);waiting='';next()
   }else if((hex(m.play)||m.play==='stop')&&Date.now()-lastPlay>250){
    if(m.play!=='stop')lastPlay=Date.now()
    for(const res of this.listeners)res.write('data: '+m.play+'\n\n')
   }
  }
  sock.on('error',()=>{})
  sock.on('close',()=>{clearTimeout(timer);this.links.delete(link)})
  sock.on('data',chunk=>{
   try{
    buf=Buffer.concat([buf,chunk])
    let end
    while((end=buf.indexOf(10))>=0){
     if(end>1100000)throw Error()
     receive(JSON.parse(buf.subarray(0,end).toString()))
     buf=buf.subarray(end+1)
    }
    if(buf.length>1100000)throw Error()
   }catch{sock.destroy()}
  })
  send({hello:challenge})
 }
}

const schema=`create table if not exists jb_rooms(room text primary key, owner text,id text,code text,name text,signer blob,unique(owner,id));
create table if not exists jb_clips(room text,id text,rev integer,meta text,bytes blob,digest text,deleted integer,wave text,duration real,fav integer default 0,recent integer default 0,primary key(room,id));`
function install({app,db,q,library,voice}){
 db.exec(schema)
 const active=new Map()
 function close(owner){
  for(const [key,p] of active)if(p.row.owner===owner){p.close();active.delete(key)}
 }
 function open(row){
  if(!active.has(row.room))active.set(row.room,new Board(db,row,library.space))
  return active.get(row.room)
 }
 function boards(uid){
  return q('select * from jb_rooms where owner=?').all(uid).map(row=>{
   const p=open(row)
   return {id:p.id,name:row.name,online:p.links.size,issue:!!p.error,pending:[...p.links].reduce((n,l)=>n+l.queue.size,0)}
  })
 }
 const find=(uid,id)=>q('select * from jb_rooms where owner=? and id=?').get(uid,id)
 app.get('/api/changes',(r,s)=>{
  const version=q('select total_changes() as n').get().n
  s.json([r.uid,version,boards(r.uid)])
 })
 app.post('/api/rooms',express.json(),(r,s)=>{
  const name=String(r.body.name||'').trim().slice(0,48)
  const code=String(r.body.code||'').trim()||invite(name)
  let room
  try{room=parse(code)}catch{return s.status(400).send('Check your board name or invite code.')}
  if(!find(r.uid,room.id)){
   if(boards(r.uid).length>=6)return s.status(409).send('Leave a board before joining another. Limit of six.')
   const signer=crypto.generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'der'})
   q('insert into jb_rooms values(?,?,?,?,?,?)').run(crypto.randomUUID(),r.uid,room.id,code,room.name,signer)
  }
  s.json({id:room.id})
 })
 app.post('/api/share/:id',express.json(),(r,s)=>{
  const row=find(r.uid,r.body.board)
  const a=q('select a.name,a.tags,a.pcm,b.packets from sounds a left join audio b on a.digest=b.hash where owner=? and id=?').get(r.uid,r.params.id)
  if(!a||!row)return s.sendStatus(404)
  open(row).edit(null,a.name,a.tags,a.pcm?Buffer.from(a.pcm):decode(a.packets))
  s.sendStatus(201)
 })
 const router=express.Router()
 app.use('/api',(r,s,next)=>{
  r.board=r.uid
  if(!r.query.guild)return next()
  const row=find(r.uid,r.query.guild)
  if(!row)return s.sendStatus(403)
  r.p=open(row);r.room=row.room
  router(r,s,()=>s.sendStatus(404))
 })
 router.use('/voice',voice.router)
 router.use(express.json())
 router.get('/list',(r,s)=>{
  const items=q('select id,meta,duration,wave,fav,recent from jb_clips where room=? and deleted=0 order by rowid desc').all(r.room).map(({meta,...a})=>{
   const {name,tags,pub}=JSON.parse(meta)
   return {...a,name,tags,editable:+(pub===r.p.pub),color:parseInt(a.id.slice(0,2),16)%6,icon:'music'}
  })
  s.json({items,boards:boards(r.uid),owner:r.uid,name:r.user.name,auth:true,board:r.p.id,code:r.p.row.code})
 })
 router.get('/audio/:id',(r,s)=>{
  const a=r.p.lookup(r.params.id)
  if(!a?.bytes)return s.sendStatus(404)
  s.send(decode(a.bytes))
 })
 router.post('/add',express.raw({limit:1440000}),(r,s)=>{
  if(!Buffer.isBuffer(r.body)||!r.body.length||r.body.length%2)return s.sendStatus(400)
  r.p.edit(null,r.query.name,r.query.tags,r.body)
  s.sendStatus(201)
 })
 router.post('/update/:id',(r,s)=>{
  const {name,tags,fav,recent}=r.body,id=r.params.id
  if(name!=null||tags!=null)r.p.edit(id,name,tags)
  if(fav!=null)q('update jb_clips set fav=? where room=? and id=?').run(+!!fav,r.room,id)
  if(recent)q('update jb_clips set recent=? where room=? and id=?').run(Date.now(),r.room,id)
  s.sendStatus(200)
 })
 router.delete('/remove/:id',(r,s)=>{r.p.edit(r.params.id,null,null,null,1);s.sendStatus(200)})
 router.post('/leave',(r,s)=>{
  r.p.close();active.delete(r.room)
  q('delete from jb_clips where room=?').run(r.room)
  q('delete from jb_rooms where room=?').run(r.room)
  s.sendStatus(200)
 })
 router.get('/live',(r,s)=>{
  s.set('Content-Type','text/event-stream');s.write(': connected\n\n')
  r.p.listeners.add(s);s.on('close',()=>r.p.listeners.delete(s))
 })
 router.post(['/play/:id','/stop'],(r,s)=>{
  for(const l of r.p.links)l.send({play:r.params.id||'stop'})
  s.sendStatus(200)
 })
 return {boards,close}
}
module.exports={install,Board,schema,invite,parse}

