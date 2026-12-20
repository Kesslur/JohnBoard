const DHT=require('hyperdht'),fs=require('fs')
const D=require('discord.js'),V=require('@discordjs/voice')
const {Readable}=require('node:stream')
const {decode}=require('./storage')
const config=require('./discord.json')
const {serve}=require('./wire')
function pairing(bot,db){
 db.exec('create table if not exists devices(device text primary key,uid text,expires integer);delete from devices where expires<=unixepoch()')
 const pending=new Map(),limits=new Map()
 function limit(key,ms){
  if(limits.has(key))return true
  limits.set(key,true);setTimeout(()=>limits.delete(key),ms).unref()
  return false
 }
 bot.on('interactionCreate',async i=>{
  if(!i.isButton()||!i.customId.startsWith('jb-'))return
  try{
   const [_,action,id]=i.customId.split('-')
   if(action==='revoke'){
    db.prepare('delete from devices where device=? and uid=?').run(id,i.user.id)
    return await i.update({content:'JohnBoard device disconnected.',components:[]})
   }
   const p=pending.get(id)
   if(!p||i.user.id!==p.uid||p.until<Date.now())return await i.reply({content:'This request expired. Open Discord voice to try again.',flags:64})
   pending.delete(id)
   if(action==='deny')return await i.update({content:'Request declined.',components:[]})
   if(action!=='approve')return
   db.prepare('insert or replace into devices values(?,?,unixepoch()+2592000)').run(p.device,p.uid)
   await i.update({content:'JohnBoard connected for 30 days. You can disconnect this device below.',components:[{type:1,components:[{type:2,style:2,label:'Disconnect device',custom_id:'jb-revoke-'+p.device}]}]})
  }catch{}
 })
 return async(device,m)=>{
  const uid=m.uid
  if(typeof uid!=='string'||!/^\d{15,21}$/.test(uid))return {error:'denied'}
  const linked=db.prepare('select 1 from devices where device=? and uid=? and expires>unixepoch()').get(device,uid)
  if(linked)return {uid}
  if(m.op!=='pair')return {pair:true}
  if(!bot.guilds.cache.some(g=>g.voiceStates.cache.get(uid)?.channelId))return {error:'channel'}
  if(limit('global',1000)||limit(uid,60000)||limit(device,60000))return {error:'rate'}
  const crypto=require('node:crypto'),id=crypto.randomBytes(16).toString('hex'),code=crypto.randomBytes(4).toString('hex').toUpperCase()
  pending.set(id,{uid,device,until:Date.now()+120000})
  setTimeout(()=>pending.delete(id),120000).unref()
  try{
   await bot.users.send(uid,{content:'JohnBoard device request • **'+code+'**\nApprove only if you requested this in JohnBoard and the codes match. This lets the device play clips in your current voice channel. Otherwise decline. Expires in 2 minutes.',components:[{type:1,components:[{type:2,style:3,label:'Approve device',custom_id:'jb-approve-'+id},{type:2,style:2,label:'Decline',custom_id:'jb-deny-'+id}]}]})
   return {code}
  }catch{pending.delete(id);return {error:'dm'}}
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
function playback(bot,voice=V){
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
  if(m.op==='connect')return {channels:channels(uid).map(c=>({id:c.id,name:c.guild.name+' / '+c.name}))}
  const level=Math.max(0,Math.min(1,Number(m.volume)||0))
  if(m.op!=='play'){
   for(const a of active.values())if(a.session===session&&a.uid===uid){
    if(m.op==='leave')end(a)
    if(m.op==='stop'){a.request=null;a.player.stop(true)}
    if(m.op==='volume')a.resource?.volume.setVolume(level)
   }
   return {}
  }
  const c=channels(uid).find(c=>c.id===m.channel)
  if(!c)return {error:'channel'}
  if(Date.now()-(recent.get(uid)||0)<350)return {error:'rate'}
  recent.set(uid,Date.now())
  setTimeout(()=>{if(Date.now()-recent.get(uid)>=350)recent.delete(uid)},2000).unref()
  let a=active.get(c.guildId)
  if(a&&a.c!==c)return {error:'busy'}
  if(!a&&active.size>=12)return {error:'busy'}
  if(typeof m.audio!=='string'||m.audio.length>800000)return {error:'audio'}
  const pcm=decode(Buffer.from(m.audio,'base64'))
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
   await voice.entersState(a.conn,voice.VoiceConnectionStatus.Ready,15000)
   if(active.get(c.guildId)!==a||a.request!==request)return {error:'cancelled'}
   if(!channels(uid).includes(c)){end(a);return {error:'channel'}}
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
 const bot=new D.Client({intents:[D.GatewayIntentBits.Guilds,D.GatewayIntentBits.GuildVoiceStates,D.GatewayIntentBits.DirectMessages]})
 bot.on('error',()=>console.error('Discord gateway connection interrupted.'))
 const ready=require('node:events').once(bot,D.Events.ClientReady,{signal:AbortSignal.timeout(30000)})
 const token=fs.readFileSync(0,'utf8').trim()
 await Promise.all([ready,bot.login(token)])
 if(bot.user.id!==config.clientId)throw Error()
 const db=new (require('node:sqlite').DatabaseSync)(require('path').join(process.env.JB_HOST_DATA||require('path').join(process.env.LOCALAPPDATA,'JohnBoardHost'),'devices.db'))
 const handler=playback(bot)
 await serve(new DHT(),pair,pairing(bot,db),handler)
 if(process.env.JB_HOST_DATA){
  const marker=require('path').join(process.env.JB_HOST_DATA,'update.ready')
  setInterval(()=>{if(handler.idle()&&fs.existsSync(marker))process.exit(0)},10000).unref()
 }
 console.log('JohnBoard bot online')
}
if(require.main===module)main().catch(()=>{console.error('Unable to start. Check the JohnBoard bot token, matching host key, Discord access and network.');process.exit(1)})
module.exports={pairing,playback}

