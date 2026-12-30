const assert=require('node:assert/strict'),{EventEmitter}=require('events')
const DHT=require('hyperdht'),D=require('discord.js'),V=require('@discordjs/voice')
const {serve,client}=require('./wire'),{authorization,playback,sweepLogins}=require('./host')
const uid='123456789012345678'
async function test(){
 const bot=new EventEmitter(),db=new (require('node:sqlite').DatabaseSync)(':memory:')
 let joins=0,encoded=0,stopped=0
 const g={id:'55',name:'Board',voiceStates:{cache:new Map()}}
 const c={guild:g,guildId:'55',id:'88',name:'Lobby',type:D.ChannelType.GuildVoice,joinable:true,speakable:true,permissionsFor:()=>({has:()=>true})}
 g.voiceStates.cache.set(uid,{channelId:'88',channel:c})
 bot.guilds={cache:new D.Collection([['55',g]])}
 bot.user={id:'99'}
 bot.isReady=()=>true
 const mock={...V,joinVoiceChannel:opts=>{
  joins++
  assert.equal(opts.channelId,'88');assert.equal(opts.selfDeaf,true);assert.equal(opts.selfMute,false)
  return Object.assign(new EventEmitter(),{state:{status:'ready'},subscribe(){},destroy(){}})
 },createAudioPlayer:()=>Object.assign(new EventEmitter(),{
  state:{status:V.AudioPlayerStatus.Playing},
  pause(){this.state.status=V.AudioPlayerStatus.Paused;return true},
  unpause(){this.state.status=V.AudioPlayerStatus.Playing;return true},
  stop(){stopped++},
  play(resource){this.done=(async()=>{for await(const packet of resource.playStream){assert(packet.length);encoded++}})()}
 }),entersState:async o=>o.done}
 const net=await require('hyperdht/testnet')(4)
 const node=()=>net.createNode({firewalled:false})
 const keys=DHT.keyPair(),device=DHT.keyPair()
 const {generateKeyPair,SignJWT}=require('jose')
 const {publicKey,privateKey}=await generateKeyPair('RS256')
 const nonce=require('./identity').nonce(device.publicKey.toString('hex'))
 const sign=(aud=require('./discord.json').clientId,exp='5m')=>new SignJWT({nonce}).setProtectedHeader({alg:'RS256'}).setIssuer('https://discord.com').setAudience(aud).setSubject(uid).setIssuedAt().setExpirationTime(exp).sign(privateKey)
 db.exec("create table devices(device text,uid text);insert into devices values('old','old')")
 const handle=playback(bot,mock,db)
 await serve(node(),keys,authorization(db,publicKey),handle)
 assert(!db.prepare("select 1 from sqlite_master where name='devices'").get())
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
 const greeting=await send('connect',{proof})
 const hostVersion=require('./package.json').version
 assert.equal(greeting.hostVersion,hostVersion)
 const room=greeting.channels[0]
 assert.deepEqual(room,{id:'88',deafened:false,guild:'55',server:'Board',channel:'Lobby',name:'Board / Lobby'})
 g.icon='1234567890abcdef'.repeat(2)
 g.banner='a_'+'fedcba0987654321'.repeat(2)
 assert.deepEqual((await send('connect')).channels,[{...room,icon:g.icon,banner:g.banner}])
 g.banner=null
 assert.deepEqual((await handle(uid,{op:'connect'},{})).channels,[{...room,icon:g.icon,banner:undefined}])
 g.icon='https://example.invalid/image.png';g.banner='../'+g.icon
 assert.deepEqual((await handle(uid,{op:'connect'},{})).channels,[{...room,icon:undefined,banner:undefined}])
 g.icon=null;g.banner='fedcba0987654321'.repeat(2)
 assert.deepEqual((await handle(uid,{op:'connect'},{})).channels,[{...room,icon:undefined,banner:g.banner}])
 // A partial guild must not block voice, request another server's metadata,
 // or make a new Discord REST call for every open desktop.
 const pending=[]
 bot.rest={get:(url,{signal})=>new Promise(resolve=>pending.push({url,signal,resolve}))}
 const artworkQuery={channel:'88',artwork:true}
 assert.equal((await send('catalog',{...artworkQuery,channel:'77'})).error,'channel')
 assert.equal(pending.length,0)
 const early=await send('catalog',artworkQuery)
 assert.deepEqual(early.artwork,{guild:g.id,banner:g.banner,hostVersion})
 const unchanged={...artworkQuery,version:early.version}
 assert.equal((await send('catalog',unchanged)).items,undefined)
 assert.equal(pending.length,1)
 assert.equal(pending[0].url,'/guilds/55')
 assert(pending[0].signal instanceof AbortSignal)
 const missingIcon='a_'+'c'.repeat(32)
 pending[0].resolve({id:g.id,icon:missingIcon,banner:'d'.repeat(32)})
 const recovered=await send('catalog',unchanged)
 assert.deepEqual(recovered.artwork,{guild:g.id,banner:g.banner,icon:missingIcon,hostVersion})
 assert.equal(recovered.version,early.version)
 assert.equal(recovered.items,undefined)
 assert.equal((await send('connect')).channels[0].icon,missingIcon)
 assert.equal(pending.length,1)
 bot.emit('guildUpdate',g,g)
 assert.equal((await send('catalog',unchanged)).artwork.icon,undefined)
 assert.equal(pending.length,2)
 g.icon='e'.repeat(32)
 bot.emit('guildUpdate',g,g)
 pending[1].resolve({id:g.id,icon:missingIcon})
 assert.equal((await send('catalog',unchanged)).artwork.icon,g.icon)
 assert.equal((await send('catalog',{channel:'88'})).artwork,undefined)
 assert.equal(joins,0)
 assert((await send('connect',{uid:'123456789012345679'})).relink)
 assert.equal((await send('play',{channel:'77'})).error,'channel')
 const {encode,hash}=require('./storage')
 const packets=encode(Buffer.alloc(48000)),audio=packets.toString('base64')
 const lookup={channel:'88',digest:hash(packets),size:packets.length}
 assert.equal((await send('checkUpload',{...lookup,channel:'77'})).error,'channel')
 assert((await send('checkUpload',lookup)).available)
 assert((await send('join',{channel:'88'})).joined)
 assert((await send('upload',{channel:'88',name:'Chime',tags:'game',audio})).saved)
 const {items,version}=await send('catalog',{channel:'88'})
 assert.equal(items[0].name,'Chime')
 const match={name:items[0].name,id:items[0].id}
 assert.deepEqual((await send('checkUpload',lookup)).match,match)
 const duplicate=await send('upload',{channel:'88',audio,name:'New name',tags:'new',digest:'0'.repeat(64)})
 assert.equal(duplicate.error,'duplicate')
 assert.deepEqual(duplicate.match,match)
 assert.equal((await send('catalog',{channel:'88',version})).items,undefined)
 assert((await send('preview',{channel:'88',id:items[0].id})).audio)
 assert.equal(joins,0)
 const first=await send('play',{channel:'88',volume:.7,clip:items[0].id})
 assert(first.call.connected&&first.call.leaveId)
 const other=connect()
 const control={channel:'88',playbackId:first.playback.id}
 assert((await send('pause',control)).playback.paused)
 assert.equal((await other.request({uid,op:'resume',...control})).playback.paused,false)
 assert.deepEqual((await send('catalog',{...artworkQuery,version})).call,first.call)
 const second='333333333333333333'
 assert.equal((await handle(second,{op:'catalog',channel:'88'},{})).error,'channel')
 g.voiceStates.cache.set(second,{channelId:'88',channel:c})
 const state=g.voiceStates.cache.get(second)
 state.selfMute=true
 assert.equal((await handle(second,{op:'connect'},{})).channels.length,1)
 state.selfDeaf=true
 assert.equal((await handle(second,{op:'connect'},{})).channels[0].deafened,true)
 assert.equal((await handle(second,{op:'play',channel:'88'},{})).error,'deafened')
 assert.equal((await handle(second,{op:'catalog',channel:'88'},{})).items.length,1)
 state.selfDeaf=false
 state.serverMute=true
 assert.equal((await handle(second,{op:'connect'},{})).channels.length,0)
 state.serverMute=false
 c.full=true;c.joinable=false
 assert.match((await handle(second,{op:'connect'},{})).reason,/full/)
 g.voiceStates.cache.set('99',{channelId:'88'})
 assert.equal((await handle(second,{op:'connect'},{})).channels.length,1)
 c.full=false;c.joinable=true
 const peerItems=(await handle(second,{op:'catalog',channel:'88'},{})).items
 assert.equal((await handle(second,{op:'upload',channel:'88',audio,name:'Other copy'},{})).error,'duplicate')
 assert.equal(peerItems[0].editable,0)
 assert.equal(peerItems[0].id,items[0].id)
 const replacement=await handle(second,{op:'play',channel:'88',clip:items[0].id,volume:.7},{})
 assert.deepEqual(replacement.call,{connected:true})
 assert.notEqual(replacement.playback.id,first.playback.id)
 assert.equal((await send('catalog',artworkQuery)).playback,null)
 assert.equal((await send('pause',control)).error,'clipChanged')
 assert.deepEqual((await handle(second,{op:'catalog',...artworkQuery},{})).call,{connected:true})
 assert.equal((await handle(second,{op:'leave',channel:'88',leaveId:first.call.leaveId},{})).error,'notOwner')
 assert.equal((await handle(second,{op:'remove',channel:'88',id:items[0].id},{})).error,'denied')
 const lib=require('./storage').serverLibrary(db)
 assert.equal(lib.run('55',uid,{op:'upload',audio,name:'Shared'}).error,'duplicate')
 const read=require('./storage').serverLibrary(db)
 const shared=read.run('55','other',{op:'catalog'}).items[0]
 assert.equal(shared.editable,0)
 assert.equal(read.run('55','other',{op:'preview',id:shared.id}).audio,audio)
 assert.equal(read.run('55','other',{op:'remove',id:shared.id}).error,'denied')
 assert.equal(read.run('56',uid,{op:'catalog'}).items.length,0)
 assert.equal(read.run('56',uid,{op:'preview',id:shared.id}).error,'missing')
 assert(read.run('55',uid,{op:'remove',id:shared.id}).saved)
 assert(read.run('55',uid,{op:'upload',audio,name:'Restored'}).saved)
 assert.equal(joins,1)
 assert(encoded>=50)
 await other.request({op:'stop',uid})
 assert.equal(stopped,0)
 await send('stop')
 assert.equal(stopped,0)
 // The same Discord identity retains Leave after the desktop socket changes.
 assert.deepEqual((await other.request({uid,op:'catalog',...artworkQuery})).call,first.call)
 const left=await other.request({uid,op:'leave',channel:'88',leaveId:first.call.leaveId})
 assert(left.left&&!left.call.connected)
 assert(handle.idle())
 assert.equal(stopped,1)
 assert.deepEqual((await send('catalog',{...artworkQuery,version})).call,{connected:false})
 await new Promise(resolve=>setTimeout(resolve,1050))
 const insertLogin=db.prepare('insert into voice_logins values(?,?,unixepoch()+?)')
 insertLogin.run('other-device',second,2592000)
 insertLogin.run('old-device',uid,0)
 sweepLogins(db)
 assert.equal(db.prepare('select count(*) n from voice_logins').get().n,2)
 insertLogin.run('same-account',uid,2592000)
 assert(lib.run('56',uid,{op:'upload',name:'Another guild',audio}).saved)
 assert(lib.run('57',second,{op:'upload',name:'Unaffected',audio}).saved)
 const before=await send('catalog',artworkQuery)
 const confirm='delete-my-data'
 assert((await impostor.request({uid,op:'deleteData',confirm})).relink)
 assert((await send('deleteData',{uid:second,confirm})).relink)
 assert.equal((await send('deleteData')).error,'confirmation')
 // A failed account transaction must roll back both authentication and uploads.
 db.exec("create trigger fail_delete before delete on guild_clips begin select raise(abort,'test');end")
 assert.equal((await send('deleteData',{confirm})).error,'failed')
 db.exec('drop trigger fail_delete')
 assert.equal((await send('catalog',artworkQuery)).version,before.version)
 assert.equal(db.prepare('select count(*) n from voice_logins where uid=?').get(uid).n,2)
 // No guild membership or voice connection required. Ignore foreign targets.
 g.voiceStates.cache.delete(uid)
 bot.isReady=()=>false
 assert((await send('deleteData',{confirm,author:second,channel:'77'})).deleted)
 bot.isReady=()=>true
 const after=await handle(second,{op:'catalog',...artworkQuery,version:before.version},{})
 assert.notEqual(after.version,before.version)
 assert.equal(after.items.length,0)
 assert.deepEqual(db.prepare('select author from guild_clips').all().map(r=>r.author),[second])
 assert.deepEqual(db.prepare('select uid from voice_logins').all().map(r=>r.uid),[second])
 assert((await other.request({uid,op:'catalog',...artworkQuery})).relink)
 assert((await send('connect',{proof})).relink)
 assert(db.prepare('select count(*) n from revoked_devices').get().n>0)
 db.exec('update revoked_devices set expires=0;update voice_logins set expires=0')
 sweepLogins(db)
 assert.equal(db.prepare('select count(*) n from revoked_devices').get().n,0)
 assert.equal(db.prepare('select count(*) n from voice_logins').get().n,0)
 assert((await send('connect')).relink)
 console.log('Signed login, device binding, guild art, playback, isolation, expiry and account deletion passed',encoded)
}
test().then(()=>process.exit(0),e=>{console.error(e);process.exit(1)})
