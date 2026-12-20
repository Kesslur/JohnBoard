const assert=require('node:assert/strict'),{EventEmitter}=require('events')
const DHT=require('hyperdht'),D=require('discord.js'),V=require('@discordjs/voice')
const {serve,client}=require('./wire'),{pairing,playback}=require('./host')
const uid='123456789012345678'
async function test(){
 const bot=new EventEmitter(),db=new (require('node:sqlite').DatabaseSync)(':memory:')
 let dm,encoded=0,stopped=0
 const g={id:'55',name:'Board',voiceStates:{cache:new Map()}}
 const c={guild:g,guildId:'55',id:'88',name:'Lobby',type:D.ChannelType.GuildVoice,joinable:true,speakable:true,permissionsFor:()=>({has:()=>true})}
 g.voiceStates.cache.set(uid,{channelId:'88',channel:c})
 bot.guilds={cache:new D.Collection([['55',g]])}
 bot.users={send:async(id,msg)=>{assert.equal(id,uid);dm=msg}}
 bot.isReady=()=>true
 const mock={...V,joinVoiceChannel:opts=>{
  assert.equal(opts.channelId,'88');assert.equal(opts.selfDeaf,true);assert.equal(opts.selfMute,false)
  return Object.assign(new EventEmitter(),{state:{status:'ready'},subscribe(){},destroy(){}})
 },createAudioPlayer:()=>Object.assign(new EventEmitter(),{stop(){stopped++},play(resource){this.done=(async()=>{for await(const packet of resource.playStream){assert(packet.length);encoded++}})()}}),entersState:async o=>o.done}
 const net=await require('hyperdht/testnet')(4)
 const node=()=>net.createNode({firewalled:false})
 const keys=DHT.keyPair(),device=DHT.keyPair()
 await serve(node(),keys,pairing(bot,db),playback(bot,mock))
 const connect=()=>client(keys.publicKey.toString('hex'),device,node())
 const a=connect()
 const send=(op,extra={})=>a.request({uid,op,...extra})
 assert((await send('connect')).pair)
 const result=await send('pair')
 assert(result.code&&dm.content.includes(result.code))
 const click=()=>bot.emit('interactionCreate',{isButton:()=>true,user:{id:uid},customId:dm.components[0].components[0].custom_id,update:async m=>{dm=m}})
 click()
 assert.equal((await send('connect')).channels[0].id,'88')
 assert((await send('connect',{uid:'123456789012345679'})).pair)
 assert.equal((await send('play',{channel:'77'})).error,'channel')
 const audio=require('./storage').encode(Buffer.alloc(48000)).toString('base64')
 assert(!(await send('play',{channel:'88',volume:.7,audio})).error)
 assert(encoded>=50)
 const other=connect()
 await other.request({op:'stop',uid})
 assert.equal(stopped,0)
 await send('stop')
 assert.equal(stopped,1)
 click()
 assert((await send('connect')).pair)
 console.log('Pair, approve, play, isolate, revoke passed. Encoded packets',encoded)
}
test().then(()=>process.exit(0),e=>{console.error(e);process.exit(1)})
