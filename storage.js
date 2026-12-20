const crypto=require('node:crypto'),Opus=require('opusscript'),fs=require('fs'),path=require('path')
const hash=pcm=>crypto.createHash('sha256').update(pcm).digest('hex')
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
 create trigger if not exists purge_audio after delete on sounds begin
 delete from audio where hash=old.digest and not exists(select 1 from sounds where digest=old.digest);
 delete from prefs where clip=old.id;
 end;`)
 function store(pcm,cb){
  const digest=hash(pcm)
  db.exec('savepoint clip')
  try{
   if(!q('select 1 from audio where hash=?').get(digest))
    q('insert into audio values(?,?)').run(digest,encode(pcm))
   cb(digest);db.exec('release clip')
  }catch(e){db.exec('rollback to clip;release clip');throw e}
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
 return {store,space}
}
module.exports={library,hash,encode,decode}
