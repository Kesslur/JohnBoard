// Each channel change replaces both image nodes. Late loads from a previous
// server can only reveal detached nodes, never art belonging to another server.
function serverArt(room){
 function show(id,kind,hash,size){
  const image=new Image()
  image.id=id
  image.alt=''
  image.referrerPolicy='no-referrer'
  image.hidden=true
  document.getElementById(id).replaceWith(image)
  if(!/^\d{1,20}$/.test(room?.guild)||typeof hash!=='string'||!/^(?:a_)?[a-f0-9]{32}$/i.test(hash))return
  image.onload=()=>{image.hidden=false}
  image.src='https://cdn.discordapp.com/'+kind+'/'+room.guild+'/'+hash+'.webp?size='+size
 }
 show('serverIcon','icons',room?.icon,256)
 show('serverBanner','banners',room?.banner,1024)
}

const surface=document.querySelector('#hero canvas')
new ResizeObserver(()=>{
 const w=surface.clientWidth,h=surface.clientHeight
 if(!w||!h)return
 surface.width=w*2;surface.height=h*2
 const ctx=surface.getContext('2d')
 ctx.scale(2,2)
 const ink=ctx.createLinearGradient(0,14,0,h-14)
 ink.addColorStop(0,'#66ffda');ink.addColorStop(.43,'#9994ff');ink.addColorStop(.76,'#db43ff');ink.addColorStop(1,'#8325ff')
 ctx.strokeStyle=ink;ctx.lineCap='round';ctx.lineWidth=5
 ctx.shadowColor='#b247ff';ctx.shadowBlur=15
 for(let x=w-22;x>w*.38;x-=10){
  const t=(x/w-.75)*8
  const size=h*(.021+.39*Math.exp(-t*t*.65)*(.37+.63*Math.pow(Math.cos(5*t),4)))
  ctx.globalAlpha=Math.min(1,(x/w-.38)*4)
  ctx.beginPath();ctx.moveTo(x,h/2-size);ctx.lineTo(x,h/2+size);ctx.stroke()
 }
}).observe(surface)
