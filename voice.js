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
 db.exec('create table if not exists jb_devices(owner text primary key,secret blob)')
 let connection,owner,expiry
 function close(){
  clearTimeout(expiry)
  connection?.close();connection=null;owner=null
 }
 async function open(uid){
  if(owner===uid&&connection)return connection
  close()
  const DHT=require('hyperdht')
  const saved=q('select secret from jb_devices where owner=?').get(uid)
  const seed=saved?await protect(saved.secret,false):require('crypto').randomBytes(32)
  if(!saved)q('insert or replace into jb_devices values(?,?)').run(uid,await protect(seed,true))
  owner=uid
  connection=client(voiceKey,DHT.keyPair(seed))
  return connection
 }
 const router=require('express').Router()
 router.use(require('express').json({limit:'2kb'}))
 router.post(['/pair','/connect','/play/:id','/stop','/leave','/volume'],async(r,s)=>{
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
   const remote=await open(r.uid)
   clearTimeout(expiry)
   expiry=setTimeout(close,240000).unref()
   const reply=await remote.request(msg)
   if(op==='leave'){close();return s.sendStatus(200)}
   if(op==='stop'||op==='volume')return s.sendStatus(200)
   if(op==='connect'){
    if(!reply||reply.error==='offline')return s.json({...info,offline:true,reason:reply?'The voice host is connected but Discord is not ready. Try again shortly.':remote.reason()})
    if(reply.pair)return s.json({...info,pair:true})
    if(Array.isArray(reply.channels))return s.json({...info,channels:reply.channels})
   }
   if(!reply)return s.status(503).send(remote.reason())
   if(reply.code)return s.json({code:reply.code})
   if(reply.pair)return s.status(409).send('Open Discord voice to approve this device.')
   if(reply.error)return s.status(409).send(({busy:'Bot busy in another channel.',channel:'Join the channel and unmute, then refresh Discord voice.',rate:'Please wait before trying again.',dm:'Allow direct messages from the bot and try again.'})[reply.error]||'Voice playback failed. Check bot permissions.')
   s.sendStatus(200)
  }catch(e){if(op==='connect')return s.json({...info,offline:true,reason:e.message==='Windows credential storage unavailable'?'Windows could not open the device credentials. Check your Windows profile.':'Voice setup failed on this PC. Restart JohnBoard and retry.'});s.status(503).send('Voice service unavailable.')}
 })
 app.use('/api/voice',(r,s,next)=>{if(r.query.guild)return next();r.board=r.uid;router(r,s,next)})
 return {router,close}
}
module.exports={install,protect}

