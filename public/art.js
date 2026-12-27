// Artwork is scoped to the selected Discord guild. Only validated hashes can
// form image URLs. No access tokens, arbitrary URLs or local file paths.
const pictures=[
 {id:'serverIcon',key:'icon',size:256},
 {id:'serverBanner',key:'banner',size:1024}
]
function updateArtwork(room,artwork,force=false){
 if(room!==destination||!room)return
 if(artwork){
  if(room.guild&&artwork.guild!==room.guild)return
  room.guild=artwork.guild
  room.icon=artwork.icon
  room.banner=artwork.banner
  room.hostVersion=artwork.hostVersion
 }
 serverArt(room,force)
}
function artStatus(room){
 const panel=document.getElementById('artInfo')
 panel.hidden=!room
 if(!room)return
 const states=pictures.map(p=>p.state)
 const version=/^\d+\.\d+\.\d+$/.test(room.hostVersion)?'Host v'+room.hostVersion+' · ':''
 let status
 if(states.includes('loading'))status='Loading from Discord…'
 else if(states.includes('failed'))status='Discord couldn’t load an image. Retrying automatically.'
 else if(states.every(s=>s==='ready'))status='Icon and banner loaded.'
 else if(states[0]==='ready')status='Icon loaded. No server banner.'
 else if(states[1]==='ready')status='Banner loaded. No server icon.'
 else status=version?'This server has no icon or banner.':
  'The host sent no artwork or version. On the bot PC, open JohnBoard Host and check for updates.'
 const output=document.getElementById('artStatus')
 if(output.textContent!==version+status)output.textContent=version+status
}
function serverArt(room,force=false){
 for(const p of pictures){
  const hash=room?.[p.key]
  const valid=/^\d{1,20}$/.test(room?.guild)&&typeof hash==='string'&&/^(?:a_)?[a-f0-9]{32}$/i.test(hash)
  const path=valid?'https://cdn.discordapp.com/'+p.key+'s/'+room.guild+'/'+hash:''
  if(p.room===room&&p.path===path&&!force&&!(p.state==='failed'&&Date.now()>=p.retryAt))continue
  clearTimeout(p.timer)
  p.path=path;p.room=room;p.state=path?'loading':'empty'
  const image=new Image()
  image.id=p.id;image.alt='';image.referrerPolicy='no-referrer';image.hidden=true
  document.getElementById(p.id).replaceWith(image)
  if(!path)continue
  function load(format){
   const failed=()=>{
    if(!image.isConnected||p.state!=='loading')return
    clearTimeout(p.timer)
    if(format==='webp')return load('png')
    p.state='failed';p.retryAt=Date.now()+60000
    artStatus(room)
   }
   image.onload=()=>{
    if(!image.isConnected)return
    clearTimeout(p.timer)
    p.state='ready';image.hidden=false
    artStatus(room)
   }
   image.onerror=failed
   p.timer=setTimeout(failed,8000)
   image.src=path+'.'+format+'?size='+p.size
  }
  load('webp')
 }
 artStatus(room)
}
document.getElementById('refreshArt').onclick=async function(){
 const room=destination
 if(!room)return
 this.disabled=true
 try{
  const info=await (await api('voice/connect',{},'POST',AbortSignal.timeout(27000))).json()
  const found=info.channels.find(c=>c.id===room.id&&c.guild===room.guild)
  if(!found)throw Error()
  updateArtwork(room,{...found,hostVersion:info.hostVersion},true)
 }catch{
  if(destination===room)document.getElementById('artStatus').textContent='Couldn’t refresh artwork. Check your Discord voice connection.'
 }finally{this.disabled=false}
}

const surface=document.querySelector('#hero canvas')
new ResizeObserver(()=>{
 const w=surface.clientWidth,h=surface.clientHeight
 if(!w||!h)return
 const scale=window.devicePixelRatio||1
 surface.width=Math.round(w*scale);surface.height=Math.round(h*scale)
 const ctx=surface.getContext('2d')
 ctx.scale(scale,scale)
 const start=w*(w<440 ? .68 : w<650 ? .56 : .46)
 const ink=ctx.createLinearGradient(start,0,w,0)
 ink.addColorStop(0,'#bc93ff');ink.addColorStop(.46,'#a29aff');ink.addColorStop(1,'#6bd9ff')
 ctx.strokeStyle=ink;ctx.lineCap='round';ctx.lineWidth=3
 for(let x=w-21;x>start;x-=7){
  const t=(x-start)/(w-21-start)
  const pulse=(at,width)=>Math.exp(-Math.pow((t-at)*width,2))
  const size=.04+h*.28*(pulse(.22,17)+.72*pulse(.55,28)+.55*pulse(.8,18))*(.3+.7*Math.pow(Math.cos(t*97),2))
  ctx.globalAlpha=Math.min(1,t*14)
  ctx.beginPath();ctx.moveTo(x,h/2-size);ctx.lineTo(x,h/2+size);ctx.stroke()
 }
}).observe(surface)
