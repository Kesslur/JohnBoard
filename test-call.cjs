// Offline Discord gateway and voice adapter. Never join a real channel.
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const D=require('discord.js'),V=require('@discordjs/voice')
const {playback}=require('./host')
const {encode}=require('./storage')
const owner='11111',friend='22222'

function fixture(first=owner,realAudio=false,db){
 const guild={id:'55',name:'Studio',voiceStates:{cache:new Map()}}
 const room={guild,guildId:guild.id,id:'90',name:'Lounge',type:D.ChannelType.GuildVoice,
  joinable:true,speakable:true,permissionsFor:()=>({has:()=>true})}
 const bot=Object.assign(new EventEmitter(),{guilds:{cache:new Map([[guild.id,guild]])},user:{id:'99'},isReady:()=>true})
 const calls=[],players=[]
 let ready
 const voice={...V,
  joinVoiceChannel(options){
   assert.equal(options.selfDeaf,true)
   const conn=Object.assign(new EventEmitter(),{options,state:{status:'ready'},destroy(){
    assert.notEqual(this.state.status,'destroyed')
    this.state.status='destroyed'
    this.emit('destroyed')
   },subscribe(player){this.player=player}})
   calls.push(conn)
   return conn
  },
  createAudioResource(stream){
   stream.destroy()
   return {playbackDuration:0,volume:{setVolume(value){this.value=value}}}
  },
  createAudioPlayer(){
   const player=Object.assign(new EventEmitter(),{
    state:{status:V.AudioPlayerStatus.Idle},
    play(resource){this.state.status=V.AudioPlayerStatus.Playing;this.resource=resource;this.plays=(this.plays||0)+1},
    pause(){this.state.status=V.AudioPlayerStatus.Paused;return true},
    unpause(){this.state.status=V.AudioPlayerStatus.Playing;return true},
    stop(){this.resource=null;this.state.status=V.AudioPlayerStatus.Idle;this.emit(V.AudioPlayerStatus.Idle)}
   })
   players.push(player)
   return player
  },
  async entersState(target,status){
   if(status===V.VoiceConnectionStatus.Ready)await ready
   return target
  }
 }
 if(realAudio){
  voice.createAudioResource=V.createAudioResource
  voice.createAudioPlayer=()=>{
   const player=V.createAudioPlayer({behaviors:{noSubscriber:V.NoSubscriberBehavior.Play}})
   players.push(player)
   return player
  }
  voice.entersState=(target,status,timeout)=>status===V.VoiceConnectionStatus.Ready?target:V.entersState(target,status,timeout)
 }
 const handle=playback(bot,voice,db)
 const audio=encode(Buffer.alloc(realAudio?48000:4800)).toString('base64')
 function move(id,channel=room,extra={}){
  const old=guild.voiceStates.cache.get(id)
  const state={guild,id,channel,channelId:channel?.id??null,...extra}
  if(channel)guild.voiceStates.cache.set(id,state)
  else guild.voiceStates.cache.delete(id)
  bot.emit('voiceStateUpdate',old,state)
 }
 move(first);move(friend)
 const play=(uid=first,session={})=>handle(uid,{op:'play',audio,channel:room.id,volume:.65},session)
 const state=async(uid=first)=> (await handle(uid,{op:'catalog',artwork:true,channel:room.id},{})).call
 const leave=(uid,leaveId,channel=room.id)=>handle(uid,{op:'leave',leaveId,channel},{})
 return {bot,room,guild,calls,players,move,handle,play,state,leave,waitUntil:promise=>{ready=promise}}
}
module.exports=fixture

