// Offline Discord gateway and voice adapter. Never join a real channel.
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const D=require('discord.js'),V=require('@discordjs/voice')
const {playback}=require('./host')
const {encode}=require('./storage')
const owner='11111',friend='22222'

function fixture(first=owner){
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
   return {volume:{setVolume(value){this.value=value}}}
  },
  createAudioPlayer(){
   const player=Object.assign(new EventEmitter(),{
    play(resource){this.resource=resource;this.plays=(this.plays||0)+1},
    stop(){this.resource=null;this.emit(V.AudioPlayerStatus.Idle)}
   })
   players.push(player)
   return player
  },
  async entersState(target,status){
   if(status===V.VoiceConnectionStatus.Ready)await ready
   return target
  }
 }
 const handle=playback(bot,voice)
 const audio=encode(Buffer.alloc(4800)).toString('base64')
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
