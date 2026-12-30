const crypto=require('node:crypto'),Opus=require('opusscript'),fs=require('fs'),path=require('path')
const hash=pcm=>crypto.createHash('sha256').update(pcm).digest('hex')
function transaction(db,work){
 db.exec('begin immediate')
 try{
  const result=work()
  db.exec('commit')
  return result
 }catch(e){db.exec('rollback');throw e}
}
// With secure_delete enabled, also retire old WAL pages when readers allow.
function checkpoint(db){
 try{db.exec('pragma wal_checkpoint(truncate)')}catch{}
}
class DuplicateSound extends Error {
 constructor({id,name}){
  super('Already in this library as “'+name+'”.')
  this.match={id,name}
 }
}
function waveform(pcm){
 const peaks=Array(48).fill(0)
 for(let i=0;i<pcm.length;i+=2){
  const j=Math.floor(i*48/pcm.length)
  peaks[j]=Math.max(peaks[j],Math.abs(pcm.readInt16LE(i)))
 }
 const max=Math.max(1,...peaks)
 return JSON.stringify(peaks.map(x=>Math.round(x*100/max)))
}
// 24 kHz mono, 20 ms packets. Include the encoder delay in the padded tail.
function encode(pcm){
 const codec=new Opus(24000,1,Opus.Application.AUDIO)
 try{
  codec.encoderCTL(4002,96000)
  const input=Buffer.alloc(Math.ceil((pcm.length+312)/960)*960)
  pcm.copy(input)
  const header=Buffer.alloc(4);header.writeUInt32LE(pcm.length)
  const parts=[header]
  for(let i=0;i<input.length;i+=960){
   const packet=codec.encode(input.subarray(i,i+960),480)
   const length=Buffer.alloc(2);length.writeUInt16LE(packet.length)
   parts.push(length,packet)
  }
  return Buffer.concat(parts)
 }finally{codec.delete()}
}
function decode(bytes){
 const data=Buffer.from(bytes),length=data.readUInt32LE()
 if(!length||length>1440000||length%2)throw Error('Invalid clip')
 const codec=new Opus(24000,1,Opus.Application.AUDIO)
 try{
  const out=Buffer.alloc(Math.ceil((length+312)/960)*960)
  let cursor=4
  for(let i=0;i<out.length;i+=960){
   const size=data.readUInt16LE(cursor);cursor+=2
   if(!size||size>1275||cursor+size>data.length)throw Error('Invalid packet')
   const frame=codec.decode(data.subarray(cursor,cursor+size))
   if(frame.length!==960)throw Error('Invalid frame')
   frame.copy(out,i);cursor+=size
  }
  if(cursor!==data.length)throw Error('Trailing audio')
  return out.subarray(312,312+length)
 }finally{codec.delete()}
}
function library(db,service){
 const q=s=>db.prepare(s)
 db.exec(`create table if not exists audio(hash text primary key,packets blob not null);
 create table if not exists prefs(person text,clip text,fav integer default 0,recent integer default 0,primary key(person,clip));`)
 for(const col of ['digest','author'])if(!q('pragma table_info(sounds)').all().some(x=>x.name===col))db.exec('alter table sounds add column '+col+' text')
 db.exec(`create index if not exists soundhash on sounds(digest);
 create index if not exists library_audio_lookup on sounds(owner,digest);
 create trigger if not exists purge_audio after delete on sounds begin
 delete from audio where hash=old.digest and not exists(select 1 from sounds where digest=old.digest);
 delete from prefs where clip=old.id;
 end;`)
 function store(pcm,cb,digest=hash(pcm)){
  db.exec('savepoint clip')
  try{
   if(!q('select 1 from audio where hash=?').get(digest))
    q('insert into audio values(?,?)').run(digest,encode(pcm))
   cb(digest);db.exec('release clip')
  }catch(e){db.exec('rollback to clip;release clip');throw e}
 }
 function add(owner,pcm,cb){
  const digest=hash(pcm)
  const match=q('select id,name from sounds where owner=? and digest=? limit 1').get(owner,digest)
   ||q('select id,name from sounds where owner=? and digest is null and pcm=? limit 1').get(owner,pcm)
  if(match)throw new DuplicateSound(match)
  if(q('select count(*) n from sounds where owner=?').get(owner).n>=1000)throw Error('Library full')
  if(!space().ok)throw Error('Storage reserve reached. Uploads paused.')
  store(pcm,cb,digest)
 }
 function space(){
  const file=process.env.DB||'library.db',disk=fs.statfsSync(path.dirname(file))
  const bytes=q('pragma page_count').get().page_count*q('pragma page_size').get().page_size
  const free=disk.bavail*disk.bsize,limit=Number(process.env.STORAGE_CAP||125000000000)
  return {bytes,free,limit,ok:free>(service?5e9:1e8)&&(!service||bytes+4e6<limit)}
 }
 // Preserve old local libraries. Migrate server PCM in bounded batches.
 if(service)for(;;){
  const row=q('select rowid,pcm from sounds where digest is null and pcm is not null limit 1').get()
  if(!row||!space().ok)break
  store(Buffer.from(row.pcm),digest=>q('update sounds set digest=?,pcm=null where rowid=?').run(digest,row.rowid))
 }
 return {add,space}
}
module.exports={library,hash,encode,decode,waveform,DuplicateSound,transaction,checkpoint}