if(require.main===module){
 const test=require('node:test')
 function clock(t){t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()});return t.mock.timers}
 test('Deletion stops an erased sound, preserves another caller and revokes only the requested logins',async t=>{
  const time=clock(t)
  const db=new (require('node:sqlite').DatabaseSync)(':memory:')
  require('./host').authorization(db)
  const {handle,play,players,state,room}=fixture(owner,false,db)
  const login=db.prepare('insert into voice_logins values(?,?,unixepoch()+2592000)')
  login.run('a',owner);login.run('b',friend);login.run('c',friend)
  const revoke=(uid,device,op='deleteData')=>handle(uid,{op,uid,confirm:'delete-my-data'},{device})
  assert((await revoke(friend,'c','logout')).signedOut)
  assert((await revoke(friend,'c')).relink)
  const library=require('./storage').serverLibrary(db)
  const audio=encode(Buffer.alloc(4800)).toString('base64')
  assert(library.run('55',friend,{op:'upload',audio}).saved)
  const clip=library.run('55',owner,{op:'catalog'}).items[0].id
  const {call}=await handle(owner,{op:'play',clip,channel:room.id},{device:'a'})
  assert(players[0].resource)
  assert((await revoke(friend,'b')).deleted)
  assert(!players[0].resource)
  assert.deepEqual(await state(),call)
  time.tick(400)
  assert((await play(owner,{device:'a'})).playback)
  assert((await revoke(owner,'a')).deleted)
  assert(handle.idle())
  assert(!players[0].resource)
  db.close()
 })
 test('Pause preserves the same audio and only its player can resume it',async t=>{
  const time=clock(t)
  const {handle,play,players,calls,room,move,state}=fixture()
  const device={device:'desktop'},other={device:'other'}
  const {call,playback}=await play(owner,device)
  const control=(op,uid=owner,session=device,id=playback.id)=>handle(uid,{op,channel:room.id,playbackId:id,artwork:true},session)
  const resource=players[0].resource
  resource.playbackDuration=40
  assert.equal((await control('pause',friend)).error,'clipChanged')
  assert.equal((await control('pause',owner,other)).error,'clipChanged')
  assert.equal((await control('catalog',owner,other)).playback,null)
  const frozen={id:playback.id,paused:true,remainingMs:60}
  assert.deepEqual((await control('pause')).playback,frozen)
  time.tick(86400000)
  assert.deepEqual((await control('pause')).playback,frozen)
  assert.deepEqual((await control('catalog',owner,{...device})).playback,frozen)
  move(owner,room,{selfDeaf:true})
  assert.equal((await control('resume')).error,'deafened')
  move(owner,room,{selfMute:true})
  assert.deepEqual((await control('resume',owner,{...device})).playback,{...frozen,paused:false})
  assert.equal(players[0].resource,resource)
  assert.equal(players[0].plays,1)
  await control('pause')
  const next=await play(owner,device)
  assert.notEqual(next.playback.id,playback.id)
  assert.equal((await control('resume')).error,'clipChanged')
  await control('stop')
  assert.equal((await control('catalog')).playback.id,next.playback.id)
  await play(friend,other)
  assert.equal((await control('catalog')).playback,null)
  assert.equal((await control('pause',owner,device,next.playback.id)).error,'clipChanged')
  assert.equal(calls.length,1)
  assert.deepEqual(await state(),call)
  move(owner,null)
  assert(handle.idle())
 })
 test('Real Discord player freezes past the end time, resumes and finishes without rejoining',async t=>{
  const wait=require('node:timers/promises').setTimeout
  const {handle,play,players,calls,room,move,state}=fixture(owner,true)
  t.after(()=>move(owner,null))
  const device={}
  const {playback,call}=await play(owner,device)
  const control=op=>handle(owner,{op,channel:room.id,playbackId:playback.id},device)
  const player=players[0],resource=player.state.resource
  for(let i=0;i<100&&resource.playbackDuration<60;i++)await wait(20)
  const paused=await control('pause')
  assert(paused.playback.paused)
  const position=resource.playbackDuration
  assert(position>=60&&position<1000)
  assert.equal(paused.playback.remainingMs,1000-position)
  await wait(1100)
  assert.equal(player.state.status,V.AudioPlayerStatus.Paused)
  assert.equal(resource.playbackDuration,position)
  assert.equal((await control('resume')).playback.paused,false)
  assert.equal(player.state.resource,resource)
  await V.entersState(player,V.AudioPlayerStatus.Idle,3000)
  assert.equal(resource.playbackDuration,1000)
  assert.equal((await control('resume')).error,'clipChanged')
  assert.equal(calls.length,1)
  assert.deepEqual(await state(),call)
 })
 test('Silence, Stop, self mute, deafen and a different player never transfer the call',async t=>{
  const time=clock(t)
  const {bot,room,calls,players,move,handle,play,state,leave}=fixture()
  assert((await handle(owner,{op:'join',channel:room.id},{})).joined)
  assert.deepEqual(await state(),{connected:false})
  assert.equal(calls.length,0)
  const session={}
  const {call}=await play(owner,session)
  assert(call.connected&&call.leaveId)
  const first=calls[0]
  await handle(owner,{op:'stop',channel:room.id},session)
  assert.equal(players[0].resource,null)
  move(owner,room,{selfMute:true,selfDeaf:true})
  time.tick(86400000)
  assert.equal(first.state.status,'ready')
  assert(!handle.idle())
  assert.deepEqual(await state(),call)
  assert.equal((await play()).error,'deafened')
  const other={}
  assert.deepEqual((await play(friend,other)).call,{connected:true})
  assert.equal(calls.length,1)
  await handle(owner,{op:'stop',channel:room.id},session)
  assert(players[0].resource)
  move(friend,null)
  assert(!players[0].resource)
  time.tick(86400000)
  assert.deepEqual(await state(),call)
  move(owner,null)
  assert.equal(first.state.status,'destroyed')
  assert.equal(first.player.resource,null)
  assert(handle.idle())
  move(friend)
  const next=await play(friend)
  assert(next.call.leaveId)
  assert.equal(calls.length,2)
  bot.emit('voiceStateUpdate',null,{guild:room.guild,id:owner,channelId:null})
  assert(!handle.idle())
  assert((await leave(friend,next.call.leaveId)).left)
  assert(handle.idle())
 })
 test('Only the original account can disconnect the matching call, even after a reconnect',async t=>{
  const time=clock(t)
  const {calls,move,room,play,leave,state,handle}=fixture()
  const {call}=await play()
  await play(friend)
  assert.deepEqual(await state(friend),{connected:true})
  assert.equal((await leave(friend,call.leaveId)).error,'notOwner')
  assert.equal((await leave(owner,call.leaveId,'77')).error,'channel')
  assert.equal((await leave(owner)).error,'callChanged')
  assert.equal((await leave(owner,'stale')).error,'callChanged')
  assert.deepEqual(await state(),call)
  assert((await leave(owner,call.leaveId)).left)
  assert.equal(calls[0].state.status,'destroyed')
  assert.equal((await leave(owner,call.leaveId)).left,false)
  assert.deepEqual(await state(),{connected:false})
  time.tick(1000)
  const newer=(await play()).call
  assert.notEqual(newer.leaveId,call.leaveId)
  assert.equal((await leave(owner,call.leaveId)).error,'callChanged')
  assert.deepEqual(await state(),newer)
  time.tick(1000)
  await play(friend)
  move(owner,{...room,id:'91'})
  assert(handle.idle())
  assert(!calls[1].player.resource)
 })
 test('Owner leaving mid-join cancels playback and a later join is isolated',async t=>{
  clock(t)
  const {calls,handle,play,move,waitUntil,state}=fixture()
  const gate=Promise.withResolvers()
  waitUntil(gate.promise)
  const pending=play()
  move(owner,null)
  assert(handle.idle())
  waitUntil(null)
  const next=await play(friend)
  gate.resolve()
  assert.equal((await pending).error,'cancelled')
  assert(!calls[0].player.plays)
  assert.deepEqual(await state(friend),next.call)
  move(friend,null)
  assert(handle.idle())
 })
 test('Kicks, deleted channels, connection loss and guild removal release voice slots',async t=>{
  const time=clock(t)
  const {bot,calls,room,guild,move,play,handle,waitUntil}=fixture()
  for(const disconnect of [
   ()=>move(bot.user.id,null),
   ()=>bot.emit('channelDelete',room),
   ()=>calls.at(-1).emit(V.VoiceConnectionStatus.Disconnected),
   ()=>bot.emit('guildDelete',guild),
   ()=>{guild.voiceStates.cache.delete(owner);bot.emit('guildAvailable',guild)}
  ]){
   move(owner)
   assert((await play()).call.connected)
   disconnect()
   assert.equal(calls.at(-1).state.status,'destroyed')
   assert(handle.idle())
   time.tick(1000)
  }
  move(owner)
  waitUntil(Promise.reject(Error('simulated handshake failure')))
  assert.equal((await play()).error,'failed')
  assert(handle.idle())
 })
}
