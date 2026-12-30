const {execFile}=require('node:child_process')
function protect(value,seal){
 const method=seal?'Protect':'Unprotect'
 const script='Add-Type -AssemblyName System.Security; $ErrorActionPreference="Stop"; $v=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::'+method+'($v,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))'
 return new Promise((resolve,reject)=>{
  const p=execFile(process.env.SystemRoot+'\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:10000},(err,out)=>err?reject(Error('Windows credential storage unavailable')):resolve(Buffer.from(out,'base64')))
  p.stdin.on('error',()=>{})
  p.stdin.end(Buffer.from(value).toString('base64'))
 })
}
const {clientId,voiceKey}=require('./discord.json')
const {encode,decode,hash,waveform,DuplicateSound}=require('./storage')
const {client}=require('./wire')
function install({app,db,q,get}){
 db.exec('drop table if exists jb_devices;create table if not exists voice_sessions(session text primary key,secret blob)')
 const proofs=new Map()
 let connection,owner,expiry,opening
 function close(){
  clearTimeout(expiry)
  connection?.close();connection=null;owner=null;opening=null
 }
 function discard(key){
  proofs.delete(key)
  if(owner===key)close()
 }
 function save(key,uid,secret,proof){
  q('insert into voice_sessions values(?,?)').run(key,secret)
  // Only the device seed needs to survive a restart. The signed Discord
  // proof is for initial registration and is never written to disk.
  proofs.set(key,proof)
  setTimeout(()=>proofs.delete(key),300000).unref()
  open(key).then(remote=>remote.request({op:'connect',uid})).catch(()=>{})
 }
 async function signOut(key,uid){
  // Local sign-out must also work when the host is offline.
  let timer
  try{
   await Promise.race([open(key).then(remote=>remote?.request({op:'logout',uid})),
    new Promise(resolve=>{timer=setTimeout(resolve,2000)})])
  }catch{}finally{clearTimeout(timer);discard(key)}
 }
 async function deleteData(key,uid){
  const remote=await open(key)
  if(!remote)return {relink:true}
  if(proofs.has(key)){
   const registration=await remote.request({op:'connect',uid})
   if(!registration||registration.relink||registration.error)return registration
  }
  return remote.request({op:'deleteData',uid,confirm:'delete-my-data'})
 }
 function open(key){
  clearTimeout(expiry)
  if(owner!==key){
   close()
   owner=key
   opening=(async()=>{
    const saved=q('select secret from voice_sessions join sessions on session=key where session=? and expires>unixepoch()').get(key)
    if(!saved)return null
    const record=JSON.parse(await protect(saved.secret,false))
    const seed=record.seed
    // Upgrade a saved pre-1.9 credential without sending its old proof.
    if(record.proof){
     delete record.proof
     const secret=await protect(JSON.stringify({seed}),true)
     q('update voice_sessions set secret=? where session=?').run(secret,key)
     require('./storage').checkpoint(db)
    }
    if(owner!==key)throw Error()
    const peer=client(voiceKey,require('hyperdht').keyPair(Buffer.from(seed,'base64')))
    connection={...peer,async request(msg){
     const proof=msg.op==='connect'&&proofs.get(key)
     const reply=await peer.request(proof?{...msg,proof}:msg)
     if(proof&&(Array.isArray(reply?.channels)||reply?.relink))proofs.delete(key)
     return reply
    }}
    return connection
   })().catch(e=>{if(owner===key)close();throw e})
  }
  expiry=setTimeout(close,240000).unref()
  return opening
 }
 const router=require('express').Router()
 router.post(['/join','/connect','/play/:id','/pause','/resume','/stop','/leave','/volume'],async(r,s)=>{
  if(!r.uid||r.uid.startsWith('guest-'))return s.status(403).send('Link Discord first.')
  const op=r.path.split('/')[1]
  const info={id:clientId,name:'JohnBoard',channels:[]}
  if(['volume','stop'].includes(op)&&!connection&&!r.body?.playbackId)return s.sendStatus(200)
  try{
   const msg={op,uid:r.uid,channel:r.body?.channel??r.query.room,volume:r.body?.volume}
   const transport=op==='pause'||op==='resume'
   if(transport||(['volume','stop'].includes(op)&&r.body?.playbackId!=null)){
    const id=r.body?.playbackId
    if(!r.query.room||msg.channel!==r.query.room||typeof id!=='string'||!id||id.length>64)return s.status(400).send('Choose the current sound first.')
    msg.playbackId=id
   }
   if(op==='leave'){
    if(!r.query.room||msg.channel!==r.query.room||typeof r.body?.leaveId!=='string'||!r.body.leaveId)return s.status(400).send('Choose the current voice channel first.')
    msg.leaveId=r.body.leaveId
   }
   if(op==='play'&&r.query.room)msg.clip=r.params.id
   else if(op==='play'){
    const row=r.p?r.p.lookup(r.params.id):get(r)
    const bytes=r.p?row?.bytes:row?.packets||(row?.pcm&&encode(Buffer.from(row.pcm)))
    if(!bytes)return s.sendStatus(404)
    msg.audio=Buffer.from(bytes).toString('base64')
   }
   const remote=await open(r.key)
   const reply=remote?await remote.request(msg):{relink:true}
   if(reply?.relink||reply?.pair){
    const reason=reply.pair?'Update the JohnBoard host to 1.2 or later.':'Sign in with Discord again to enable voice.'
    return op==='connect'?s.json({...info,reason,relink:!!reply.relink,offline:true}):s.status(409).send(reason)
   }
   if(op==='join'&&reply&&!reply.error&&!reply.joined)return s.status(409).send('Update the bot host to JohnBoard 1.3 or later.')
   if(op==='stop'||op==='volume')return s.sendStatus(200)
   if(op==='connect'){
    if(!reply||reply.error==='offline')return s.json({...info,offline:true,reason:reply?'The voice host is connected but Discord is not ready. Try again shortly.':remote.reason()})
    if(Array.isArray(reply.channels))return s.json({...info,reason:reply.reason,hostVersion:reply.hostVersion,channels:reply.channels})
   }
   if(!reply)return s.status(503).send(remote.reason())
   if(reply.error==='offline')return s.status(503).send('The host is reconnecting to Discord.')
   if(transport){
    if(reply.error==='clipChanged')return s.status(410).send('This sound ended or another sound started.')
    if(reply.error==='unsupported')return s.status(409).send('Update JohnBoard Host to v1.7 or later to pause sounds.')
    if(!reply.error){
     if(reply.playback?.id!==msg.playbackId||reply.playback.paused!==(op==='pause'))return s.status(409).send('Could not confirm playback. Try again.')
     return s.json({playback:reply.playback})
    }
   }
   if(op==='leave'){
    if(reply.error==='notOwner')return s.status(403).send('Only the person who brought JohnBoard into voice can disconnect it.')
    if(reply.error==='callChanged')return s.status(409).send('JohnBoard rejoined. Check the current call and try again.')
    if(!reply.error&&typeof reply.left!=='boolean')return s.status(409).send('Update JohnBoard Host to enable Leave.')
    if(!reply.error)return s.json({left:reply.left,call:reply.call})
   }
   if(reply.error)return s.status(409).send(({deafened:'Undeafen in Discord to play. Your microphone can stay muted.',busy:'Bot busy in another channel.',channel:'Check Discord voice for channel availability.',rate:'Please wait before trying again.'})[reply.error]||'Voice playback failed. Check bot permissions.')
   if(op==='play'&&reply.call)return s.json({call:reply.call,playback:reply.playback})
   s.sendStatus(200)
  }catch(e){if(op==='connect')return s.json({...info,offline:true,reason:e.message==='Windows credential storage unavailable'?'Windows could not open the device credentials. Check your Windows profile.':'Voice setup failed on this PC. Restart JohnBoard and retry.'});s.status(503).send('Voice service unavailable.')}
 })
 app.use('/api/voice',(r,s,next)=>{if(r.query.guild)return next();r.board=r.uid;router(r,s,next)})
 const express=require('express'), shared=express.Router()
 app.use('/api',(r,s,next)=>{
  if(!r.query.room)return next()
  if(!r.uid||r.uid.startsWith('guest-')||!/^\d{1,20}$/.test(r.query.room))return s.sendStatus(403)
  shared(r,s,err=>err?next(err):s.sendStatus(404))
 })
 shared.use(async(r,s,next)=>{
  const remote=await open(r.key)
  r.call=async(op,fields={})=>{
   const result=await remote?.request({uid:r.uid,channel:r.query.room,op,...fields})
   if(result?.error==='duplicate'&&result.match)throw new DuplicateSound(result.match)
   if(op==='checkUpload'&&result?.error==='unsupported')return {legacy:true}
   if(!result||result.error||result.relink||result.pair){
    const reason=result?.relink?'Link Discord again.':({channel:'Check Discord voice for channel availability.',denied:'Only the uploader can change this sound.',full:'Server library full.',disk:'Host storage is low.',missing:'Sound removed.'})[result?.error]||'Cannot reach the server library.'
    throw Object.assign(Error(reason),{shared:true,unavailable:!result||result.error==='offline'})
   }
   return result
  }
  next()
 })
 async function catalog(r){
  const items=[]
  let version,artwork,call,playback
  do{
   const page=await r.call('catalog',{offset:items.length,artwork:items.length===0})
   if(!page.items||version&&version!==page.version)throw Object.assign(Error('Library changed. Refresh to retry.'),{shared:true})
   if(!items.length){artwork=page.artwork;call=page.call;playback=page.playback}
   version=page.version
   items.push(...page.items)
   if(page.items.length<100)break
  }while(items.length<1000)
  return {items,version,artwork,call,playback}
 }
 shared.get('/list',async(r,s)=>{
  const {items,version,artwork,call,playback}=await catalog(r)
  const prefs=q('select fav,recent from prefs where person=? and clip=?')
  for(const a of items)Object.assign(a,{icon:'music'},prefs.get(r.uid,a.id))
  s.json({owner:r.uid,board:r.query.room,boards:[],name:r.user.name,auth:true,items,version,artwork,call,playback})
 })
 shared.get('/changes',async(r,s)=>{
  const details=r.query.art==='1'
  const {version,artwork,call,playback}=await r.call('catalog',{version:r.query.version,artwork:details})
  if(details)return s.json({version,artwork,call,playback})
  s.send(version)
 })
 shared.get('/audio/:id',async(r,s)=>s.send(decode(Buffer.from((await r.call('preview',{id:r.params.id})).audio,'base64'))))
 shared.post('/add',async(r,s)=>{
  if(!Buffer.isBuffer(r.body)||!r.body.length||r.body.length%2)return s.sendStatus(400)
  const packets=encode(r.body)
  const check=await r.call('checkUpload',{size:packets.length,digest:hash(packets)})
  if(check.legacy){
   // During a rolling update an older host only supports catalog/preview.
   // Duration and peaks narrow the search, but only identical audio is skipped.
   const wave=waveform(decode(packets)),duration=r.body.length/48000
   for(const item of (await catalog(r)).items){
    if(item.duration!==duration||item.wave!==wave)continue
    const {audio}=await r.call('preview',{id:item.id})
    if(packets.equals(Buffer.from(audio,'base64')))throw new DuplicateSound(item)
   }
  }
  await r.call('upload',{name:r.query.name,tags:r.query.tags,audio:packets.toString('base64')})
  s.sendStatus(201)
 })
 shared.post('/update/:id',async(r,s)=>{
  const {name,tags,fav,recent}=r.body
  if(name!=null||tags!=null)await r.call('edit',{id:r.params.id,name,tags})
  if(!r.active())return s.sendStatus(401)
  if(fav!=null||recent)q('insert into prefs values(?,?,?,?) on conflict(person,clip) do update set fav=coalesce(excluded.fav,prefs.fav),recent=coalesce(excluded.recent,prefs.recent)').run(r.uid,r.params.id,fav==null?null:+!!fav,recent?Date.now():null)
  if(fav===false)q('delete from prefs where person=? and clip=? and not coalesce(recent,0)').run(r.uid,r.params.id)
  s.sendStatus(200)
 })
 shared.delete('/remove/:id',async(r,s)=>{
  await r.call('remove',{id:r.params.id})
  q('delete from prefs where clip=?').run(r.params.id)
  s.sendStatus(200)
 })
 shared.use((e,r,s,next)=>e instanceof DuplicateSound?next(e):s.status(e.unavailable?503:409).send(e.shared?e.message:'Server library unavailable.'))
 return {router,save,discard,deleteData,signOut}
}
module.exports={install,protect}

