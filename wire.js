// Encrypted HyperDHT connections pinned to the operator public key.
const DHT=require('hyperdht')
const limit=830000
const requestsPerSecond=16
function read(sock,onMessage){
 let buffer=Buffer.alloc(0)
 sock.on('error',()=>{})
 sock.on('data',chunk=>{
  try{
   buffer=Buffer.concat([buffer,chunk])
   let i
   while((i=buffer.indexOf(10))>=0){
    if(i>limit)throw Error()
    const message=JSON.parse(buffer.subarray(0,i).toString())
    buffer=buffer.subarray(i+1)
    onMessage(message)
   }
   if(buffer.length>limit)throw Error()
  }catch{sock.destroy()}
 })
}
function write(sock,m){
 const frame=Buffer.from(JSON.stringify(m)+'\n')
 if(frame.length>limit||sock.destroyed)throw Error()
 sock.write(frame)
}
function client(key,pair,node=new DHT()){
 const pending=new Map()
 const sent=[]
 let generation=0,queued=0
 let sock,seq=0,idle,problem,lan
 function close(){
  generation++;sent.length=0
  clearTimeout(idle)
  sock?.destroy();sock=null
  for(const item of pending.values())item.done(null)
 }
 async function request(msg){
  // A batch can now issue both a duplicate check and an upload per clip.
  // Stay within the host limit and leave room for playback controls.
  if(pending.size+queued>=10)throw Error('Too many requests')
  const allowance=requestsPerSecond-(['checkUpload','upload','catalog','preview'].includes(msg.op)?4:1)
  const started=generation
  queued++
  try{
   while(true){
    const now=performance.now()
    while(sent.length&&now-sent[0]>=1100)sent.shift()
    if(sent.length<allowance){sent.push(now);break}
    await new Promise(resolve=>setTimeout(resolve,Math.ceil(1100+sent[0]-now)))
    if(generation!==started)return null
   }
  }finally{queued--}
  clearTimeout(idle)
  idle=setTimeout(close,180000).unref()
  if(!sock){
   problem=null;lan=false
   const s=sock=node.connect(Buffer.from(key,'hex'),{keyPair:pair,holepunch:(_r,_l,remote,local)=>{
    lan=remote.some(x=>local.some(y=>x.host===y.host))
    return true
   }})
   s.on('error',err=>{if(sock===s)problem=err.code||'NETWORK'})
   s.on('close',()=>{if(sock===s)close()})
   read(s,m=>{if(sock===s)pending.get(m.seq)?.done(m)})
  }
  return new Promise(resolve=>{
   const n=++seq
   const timer=setTimeout(close,['play','join'].includes(msg.op)?35000:15000)
   const done=m=>{clearTimeout(timer);pending.delete(n);resolve(m)}
   pending.set(n,{done})
   try{write(sock,{...msg,seq:n})}catch{close()}
  })
 }
 return {request,reason(){
  if(lan)return 'Host found on your network, but the connection failed. On the host PC, open JohnBoardHost and choose Allow LAN, then retry.'
  if(problem?.startsWith('HOLEPUNCH')||problem==='CANNOT_HOLEPUNCH')return 'Host found, but the networks could not establish a direct UDP connection. Check both firewalls and any VPN.'
  return 'Could not reach the JohnBoard host. Check its service status and network connection.'
 },close(){close();node.destroy().catch(()=>{})}}
}
async function serve(node,pair,authenticate,handle){
 let connections=0
 const server=node.createServer(sock=>{
  if(connections>=64)return sock.destroy()
  connections++
  let deadline,busy=0,until=0,count=0
  // Keep playback controls bound to the authenticated desktop across idle reconnects.
  const session={device:sock.remotePublicKey.toString('hex')}
  function reset(ms){clearTimeout(deadline);deadline=setTimeout(()=>sock.destroy(),ms)}
  reset(20000)
  sock.on('close',()=>{connections--;clearTimeout(deadline)})
  read(sock,m=>{
   if(!Number.isSafeInteger(m?.seq)||busy>6)throw Error()
   if(Date.now()>until){count=0;until=Date.now()+1000}
   if(++count>requestsPerSecond)throw Error()
   busy++
   async function dispatch(){
    const result=await authenticate(session.device,m)
    if(!result.uid)return result
    if(sock.destroyed)return {}
    reset(200000)
    return handle(result.uid,m,session)
   }
   dispatch().catch(()=>({error:'failed'})).then(result=>{
    busy--
    if(!sock.destroyed)write(sock,{seq:m.seq,...result})
   }).catch(()=>sock.destroy())
  })
 })
 await server.listen(pair)
 return server
}
module.exports={client,serve}

