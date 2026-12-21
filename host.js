const DHT=require('hyperdht'),fs=require('fs')
const D=require('discord.js'),V=require('@discordjs/voice')
const {Readable}=require('node:stream')
const {decode}=require('./storage')
const config=require('./discord.json')
const {serve}=require('./wire')
const identity=require('./identity')
function authorization(db,resolver){
 db.exec('create table if not exists voice_logins(device text primary key,uid text,expires integer);delete from voice_logins where expires<=unixepoch()')
 const lookup=db.prepare('select uid from voice_logins where device=? and expires>unixepoch()')
 const save=db.prepare('insert or replace into voice_logins values(?,?,unixepoch()+2592000)')
 return async(device,m)=>{
  const uid=m.uid
  if(typeof uid!=='string'||!/^[0-9]{15,20}$/.test(uid))return {relink:true}
  const existing=lookup.get(device)
  if(existing)return existing.uid===uid?{uid}:{relink:true}
  if(m.op!=='connect'||!m.proof)return {relink:true}
  try{await identity.verify(m.proof,device,uid,config.clientId,resolver)}
  catch(e){return e.code==='ERR_JWKS_TIMEOUT'||e instanceof TypeError?{error:'offline'}:{relink:true}}
  save.run(device,uid)
  return {uid}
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
 const active=new Map(),recent=new Map()
 function channels(uid){
  return bot.guilds.cache.map(g=>g.voiceStates.cache.get(uid))
   .filter(v=>v&&!v.serverMute&&!v.selfMute&&!v.selfDeaf)
   .map(v=>v.channel).filter(c=>c?.type===D.ChannelType.GuildVoice&&c.joinable&&c.speakable&&c.permissionsFor(uid)?.has(D.PermissionFlagsBits.Speak))
 }
 function end(a){
  if(active.get(a.c.guildId)!==a)return
  active.delete(a.c.guildId);clearTimeout(a.timer)
  a.player.stop(true)
  if(a.conn.state.status!=='destroyed')a.conn.destroy()
 }
 bot.on('voiceStateUpdate',(old,v)=>{
  const a=active.get(v.guild.id)
  if(!a)return
  if((v.id===a.uid&&!channels(a.uid).includes(a.c))||
     (v.id===bot.user.id&&(v.serverMute||v.channelId!==a.c.id)))end(a)
 })
 const handle=async(uid,m,session)=>{
  if(!bot.isReady())return {error:'offline'}
  if(m.op==='connect')return {channels:channels(uid).map(c=>({id:c.id,guild:c.guildId,server:c.guild.name,channel:c.name,name:c.guild.name+' / '+c.name}))}
  const level=Math.max(0,Math.min(1,Number(m.volume)||0))
  if(['stop','leave','volume'].includes(m.op)){
   for(const a of active.values())if(a.session===session&&a.uid===uid){
    if(m.op==='leave')end(a)
    if(m.op==='stop'){a.request=null;a.player.stop(true)}
    if(m.op==='volume')a.resource?.volume.setVolume(level)
   }
   return {}
  }
  const c=channels(uid).find(c=>c.id===m.channel)
  if(!c)return {error:'channel'}
  if(m.op!=='join'&&m.op!=='play')return library.run(c.guildId,uid,m)
  if(m.op==='play'){
  if(Date.now()-(recent.get(uid)||0)<350)return {error:'rate'}
  recent.set(uid,Date.now())
  setTimeout(()=>{if(Date.now()-recent.get(uid)>=350)recent.delete(uid)},2000).unref()
  }
  let a=active.get(c.guildId)
  if(a&&a.c===c&&m.op==='join'){
   await voice.entersState(a.conn,voice.VoiceConnectionStatus.Ready,12000)
   return active.get(c.guildId)===a&&channels(uid).includes(c)?{joined:true}:{error:'channel'}
  }
  if(a&&a.c!==c)return {error:'busy'}
  if(!a&&active.size>=12)return {error:'busy'}
  let pcm
  if(m.op==='play'){
  if(m.clip){
   const packets=library.read(c.guildId,String(m.clip))
   if(!packets)return {error:'missing'}
   pcm=decode(packets)
  }else{
  if(typeof m.audio!=='string'||m.audio.length>800000)return {error:'audio'}
  pcm=decode(Buffer.from(m.audio,'base64'))
  }}
  if(!a){
   const player=voice.createAudioPlayer()
   const conn=voice.joinVoiceChannel({guildId:c.guildId,channelId:c.id,adapterCreator:c.guild.voiceAdapterCreator,selfDeaf:true,selfMute:false})
   a={c,conn,player}
   active.set(c.guildId,a)
   const fail=()=>end(a)
   conn.on('error',fail);player.on('error',fail)
   conn.on(voice.VoiceConnectionStatus.Disconnected,fail)
   conn.subscribe(player)
  }
  const request=a.request=Symbol()
  a.uid=uid;a.session=session
  clearTimeout(a.timer);a.timer=setTimeout(()=>end(a),90000)
  try{
   await voice.entersState(a.conn,voice.VoiceConnectionStatus.Ready,12000)
   if(active.get(c.guildId)!==a||a.request!==request)return {error:'cancelled'}
   if(!channels(uid).includes(c)){end(a);return {error:'channel'}}
   if(m.op==='join')return {joined:true}
   const resource=voice.createAudioResource(Readable.from([stereo(pcm)]),{inputType:voice.StreamType.Raw,inlineVolume:true})
   resource.volume.setVolume(level)
   a.resource=resource;a.player.play(resource)
   await voice.entersState(a.player,voice.AudioPlayerStatus.Playing,5000)
   return {}
  }catch{if(a.request===request)end(a);return {error:'failed'}}
 }
 handle.idle=()=>active.size===0
 return handle
}
async function main(){
 const pair=DHT.keyPair(fs.readFileSync(process.env.JB_OPERATOR_KEY||'operator.key'))
 if(pair.publicKey.toString('hex')!==config.voiceKey)throw Error()
 const bot=new D.Client({intents:[D.GatewayIntentBits.Guilds,D.GatewayIntentBits.GuildVoiceStates]})
 bot.on('error',()=>console.error('Discord gateway connection interrupted.'))
 const ready=require('node:events').once(bot,D.Events.ClientReady,{signal:AbortSignal.timeout(30000)})
 const token=fs.readFileSync(0,'utf8').trim()
 await Promise.all([ready,bot.login(token)])
 if(bot.user.id!==config.clientId)throw Error()
 const db=new (require('node:sqlite').DatabaseSync)(require('path').join(process.env.JB_HOST_DATA||require('path').join(process.env.LOCALAPPDATA,'JohnBoardHost'),'devices.db'))
 const handler=playback(bot,V,db)
 await serve(new DHT(),pair,authorization(db),handler)
 if(process.env.JB_HOST_DATA){
  const marker=require('path').join(process.env.JB_HOST_DATA,'update.ready')
  setInterval(()=>{if(handler.idle()&&fs.existsSync(marker))process.exit(0)},10000).unref()
 }
 console.log('JohnBoard bot online')
}
if(require.main===module)main().catch(()=>{console.error('Unable to start. Check the JohnBoard bot token, matching host key, Discord access and network.');process.exit(1)})
module.exports={authorization,playback}

