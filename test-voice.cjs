const assert=require('node:assert/strict'),{EventEmitter}=require('events')
const DHT=require('hyperdht'),D=require('discord.js'),V=require('@discordjs/voice')
const {serve,client}=require('./wire'),{authorization,playback}=require('./host')
const uid='123456789012345678'
async function test(){
 const bot=new EventEmitter(),db=new (require('node:sqlite').DatabaseSync)(':memory:')
 let encoded=0,stopped=0
 const g={id:'55',name:'Board',voiceStates:{cache:new Map()}}
 const c={guild:g,guildId:'55',id:'88',name:'Lobby',type:D.ChannelType.GuildVoice,joinable:true,speakable:true,permissionsFor:()=>({has:()=>true})}
 g.voiceStates.cache.set(uid,{channelId:'88',channel:c})
 bot.guilds={cache:new D.Collection([['55',g]])}
 bot.isReady=()=>true
 const mock={...V,joinVoiceChannel:opts=>{
  assert.equal(opts.channelId,'88');assert.equal(opts.selfDeaf,true);assert.equal(opts.selfMute,false)
  return Object.assign(new EventEmitter(),{state:{status:'ready'},subscribe(){},destroy(){}})
 },createAudioPlayer:()=>Object.assign(new EventEmitter(),{stop(){stopped++},play(resource){this.done=(async()=>{for await(const packet of resource.playStream){assert(packet.length);encoded++}})()}}),entersState:async o=>o.done}
 const net=await require('hyperdht/testnet')(4)
 const node=()=>net.createNode({firewalled:false})
 const keys=DHT.keyPair(),device=DHT.keyPair()
 const {generateKeyPair,SignJWT}=require('jose')
 const {publicKey,privateKey}=await generateKeyPair('RS256')
 const nonce=require('./identity').nonce(device.publicKey.toString('hex'))
 const sign=(aud=require('./discord.json').clientId,exp='5m')=>new SignJWT({nonce}).setProtectedHeader({alg:'RS256'}).setIssuer('https://discord.com').setAudience(aud).setSubject(uid).setIssuedAt().setExpirationTime(exp).sign(privateKey)
 await serve(node(),keys,authorization(db,publicKey),playback(bot,mock))
 const connect=()=>client(keys.publicKey.toString('hex'),device,node())
 const a=connect()
 const send=(op,extra={})=>a.request({uid,op,...extra})
 const appId=require('./discord.json').clientId
 const proof=await sign([appId])
 await require('./identity').verify(await sign(),device.publicKey.toString('hex'),uid,appId,publicKey)
 assert((await send('connect')).relink)
 for(const invalid of [await sign('wrong'),await sign(['wrong']),await sign([appId,'wrong']),await sign(undefined,1),proof.slice(0,-8)+'AAAAAAAA']){
  assert((await send('connect',{proof:invalid})).relink)
 }
 const impostor=client(keys.publicKey.toString('hex'),DHT.keyPair(),node())
 assert((await impostor.request({uid,op:'connect',proof})).relink)
 assert((await send('connect',{proof,uid:'123456789012345679'})).relink)
 assert.equal((await send('connect',{proof})).channels[0].id,'88')
 assert.equal((await send('connect')).channels[0].id,'88')
 assert((await send('connect',{uid:'123456789012345679'})).relink)
 assert.equal((await send('play',{channel:'77'})).error,'channel')
 const audio=require('./storage').encode(Buffer.alloc(48000)).toString('base64')
 assert(!(await send('play',{channel:'88',volume:.7,audio})).error)
 assert(encoded>=50)
 const other=connect()
 await other.request({op:'stop',uid})
 assert.equal(stopped,0)
 await send('stop')
 assert.equal(stopped,1)
 db.exec('update voice_logins set expires=0')
 assert((await send('connect')).relink)
 console.log('Signed login, device binding, playback, isolation and expiry passed',encoded)
}
test().then(()=>process.exit(0),e=>{console.error(e);process.exit(1)})
