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
 const ink=ctx.createLinearGradient(0,0,w,0)
 ink.addColorStop(0,'#bc93ff');ink.addColorStop(.46,'#a29aff');ink.addColorStop(1,'#6bd9ff')
 ctx.strokeStyle=ink;ctx.lineCap='round';ctx.lineWidth=3
 for(let x=w-22;x>w*.30;x-=7){
  const t=x/w
  const envelope=Math.exp(-Math.pow((t-.53)*12,2))+.83*Math.exp(-Math.pow((t-.79)*13,2))+.55*Math.exp(-Math.pow((t-.95)*24,2))
  const size=.15+h*.32*envelope*(.22+.78*Math.pow(Math.cos(t*97)*Math.cos(t*20),2))
  ctx.globalAlpha=Math.min(1,(t-.30)*6)
  ctx.beginPath();ctx.moveTo(x,h/2-size);ctx.lineTo(x,h/2+size);ctx.stroke()
 }
}).observe(surface)