// The host derives the guild from Discord's live voice state on every request.
function serverLibrary(db){
 db.exec(`create table if not exists guild_clips(guild text,id text primary key,author text,name text,tags text,color integer,duration real,wave text,packets blob);
 create index if not exists by_guild on guild_clips(guild);
 create index if not exists by_uploader on guild_clips(author);
 create index if not exists guild_audio_size on guild_clips(guild,length(packets))`)
 // The size index also covers pre-upgrade clips. Only hash matching sizes
 // on preflight. The final upload compares the actual bytes independently.
 db.function('jb_hash',hash)
 const q=s=>db.prepare(s), revisions=new Map()
 const bump=g=>revisions.set(g,crypto.randomUUID())
 function capacityError(g){
  if(q('select count(*) n from guild_clips where guild=?').get(g).n>=1000)return {error:'full'}
  if(process.env.JB_HOST_DATA){
   const disk=fs.statfsSync(process.env.JB_HOST_DATA)
   if(disk.bavail*disk.bsize<5e9)return {error:'disk'}
  }
 }
 function read(g,id){return q('select packets from guild_clips where guild=? and id=?').get(g,id)?.packets}
 function run(g,uid,m){
  if(!revisions.has(g))bump(g)
  const version=revisions.get(g)
  const id=String(m.id||''),name=String(m.name||'').trim().slice(0,60)||'Clip',tags=String(m.tags||'').slice(0,200)
  switch(m.op){
   case 'catalog':{
    if(version===m.version)return {version}
    const offset=Number.isSafeInteger(m.offset)&&m.offset>=0?m.offset:0
    const items=q('select id,name,tags,color,duration,wave,author=? editable from guild_clips where guild=? order by rowid desc limit 100 offset ?').all(uid,g,offset)
    return {version,items}
   }
   case 'preview':{
    const packets=read(g,id)
    return packets?{audio:Buffer.from(packets).toString('base64')}:{error:'missing'}
   }
   case 'checkUpload':{
    if(!Number.isSafeInteger(m.size)||m.size<1||m.size>600000||typeof m.digest!=='string'||!/^[a-f0-9]{64}$/.test(m.digest))return {error:'audio'}
    const match=q('select id,name from guild_clips where guild=? and length(packets)=? and jb_hash(packets)=? limit 1').get(g,m.size,m.digest)
    return match?{error:'duplicate',match}:capacityError(g)||{available:true}
   }
   case 'upload':{
    if(typeof m.audio!=='string'||m.audio.length>800000)return {error:'audio'}
    const packets=Buffer.from(m.audio,'base64')
    const match=q('select id,name from guild_clips where guild=? and length(packets)=? and packets=? limit 1').get(g,packets.length,packets)
    if(match)return {error:'duplicate',match}
    const unavailable=capacityError(g)
    if(unavailable)return unavailable
    const pcm=decode(packets)
    q('insert into guild_clips values(?,?,?,?,?,?,?,?,?)').run(g,crypto.randomUUID(),uid,name,tags,crypto.randomInt(6),pcm.length/48000,waveform(pcm),packets)
    break
   }
   case 'edit':
    if(!q('update guild_clips set name=?,tags=? where guild=? and id=? and author=?').run(name,tags,g,id,uid).changes)return {error:'denied'}
    break
   case 'remove':
    if(!q('delete from guild_clips where guild=? and id=? and author=?').run(g,id,uid).changes)return {error:'denied'}
    break
   default:return {error:'unsupported'}
  }
  bump(g)
  return {saved:true}
 }
 function removeUploads(uid,revoke){
  const removed=transaction(db,()=>{
   revoke()
   return q('delete from guild_clips where author=? returning guild,id').all(uid)
  })
  for(const guild of new Set(removed.map(row=>row.guild)))bump(guild)
  return new Set(removed.map(row=>row.id))
 }
 return {read,run,removeUploads}
}
module.exports.serverLibrary=serverLibrary
