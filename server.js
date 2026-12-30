const express=require('express'),app=express(),{DatabaseSync}=require('node:sqlite'),{randomUUID:id}=require('crypto'),fs=require('fs')
const {CLIENT_ID=require("./discord.json").clientId,BASE_URL='http://localhost:3847',PORT=3847,HOST='127.0.0.1'}=process.env
const service=false
if(HOST!=='127.0.0.1')throw Error('Local mode requires loopback')
const secure=BASE_URL.startsWith('https:'),auth=!!CLIENT_ID,redirect=BASE_URL+'/callback'
const db=new DatabaseSync(process.env.DB||'library.db')
db.exec(`pragma journal_mode=WAL;pragma secure_delete=on;pragma busy_timeout=2000;
create table if not exists sounds(owner text,id text,name text,tags text,icon text,color integer,duration real,wave text,fav integer default 0,recent integer default 0,pcm blob,primary key(owner,id));
create table if not exists sessions(key text primary key,owner text,name text,expires integer);
create index if not exists session_expiry on sessions(expires);`)
const q=s=>db.prepare(s)
const storage=require('./storage'),library=storage.library(db,service)
const deleting=new Set()
const live=key=>q('select * from sessions where key=? and expires>unixepoch()').get(key)
function session(res,owner,name,seconds=2592000){
 const key=id()
 q('insert into sessions values(?,?,?,unixepoch()+?)').run(key,owner,name,seconds)
 res.cookie('sid',key,{httpOnly:true,secure,sameSite:'lax',maxAge:seconds*1000})
 return key
}
app.use((req,res,next)=>{
 if(!['localhost:'+PORT,'127.0.0.1:'+PORT].includes(req.headers.host))return res.sendStatus(403)
 if(req.method!=='GET'&&req.headers.origin!==BASE_URL)return res.sendStatus(403)
 res.set('X-Content-Type-Options','nosniff').set('Referrer-Policy','no-referrer').set('X-Frame-Options','DENY')
 if(['/login','/callback','/logout'].includes(req.path)||req.path.startsWith('/desktop/'))res.set('Cache-Control','no-store')
 req.key=req.headers.cookie?.match(/(?:^|; )sid=([\w-]+)/)?.[1]||''
 req.user=live(req.key)
 if(req.user&&deleting.has(req.user.owner))return res.status(409).send('Deletion in progress.')
 next()
})
// Retire only unchanged bundled clips. Preserve private uploads and renamed clips.
const retired=[["Message", "mail", "8e5fc464b7c1f322c587826c6de4a914f2f94841e355f3947424f6dfe934e314"], ["Sub Pulse", "radio", "72208040ffceac390c3f6e7f9bb0b09790dfaa11a9adcc795c184a154ccfd32b"], ["Victory", "trophy", "b852620e24bcef6634e3e60292110098239722d60a9d2ff70ce9f3e7832a388f"], ["Quick Bounce", "orbit", "2a009e55f23287fc3790ed52185394bd55c7a6ed68672b8eb93b3d26db890640"], ["Alarm Clock", "alarm-clock", "74571b920cf73e451efddad04963d482bd9d51792664a5473e331035873aa57c"], ["Robot Hello", "bot", "6ed8842a68e57ffec4605deb4d6a68a2d51f137cd7cd3f08495eace71f9ab78f"], ["Deep Impact", "bomb", "e2620f4ec9dc7da05dcaf53b612110f49054e1301c5cec9b66d5701b386d8be6"], ["Magic Sparkle", "sparkles", "defa16e05781a94ef05eac8631038961a0f2bd0964c55806afbcaaeb75d6c57b"], ["Arcade Fail", "ghost", "5d77b08bacacb33d0f5ec60dc189a6d1ffe822bd3d8f282d1ebfddfee656ed64"], ["Drum Roll", "drum", "184b14be862ed7d455578c92e388203066386b9705545b01b7edccefd2fba219"], ["Doorbell", "bell", "0093ebd860b119a83605810c2ed6dd5175dd7966ee19efd9aa189b1be9bf67cc"], ["Laser Blast", "zap", "d8e6c30b36849f7c4f079d53213ad702fb0aed2334436acc48aa240adf8cefba"], ["Bubble Pop", "bubbles", "f0d0fecb173cf8df881485e597fd3fb76ff6cba8cc9b15e7e16ae2d5e0f651c1"], ["Level Up", "gamepad-2", "7db035863abe14d4ab9a1d11c6703e9a50f95d8b9214c75a990f876428262f1b"], ["Sad Trombone", "frown", "fa7e0fc05cc1a2f53861237e6f1ecb769766605f6902bbeac9b08fcf7a2f470d"], ["Bass Drop", "audio-lines", "3ef8d0686143c82de33ef15a6ad3df87aed9f4cc4cf71ebdf82c76f24026a0b5"], ["Coin Pickup", "coins", "769048d8f9543e8a446e0dd1a1ecf787ace68b120dc80bcdb11d271410d94edd"], ["Air Horn", "megaphone", "5d4563a71df64ef406747b5307f0fffced0295b6a31e45ee75364af1a47d0bf9"]]
if(!q('pragma user_version').get().user_version){
 db.exec('begin immediate')
 for(const [name,icon,digest] of retired){
  for(const a of q('select rowid,digest,pcm from sounds where name=? and icon=? and (author=owner or author is null)').all(name,icon)){
   if((a.digest||(a.pcm&&storage.hash(a.pcm)))===digest)q('delete from sounds where rowid=?').run(a.rowid)
  }
 }
 db.exec('pragma user_version=1;commit')
}
app.use(express.static('public'))
app.get('/icons.js',(r,s)=>s.sendFile(require.resolve('lucide').replace(/cjs.*$/,'umd/lucide.min.js')))
const identity=require('./identity')
const pending=new Map()
function begin(r,s,desktop){
 if(desktop&&(!r.user||secure))return s.sendStatus(403)
 if(!auth)return s.sendStatus(503)
 const state=id(),crypto=require('node:crypto')
 const verifier=crypto.randomBytes(32).toString('base64url')
 const code_challenge=crypto.createHash('sha256').update(verifier).digest('base64url')
 const url='https://discord.com/oauth2/authorize?'+new URLSearchParams({client_id:CLIENT_ID,response_type:'code',scope:'openid identify',nonce:identity.nonce(identity.device(verifier).publicKey),redirect_uri:redirect,state,code_challenge,code_challenge_method:"S256"})
 if(desktop){
  const flow={key:r.key,verifier}
  pending.set(state,flow)
  setTimeout(()=>pending.delete(state),300000).unref()
  return s.json({url,state})
 }
 s.cookie('pkce',verifier,{httpOnly:true,secure,sameSite:'lax',maxAge:300000})
 s.cookie('state',state,{httpOnly:true,secure,sameSite:'lax',maxAge:300000})
 s.redirect(url)
}
app.get('/login',(r,s)=>begin(r,s,false))
app.post('/desktop/login',(r,s)=>begin(r,s,true))
app.post('/desktop/claim/:state',async(r,s)=>{
 const flow=pending.get(r.params.state)
 if(!flow||!r.user||flow.key!==r.key)return s.sendStatus(403)
 if(!flow.user&&!flow.error)return s.sendStatus(202)
 pending.delete(r.params.state)
 if(flow.error)return s.status(401).json({reason:flow.error})
 if(!await signIn(r,s,flow.user))return s.status(409).json({reason:'expired'})
 s.sendStatus(200)
})
app.get('/callback',async(r,s)=>{
 const {code,state}=r.query
 const flow=pending.get(state)
 if(flow?.used)return s.sendStatus(410)
 if(flow)flow.used=true
 function fail(reason){
  if(!flow)return s.redirect('/?login='+reason)
  flow.error=reason
  return s.type('text').send('JohnBoard could not finish sign-in ('+reason+'). Return to JohnBoard. You do not need to invite the bot again.')
 }
 const code_verifier=flow?.verifier||r.headers.cookie?.match(/(?:^|; )pkce=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1]
 s.set('Cache-Control','no-store')
 if(!auth||!code_verifier||typeof state!=='string'||(!flow&&!r.headers.cookie?.split('; ').includes('state='+state)))return s.redirect('/?login=expired')
 s.clearCookie('state').clearCookie('pkce')
 if(typeof code!=='string')return fail('cancelled')
 let user,step="exchange"
 try{
 const token=await fetch('https://discord.com/api/oauth2/token',{signal:AbortSignal.timeout(12000),method:'POST',body:new URLSearchParams({client_id:CLIENT_ID,code_verifier,grant_type:'authorization_code',code,redirect_uri:redirect})}).then(x=>x.json())
 if(!token.access_token)return fail(['invalid_grant','invalid_client','invalid_scope'].includes(token.error)?token.error:step)
 step='profile'
 const profile=await fetch('https://discord.com/api/users/@me',{signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+token.access_token}}).then(x=>x.json())
 if(!profile.id)return fail(step)
 user={id:profile.id,name:profile.global_name||profile.username,proof:token.id_token}
 step='signature'
 const {seed,publicKey}=identity.device(code_verifier)
 await identity.verify(token.id_token,publicKey,user.id,CLIENT_ID)
 step='windows-storage'
 user.sealed=await require('./voice').protect(JSON.stringify({seed:seed.toString('base64')}),true)
 }catch(e){
  const claim=['nonce','iss','aud','exp','iat','sub'].includes(e.claim)?'-'+e.claim:''
  const code=/^ERR_(JWT|JWS|JWKS|JOSE)_[A-Z_]+$/.test(e.code)?'-'+e.code:''
  return fail(e.step||step+code+claim)
 }
 if(deleting.has(user.id)||r.user&&!live(r.key))return fail('expired')
 if(flow){
  if(pending.get(state)!==flow||!live(flow.key))return s.sendStatus(410)
  flow.user=user
  return s.send('<body style="background:#191921;color:white;font:18px system-ui;text-align:center;padding:15vh"><h1>Discord authorized</h1>Return to JohnBoard. You can close this tab.</body>')
 }
 if(!await signIn(r,s,user))return fail('expired')
 s.redirect('/')
})
async function signIn(r,s,user){
 if(deleting.has(user.id))return false
 if(r.user&&!r.user.owner.startsWith('guest-')){
  await voice.signOut(r.key,r.user.owner)
  if(!live(r.key)||deleting.has(r.user.owner)||deleting.has(user.id))return false
 }
 if(r.user)peers.close(r.user.owner)
 if(r.user?.owner.startsWith('guest-')&&!q('select 1 from sounds where owner=?').get(user.id)){
  q('update or ignore jb_rooms set owner=? where owner=?').run(user.id,r.user.owner)
  q('update sounds set owner=?,author=? where owner=?').run(user.id,user.id,r.user.owner)
 }
 if(r.user?.owner.startsWith('guest-')&&q('select 1 from sounds where owner=? union all select 1 from jb_rooms where owner=? limit 1').get(r.user.owner,r.user.owner))
  s.cookie('guest',r.key,{httpOnly:true,sameSite:'lax',maxAge:34560000000})
 else if(r.user)clearSessions(q('delete from sessions where key=? returning key,owner').all(r.key))
 const key=session(s,user.id,user.name)
 voice.save(key,user.id,user.sealed,user.proof)
 return true
}
function resetCookies(r,s){
 const guestKey=r.headers.cookie?.match(/(?:^|; )guest=([\w-]+)/)?.[1]
 if(guestKey&&live(guestKey)?.owner.startsWith('guest-'))s.cookie('sid',guestKey,{httpOnly:true,sameSite:'lax',maxAge:34560000000})
 else s.clearCookie('sid')
 s.clearCookie('guest').clearCookie('state').clearCookie('pkce')
}
app.post('/logout',async(r,s)=>{
 if(r.user&&!r.user.owner.startsWith('guest-'))await voice.signOut(r.key,r.user.owner)
 clearSessions(q('delete from sessions where key=? returning key,owner').all(r.key))
 resetCookies(r,s)
 s.sendStatus(200)
})
app.use('/api',(r,s,next)=>{
 s.set('Cache-Control','no-store')
 if(!r.user){
 if(secure)return s.status(401).send('Login required')
 if(r.path!='/list')return s.sendStatus(401)
 r.user={owner:'guest-'+id(),name:'Local guest'}
 r.key=session(s,r.user.owner,r.user.name,34560000)

 }
 r.uid=r.user.owner
 if(desktop&&((r.path==='/list'&&seenKey!==r.key)||r.path==='/rooms'||r.path==='/leave')){
  s.once('finish',()=>{if(s.statusCode<300)remember(r.key)})
 }
 if(r.method!=='GET'&&r.headers['x-library']!==r.uid)return s.sendStatus(409)
 next()
})
// Recheck the session after reading request bodies. A slow upload or edit
// that started before deletion must not recreate erased account data.
app.use('/api/voice',express.json({limit:'2kb'}))
app.use('/api',express.raw({limit:1440000}),express.json(),(r,s,next)=>{
 r.active=()=>!deleting.has(r.uid)&&live(r.key)?.owner===r.uid
 if(!r.active())return s.sendStatus(401)
 next()
})
app.post('/api/privacy/delete',deleteData)
const voice=require('./voice').install({app,db,q,get})
const peers=require('./peers').install({app,db,q,library,voice})
// Only resume a live desktop session. The marker contains no credentials.
const desktop=process.env.JB_DESKTOP==='1'
const marker=require('path').join(require('path').dirname(process.env.DB||'library.db'),'sync.active')
db.exec(`create table if not exists jb_background(slot integer primary key,session text);
create trigger if not exists retire_session after delete on sessions begin
 delete from voice_sessions where session=old.key;
 delete from jb_background where session=old.key;
end;
delete from voice_sessions where not exists(select 1 from sessions where key=session);
delete from jb_background where not exists(select 1 from sessions where key=session);`)
let seenKey=null,lastKey=''
function clearSessions(rows){
 if(!rows.length)return
 for(const {key,owner} of rows){
  voice.discard(key)
  for(const [state,flow] of pending)if(flow.key===key)pending.delete(state)
  if(!q('select 1 from sessions where owner=? and expires>unixepoch()').get(owner))peers.close(owner)
  if(lastKey===key)remember('')
 }
 storage.checkpoint(db)
}
function sweepSessions(){
 try{clearSessions(q('delete from sessions where expires<=unixepoch() returning key,owner').all())}
 catch{console.error('Session cleanup will retry in one minute.')}
}
sweepSessions()
storage.checkpoint(db)
setInterval(sweepSessions,60000).unref()
if(desktop&&process.env.DB&&process.env.DB!==':memory:'){
 // Retire the old, unused sign-in diagnostic alongside this app's database.
 try{fs.unlinkSync(require('path').join(require('path').dirname(process.env.DB),'link-status.txt'))}catch{}
}
async function deleteData(r,s){
 const uid=r.uid,guest=uid.startsWith('guest-'),scope=r.body?.scope
 if(r.body?.confirm!=='delete-my-data'||!(guest?scope==='guest':['all','local'].includes(scope))||r.query.room||r.query.guild)
  return s.status(400).send('Confirm which data to delete.')
 if(deleting.has(uid))return s.status(409).send('Deletion in progress.')
 deleting.add(uid)
 let confirmed=false
 try{
  if(scope==='all'){
   const reply=await voice.deleteData(r.key,uid).catch(()=>null)
   if(reply?.relink)return s.status(409).send('Sign out and link Discord again to verify your account, then retry.')
   if(reply?.pair||['unsupported','channel'].includes(reply?.error))
    return s.status(409).send('Update JohnBoard Host to v1.9.0 or later and retry. Your local data is still here.')
   if(reply?.deleted!==true)return s.status(503).send('The host did not confirm deletion. Your local data is still here. Check the connection and retry.')
   confirmed=true
  }
  const rows=storage.transaction(db,()=>{
   q('delete from jb_clips where room in (select room from jb_rooms where owner=?)').run(uid)
   q('delete from jb_rooms where owner=?').run(uid)
   q('delete from prefs where person=?').run(uid)
   q('delete from sounds where owner=?').run(uid)
   return q('delete from sessions where owner=? returning key,owner').all(uid)
  })
  peers.close(uid)
  for(const [state,flow] of pending)if(flow.user?.id===uid)pending.delete(state)
  clearSessions(rows)
  resetCookies(r,s)
  s.json({deleted:true,scope})
 }catch{
  s.status(500).send(confirmed?'Host data deleted. Choose This PC only to finish removing local data.':'Could not delete local data. Please retry.')
 }finally{deleting.delete(uid)}
}
function remember(key){
 if(!desktop)return
 seenKey=key
 const user=q('select owner from sessions where key=? and expires>unixepoch()').get(key)
 const keep=user&&q('select 1 from jb_rooms where owner=? limit 1').get(user.owner)
 if(!keep){
  q('delete from jb_background').run()
  lastKey=''
  try{fs.unlinkSync(marker)}catch{}
  return
 }
 q('insert or replace into jb_background values(1,?)').run(key)
 lastKey=key
 try{fs.writeFileSync(marker,'sync')}catch{}
}
function resumeBoards(){
 if(!desktop)return
 const user=q('select owner,key from sessions join jb_background on sessions.key=jb_background.session where expires>unixepoch()').get()
 if(user){lastKey=user.key;peers.boards(user.owner)}
 else remember('')
}
function insert(owner,a,pcm,author=owner){
 if(!pcm.length||pcm.length%2||pcm.length>1440000)throw Error('Invalid length')
 library.add(owner,pcm,digest=>q('insert into sounds(owner,id,name,tags,icon,color,duration,wave,digest,author) values(?,?,?,?,?,?,?,?,?,?)')
  .run(owner,id(),a.name,a.tags,a.icon,a.color,pcm.length/48000,storage.waveform(pcm),digest,author))
}
app.get('/api/list',(r,s)=>{
 const items=q(`select a.id,name,tags,icon,color,duration,wave,
 coalesce(p.fav,a.fav) fav,coalesce(p.recent,a.recent) recent,
 case when a.owner=? or a.author=? or ? then 1 else 0 end editable
 from sounds a left join prefs p on p.clip=a.id and p.person=? where a.owner=? order by a.rowid desc`).all(r.uid,r.uid,+!!r.admin,r.uid,r.board)
 s.json({owner:r.uid,board:r.board,boards:peers.boards(r.uid),name:r.user.name,auth,items})
})
function get(r){
 const a=q('select a.pcm,b.packets from sounds a left join audio b on a.digest=b.hash where owner=? and id=?').get(r.board,r.params.id)
 if(a&&!a.pcm)a.pcm=storage.decode(a.packets)
 return a
}
app.get('/api/audio/:id',(r,s)=>{
 const a=get(r)
 if(!a)return s.sendStatus(404)
 s.send(Buffer.from(a.pcm))
})
app.post('/api/add',(r,s)=>{
 if(!Buffer.isBuffer(r.body)||!r.body.length||r.body.length%2)return s.sendStatus(400)
 insert(r.board,{name:String(r.query.name||'Clip').slice(0,60),tags:String(r.query.tags||'').slice(0,200),icon:'music',color:Math.floor(Math.random()*6)},r.body,r.uid)
 s.sendStatus(201)
})
function editable(r){
 return r.admin||r.board===r.uid||q('select 1 from sounds where owner=? and id=? and author=?').get(r.board,r.params.id,r.uid)
}
app.post('/api/update/:id',(r,s)=>{
 const {name,tags,fav,recent}=r.body
 if(!q('select 1 from sounds where owner=? and id=?').get(r.board,r.params.id))return s.sendStatus(404)
 if(name!=null||tags!=null){
  if(!editable(r))return s.sendStatus(403)
  q('update sounds set name=coalesce(?,name),tags=coalesce(?,tags) where owner=? and id=?').run(name?.trim().slice(0,60)||null,tags?.slice(0,200)??null,r.board,r.params.id)
 }
 const star=fav==null?null:+!!fav,played=recent?Date.now():null
 if(r.board===r.uid)q('update sounds set fav=coalesce(?,fav),recent=coalesce(?,recent) where owner=? and id=?').run(star,played,r.uid,r.params.id)
 else if(star!=null||played)q('insert into prefs values(?,?,?,?) on conflict(person,clip) do update set fav=coalesce(excluded.fav,prefs.fav),recent=coalesce(excluded.recent,prefs.recent)').run(r.uid,r.params.id,star,played)
 s.sendStatus(200)
})
app.delete('/api/remove/:id',(r,s)=>{
 if(!editable(r))return s.sendStatus(403)
 q('delete from sounds where owner=? and id=?').run(r.board,r.params.id)
 s.sendStatus(200)
})
app.use((err,r,s,next)=>{
 if(err instanceof storage.DuplicateSound)return s.status(409).json({error:'duplicate',match:err.match})
 if(err.message==='Library full')return s.status(409).send(err.message)
 if(err.message==='Storage reserve reached. Uploads paused.')return s.status(507).send(err.message)
 s.status(400).send(['Board full','Audio unavailable','Board history full'].includes(err.message)?err.message:'Request failed. Check the file or connection.')
})
if(desktop){
 const parent=process.ppid
 setInterval(()=>{
  try{process.kill(parent,0)}catch(e){if(e.code==='ESRCH')process.exit(0)}
 },5000).unref()
}
app.listen(PORT,HOST,err=>{
 if(err){console.error('JohnBoard failed to listen',err.code);process.exit(1)}
 resumeBoards()
 console.log(BASE_URL)
 if(process.argv.includes('--open')&&BASE_URL==='http://localhost:3847')require('child_process').spawn('explorer.exe',[BASE_URL],{windowsHide:true})
})
