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
const {encode}=require('./storage')
const {client}=require('./wire')
function install({app,db,q,get}){
 db.exec('create table if not exists voice_sessions(session text primary key,secret blob); delete from voice_sessions where session not in (select key from sessions)')
 let connection,owner,expiry,opening
 function close(){
  clearTimeout(expiry)
  connection?.close();connection=null;owner=null;opening=null
 }
 function forget(key){q('delete from voice_sessions where session=?').run(key)}
 function save(key,uid,secret){
  q('insert into voice_sessions values(?,?)').run(key,secret)
  open(key).then(remote=>remote.request({op:'connect',uid})).catch(()=>{})
 }
 function open(key){
  clearTimeout(expiry)
  if(owner!==key){
   close()
   owner=key
   opening=(async()=>{
    const saved=q('select secret from voice_sessions where session=?').get(key)
    if(!saved)return null
    const {seed,proof}=JSON.parse(await protect(saved.secret,false))
    if(owner!==key)throw Error()
    const peer=client(voiceKey,require('hyperdht').keyPair(Buffer.from(seed,'base64')))
    let enrolled=false
    connection={...peer,async request(msg){
     const reply=await peer.request(msg.op==='connect'&&!enrolled?{...msg,proof}:msg)
     if(Array.isArray(reply?.channels))enrolled=true
     return reply
    }}
    return connection
   })().catch(e=>{if(owner===key)close();throw e})
  }
  expiry=setTimeout(close,240000).unref()
  return opening
 }
 const router=require('express').Router()
 router.use(require('express').json({limit:'2kb'}))
 router.post(['/connect','/play/:id','/stop','/leave','/volume'],async(r,s)=>{
  if(!r.uid||r.uid.startsWith('guest-'))return s.status(403).send('Link Discord first.')
  const op=r.path.split('/')[1]
  const info={id:clientId,name:'JohnBoard',channels:[]}
  if(['leave','volume','stop'].includes(op)&&!connection)return s.sendStatus(200)
  try{
   const msg={op,uid:r.uid,channel:r.body?.channel,volume:r.body?.volume}
   if(op==='play'){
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
   if(op==='leave'){close();return s.sendStatus(200)}
   if(op==='stop'||op==='volume')return s.sendStatus(200)
   if(op==='connect'){
    if(!reply||reply.error==='offline')return s.json({...info,offline:true,reason:reply?'The voice host is connected but Discord is not ready. Try again shortly.':remote.reason()})
    if(Array.isArray(reply.channels))return s.json({...info,channels:reply.channels})
   }
   if(!reply)return s.status(503).send(remote.reason())
   if(reply.error)return s.status(409).send(({busy:'Bot busy in another channel.',channel:'Join the channel and unmute, then refresh Discord voice.',rate:'Please wait before trying again.'})[reply.error]||'Voice playback failed. Check bot permissions.')
   s.sendStatus(200)
  }catch(e){if(op==='connect')return s.json({...info,offline:true,reason:e.message==='Windows credential storage unavailable'?'Windows could not open the device credentials. Check your Windows profile.':'Voice setup failed on this PC. Restart JohnBoard and retry.'});s.status(503).send('Voice service unavailable.')}
 })
 app.use('/api/voice',(r,s,next)=>{if(r.query.guild)return next();r.board=r.uid;router(r,s,next)})
 return {router,close,save,forget}
}
module.exports={install,protect}

