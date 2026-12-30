const DHT=require('hyperdht'),fs=require('fs')
const D=require('discord.js'),V=require('@discordjs/voice')
const {randomUUID}=require('node:crypto')
const {Readable}=require('node:stream')
const {decode,hash,transaction,checkpoint}=require('./storage')
const config=require('./discord.json')
const hostVersion=require('./package.json').version
const {serve}=require('./wire')
const identity=require('./identity')
const loginLifetime=30*86400,proofLifetime=300
function sweepLogins(db){
 const count=transaction(db,()=>db.prepare('delete from voice_logins where expires<=unixepoch()').run().changes+
  db.prepare('delete from revoked_devices where expires<=unixepoch()').run().changes)
 if(count)checkpoint(db)
}
// A second desktop may still have a fresh proof. Keep only a fingerprint
// of its random device key until the enrollment window has closed.
function revokeLogins(db,uid,device=null){
 const rows=db.prepare('delete from voice_logins where uid=? and (? is null or device=?) returning device,expires').all(uid,device,device)
 const block=db.prepare('insert or replace into revoked_devices select ?,? where ?>unixepoch()')
 for(const row of rows){
  const until=row.expires-loginLifetime+proofLifetime+16
  block.run(hash(row.device),until,until)
 }
}
function authorization(db,resolver){
 db.exec(`pragma secure_delete=on;pragma busy_timeout=2000;
  drop table if exists devices;
  create table if not exists voice_logins(device text primary key,uid text,expires integer);
  create index if not exists voice_expiry on voice_logins(expires);
  create table if not exists revoked_devices(fingerprint text primary key,expires integer)`)
 sweepLogins(db)
 checkpoint(db)
 const lookup=db.prepare('select uid from voice_logins where device=? and expires>unixepoch()')
 const blocked=db.prepare('select 1 from revoked_devices where fingerprint=? and expires>unixepoch()')
 const save=db.prepare('insert or replace into voice_logins values(?,?,unixepoch()+?)')
 return async(device,m)=>{
  const uid=m.uid
  if(typeof uid!=='string'||!/^[0-9]{15,20}$/.test(uid))return {relink:true}
  const existing=lookup.get(device)
  if(existing)return existing.uid===uid?{uid}:{relink:true}
  if(m.op!=='connect'||!m.proof)return {relink:true}
  try{
   const issued=await identity.verify(m.proof,device,uid,config.clientId,resolver)
   if(issued<=Date.now()/1000-proofLifetime||blocked.get(hash(device)))return {relink:true}
  }
  catch(e){return e.code==='ERR_JWKS_TIMEOUT'||e instanceof TypeError?{error:'offline'}:{relink:true}}
  save.run(device,uid,loginLifetime)
  return {uid}
 }
}
// Only forward Discord asset hashes. The desktop builds its own CDN URLs.
function guildImage(hash){
 return typeof hash==='string'&&/^(?:a_)?[a-f0-9]{32}$/i.test(hash)?hash:undefined
}
// A gateway guild may be partial at startup. Fill gaps once per guild, never
// once per listener or catalog poll. A slow Discord request cannot hold up voice.
function guildArtwork(bot){
 const cache=new Map()
 const invalidate=g=>cache.delete(g.id)
 bot.on('guildUpdate',invalidate)
 bot.on('guildDelete',invalidate)
 return c=>{
  const id=c.guildId,icon=guildImage(c.guild.icon),banner=guildImage(c.guild.banner)
  let saved=cache.get(id)
  if(saved&&(saved.icon!==icon||saved.banner!==banner||saved.until<=Date.now())){
   cache.delete(id)
   saved=null
  }
  if(!saved&&(!icon||!banner)&&bot.rest&&/^\d{1,20}$/.test(id)){
   saved={icon,banner,until:Date.now()+60000}
   cache.set(id,saved)
   bot.rest.get(D.Routes.guild(id),{signal:AbortSignal.timeout(6000)}).then(g=>{
    if(g?.id!==id||cache.get(id)!==saved)return
    saved.extraIcon=guildImage(g.icon)
    saved.extraBanner=guildImage(g.banner)
    saved.until=Date.now()+600000
   }).catch(()=>{}) // Keep the gateway values and retry after backoff.
  }
  return {guild:id,icon:icon||saved?.extraIcon,banner:banner||saved?.extraBanner}
 }
}
function stereo(pcm){
 const out=Buffer.alloc(pcm.length*4)
 for(let i=0;i<pcm.length;i+=2){
  const a=pcm.readInt16LE(i),b=i+2<pcm.length?pcm.readInt16LE(i+2):a
  for(let j=0;j<4;j++)out.writeInt16LE(j<2?a:(a+b)>>1,4*i+j*2)
 }
 return out
}
function playback(bot,voice=V,db=new (require('node:sqlite').DatabaseSync)(':memory:')){
 const library=require('./storage').serverLibrary(db)
 const artwork=guildArtwork(bot)
 const active=new Map(),recent=new Map()
 function inspect(uid){
  const found=[]
  let reason='Join a regular voice channel using your linked Discord account in a server with JohnBoard.'
  for(const g of bot.guilds.cache.values()){
   const v=g.voiceStates.cache.get(uid)
   if(!v?.channelId)continue
   const c=v.channel,me=g.voiceStates.cache.get(bot.user?.id)
   const here=me?.channelId===v.channelId
   if(v.serverMute||v.serverDeaf)reason='A server moderator has muted or deafened you.'
   else if(!c)reason='JohnBoard needs View Channel for your voice channel.'
   else if(c.type!==D.ChannelType.GuildVoice)reason='Choose a regular voice channel instead of a Stage.'
   else if(!c.permissionsFor(uid)?.has(D.PermissionFlagsBits.Speak))reason='Your Discord role needs Speak in this channel.'
   else if(here&&me.serverMute)reason='JohnBoard is server muted. Ask a moderator to unmute it.'
   else if(!c.speakable)reason='JohnBoard needs Speak in this channel.'
   else if(!c.joinable&&!(here&&c.full&&c.permissionsFor(bot.user.id)?.has([D.PermissionFlagsBits.ViewChannel,D.PermissionFlagsBits.Connect])))reason=c.full?'Your channel is full. Free a slot for JohnBoard.':'JohnBoard needs View Channel and Connect in this channel.'
   else found.push(c)
  }
  return {found,reason:found.length?undefined:reason}
 }
 function channels(uid){return inspect(uid).found}
 function stopClip(a){
  a.request=null
  a.player.stop(true)
  a.resource=a.clip=a.uid=a.session=null
 }
 function end(a){
  if(active.get(a.c.guildId)!==a)return
  active.delete(a.c.guildId)
  stopClip(a)
  if(a.conn.state.status!=='destroyed')a.conn.destroy()
 }
 // The first caller owns the connection until they leave Discord voice.
 // Last playback controls and short-lived desktop sockets are independent.
 function current(guild){
  const a=active.get(guild.id)
  if(a&&guild.voiceStates.cache.get(a.owner)?.channelId!==a.c.id){
   end(a)
   return
  }
  return a
 }
 function callState(c,uid){
  const a=current(c.guild)
  if(!a||a.c.id!==c.id||!a.connected)return {connected:false}
  // Only the owner receives a handle. A delayed Leave must never end a
  // newer connection, even if the same account brought the bot back.
  return a.owner===uid?{connected:true,leaveId:a.id}:{connected:true}
 }
 // Each Play gets a new handle, even when the same sound is played twice.
 // Only the desktop that started it may pause or resume that resource.
 function controls(a,uid,session){
  if(!session||a.uid!==uid)return false
  return a.session===session||!!session.device&&a.session?.device===session.device
 }
 function playbackState(a,uid,session){
  if(!a?.resource||a.playbackId!==a.request||!controls(a,uid,session))return null
  const remainingMs=Math.max(0,a.durationMs-(a.resource.playbackDuration||0))
  return {id:a.playbackId,paused:a.player.state.status===voice.AudioPlayerStatus.Paused,remainingMs}
 }
 bot.on('voiceStateUpdate',(old,v)=>{
  const a=active.get(v.guild.id)
  if(!a)return
  if((v.id===a.owner&&v.channelId!==a.c.id)||
     (v.id===bot.user.id&&(v.serverMute||v.channelId!==a.c.id)))end(a)
  else if(v.id===a.uid&&(v.channelId!==a.c.id||v.serverMute||v.serverDeaf))stopClip(a)
 })
 bot.on('channelDelete',c=>{
  const a=active.get(c.guildId)
  if(a?.c.id===c.id)end(a)
 })
 bot.on('guildDelete',g=>{const a=active.get(g.id);if(a)end(a)})
 bot.on('guildAvailable',current)
 const handle=async(uid,m,session)=>{
  // This operation covers every guild. It never uses a caller-supplied
  // author, guild or channel and needs no live Discord voice membership.
  if(m.op==='deleteData'||m.op==='logout'){
   if(!session?.device||uid!==m.uid||!db.prepare('select 1 from voice_logins where uid=? and device=? and expires>unixepoch()').get(uid,session.device))return {relink:true}
   if(m.op==='logout'){
    transaction(db,()=>revokeLogins(db,uid,session.device))
    checkpoint(db)
    return {signedOut:true}
   }
   if(m.confirm!=='delete-my-data')return {error:'confirmation'}
   const removed=library.removeUploads(uid,()=>revokeLogins(db,uid))
   recent.delete(uid)
   for(const a of active.values()){
    if(a.owner===uid)end(a)
    else if(a.uid===uid||removed.has(a.clip))stopClip(a)
   }
   checkpoint(db)
   return {deleted:true}
  }
  if(!bot.isReady())return {error:'offline'}
  if(m.op==='connect'){
   const {found,reason}=inspect(uid)
   return {reason,hostVersion,channels:found.map(c=>({
    id:c.id,deafened:!!c.guild.voiceStates.cache.get(uid)?.selfDeaf,
    server:c.guild.name,channel:c.name,name:c.guild.name+' / '+c.name,...artwork(c)
   }))}
  }
  const level=Math.max(0,Math.min(1,Number(m.volume)||0))
  if(m.op==='stop'||m.op==='volume'){
   for(const a of active.values())if(controls(a,uid,session)&&(!m.channel||m.channel===a.c.id)){
    // Legacy clients can stop only on the socket that started the sound.
    const matches=m.playbackId==null?a.session===session:m.playbackId===a.request
    if(!matches)continue
    if(m.op==='stop')stopClip(a)
    if(m.op==='volume')a.resource?.volume.setVolume(level)
   }
   return {}
  }
  const c=channels(uid).find(c=>c.id===m.channel)
  if(!c)return {error:'channel'}
  if(m.op==='leave'){
   const a=current(c.guild)
   if(!a||a.c.id!==c.id)return {left:false,call:{connected:false}}
   if(a.owner!==uid)return {error:'notOwner'}
   if(a.id!==m.leaveId)return {error:'callChanged'}
   end(a)
   return {left:true,call:{connected:false}}
  }
  if((m.op==='play'||m.op==='resume')&&c.guild.voiceStates.cache.get(uid)?.selfDeaf)return {error:'deafened'}
  if(m.op==='pause'||m.op==='resume'){
   const a=current(c.guild)
   const clip=a?.c.id===c.id&&playbackState(a,uid,session)
   if(!clip||!clip.remainingMs||clip.id!==m.playbackId)return {error:'clipChanged'}
   const pause=m.op==='pause'
   if(clip.paused!==pause&&!(pause?a.player.pause():a.player.unpause()))return {error:'clipChanged'}
   return {playback:playbackState(a,uid,session)}
  }
  // Older desktops send join when opening a library. Acknowledge without joining.
  if(m.op==='join')return {joined:true}
  // Include artwork even when the library revision is unchanged. The client
  // can pick up a host update or a changed Discord image without a new login.
  if(m.op==='catalog'&&m.artwork===true){
   const a=current(c.guild)
   return {...library.run(c.guildId,uid,m),artwork:{...artwork(c),hostVersion},call:callState(c,uid),
    playback:a?.c.id===c.id?playbackState(a,uid,session):null}
  }
  if(m.op!=='play')return library.run(c.guildId,uid,m)
  if(Date.now()-(recent.get(uid)||0)<350)return {error:'rate'}
  recent.set(uid,Date.now())
  setTimeout(()=>{if(Date.now()-recent.get(uid)>=350)recent.delete(uid)},2000).unref()
  let a=current(c.guild)
  if(a&&a.c.id!==c.id)return {error:'busy'}
  if(!a&&active.size>=12)return {error:'busy'}
  let pcm
  if(m.clip){
   const packets=library.read(c.guildId,String(m.clip))
   if(!packets)return {error:'missing'}
   pcm=decode(packets)
  }else{
  if(typeof m.audio!=='string'||m.audio.length>800000)return {error:'audio'}
  pcm=decode(Buffer.from(m.audio,'base64'))
  }
  if(!a){
   const player=voice.createAudioPlayer()
   const conn=voice.joinVoiceChannel({guildId:c.guildId,channelId:c.id,adapterCreator:c.guild.voiceAdapterCreator,selfDeaf:true,selfMute:false})
   a={c,conn,player,owner:uid,id:randomUUID(),connected:false}
   active.set(c.guildId,a)
   const fail=()=>end(a)
   conn.on('error',fail)
   conn.on(voice.VoiceConnectionStatus.Disconnected,fail)
   conn.on(voice.VoiceConnectionStatus.Destroyed,fail)
   // Release the finished clip without disconnecting the voice session.
   player.on(voice.AudioPlayerStatus.Idle,()=>{
    a.resource=null
    if(a.request===a.playbackId)a.clip=a.uid=a.session=null
   })
   player.on('error',error=>{if(error.resource===a.resource)player.stop(true)})
   conn.subscribe(player)
  }
  const request=a.request=randomUUID()
  a.uid=uid;a.session=session;a.clip=m.clip
  try{
   await voice.entersState(a.conn,voice.VoiceConnectionStatus.Ready,12000)
   if(current(c.guild)!==a)return {error:'cancelled'}
   a.connected=true
   if(a.request!==request)return {error:'cancelled'}
   if(!channels(uid).some(x=>x.id===c.id))return {error:'channel'}
   if(c.guild.voiceStates.cache.get(uid)?.selfDeaf)return {error:'deafened'}
   const resource=voice.createAudioResource(Readable.from([stereo(pcm)]),{inputType:voice.StreamType.Raw,inlineVolume:true})
   resource.volume.setVolume(level)
   a.resource=resource;a.player.play(resource)
   await voice.entersState(a.player,voice.AudioPlayerStatus.Playing,5000)
   if(active.get(c.guildId)!==a||a.request!==request)return {error:'cancelled'}
   a.playbackId=request
   a.durationMs=Math.ceil(pcm.length/48) // 24 kHz mono, 16-bit samples
   return {call:callState(c,uid),playback:playbackState(a,uid,session)}
  }catch{
   if(!a.connected)end(a)
   else if(a.request===request)a.player.stop(true)
   return {error:'failed'}
  }
 }
 handle.idle=()=>active.size===0
 return handle
}
function watchService(idle,interval=10000){
 if(!process.env.JB_HOST_DATA)return
 const marker=require('path').join(process.env.JB_HOST_DATA,'update.ready')
 // The Windows service holds the only reader of our stdout pipe. A blank
 // line is ignored by every released launcher. If the service disappears,
 // exit before Windows starts a replacement worker with the same identity.
 const supervised=process.platform==='win32'&&process.env.JB_OPERATOR_KEY&&!process.stdout.isTTY
 return setInterval(()=>{
  if(supervised){
   try{fs.writeSync(1,'\n')}catch{process.exit(0)}
  }
  if(idle()&&fs.existsSync(marker))process.exit(0)
 },interval).unref()
}
async function main(){
 let handler
 watchService(()=>handler?.idle())
 const pair=DHT.keyPair(fs.readFileSync(process.env.JB_OPERATOR_KEY||'operator.key'))
 if(pair.publicKey.toString('hex')!==config.voiceKey)throw Error()
 const db=new (require('node:sqlite').DatabaseSync)(require('path').join(process.env.JB_HOST_DATA||require('path').join(process.env.LOCALAPPDATA,'JohnBoardHost'),'devices.db'))
 const authenticate=authorization(db)
 setInterval(()=>{
  try{sweepLogins(db)}catch{console.error('Login cleanup will retry in one minute.')}
 },60000).unref()
 const bot=new D.Client({intents:[D.GatewayIntentBits.Guilds,D.GatewayIntentBits.GuildVoiceStates]})
 bot.on('error',()=>console.error('Discord gateway connection interrupted.'))
 const ready=require('node:events').once(bot,D.Events.ClientReady,{signal:AbortSignal.timeout(30000)})
 const token=fs.readFileSync(0,'utf8').trim()
 await Promise.all([ready,bot.login(token)])
 if(bot.user.id!==config.clientId)throw Error()
 handler=playback(bot,V,db)
 await serve(new DHT(),pair,authenticate,handler)
 console.log('JohnBoard bot online')
}
if(require.main===module)main().catch(()=>{console.error('Unable to start. Check the JohnBoard bot token, matching host key, Discord access and network.');process.exit(1)})
module.exports={authorization,playback,watchService,sweepLogins}

