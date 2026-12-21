let destination=null,volumeDelay
function voiceStatus(){
 if(data){
  if(destination)sessionStorage.setItem('voiceTarget',JSON.stringify({owner:data.owner,...destination}))
  else sessionStorage.removeItem('voiceTarget')
 }
 el('voice').classList.toggle('live',!!destination)
 el('voice').title=destination?'Playing to '+destination.name:'Play into your Discord voice channel'
 el('voice').querySelector('b').textContent=destination?destination.name:'Discord voice'
}
function chooseVoice(info){
 const url='https://discord.com/oauth2/authorize?client_id='+encodeURIComponent(info.id)+'&scope=bot&permissions=3146752'
 const message=info.offline?esc(info.reason||'Cannot reach the voice host. Check the host service and retry.'):info.channels.length?'Select your voice channel. Everyone in it will hear the clips you play.':'Checking automatically. Join a server voice channel and unmute. JohnBoard needs View Channel, Connect and Speak.'
 modal('Discord voice','<p>'+message+'</p><a class=invite target=_blank rel=noopener href="'+url+'">Invite JohnBoard â†—</a><button type=button id=refreshVoice>'+(info.relink?'Link Discord':'Refresh')+'</button><div id=rooms>'+info.channels.map((c,i)=>'<button type=button data-room="'+i+'">'+icon('volume-2')+esc(c.name)+'</button>').join('')+'</div><p>JohnBoard joins deafened. Listeners only need Discord.</p>')
 el('refreshVoice').onclick=info.relink?()=>{dlg.close();sessionStorage.setItem('resumeVoice','1');return linkDiscord()}:openVoice
 el('rooms').onclick=async e=>{
  const b=e.target.closest('[data-room]')
  if(!b)return
  await stop()

  destination=info.channels[b.dataset.room]
  voiceStatus();status();dlg.close();toast('Next clip plays in '+destination.name)
 }
 draw()
}
let voicePoll
function openVoice(){
 if(guest){sessionStorage.setItem('resumeVoice','1');return el('account').click()}
 voicePoll?.cancel()
 modal('Discord voice','<p>Checking your Discord voice channel…</p>')
 let timer,busy=false,last='',anchor=el('body').firstElementChild
 const poll=voicePoll={cancel(){clearTimeout(timer);window.removeEventListener('focus',check);if(voicePoll===poll)voicePoll=null}}
 function active(){return voicePoll===poll&&dlg.open&&anchor.isConnected}
 async function check(){
  if(!active())return poll.cancel()
  if(busy)return
  clearTimeout(timer)
  busy=true
  let info
  try{
   info=await (await api('voice/connect',{},'POST',AbortSignal.timeout(27000))).json()
   if(!Array.isArray(info.channels))throw Error()
  }catch{
   info={offline:true,reason:'Channel lookup failed. Retrying automatically.',channels:[],id:'1584252580127711346'}
  }
  busy=false
  if(!active())return poll.cancel()
  const snapshot=JSON.stringify(info)
  if(snapshot!==last){
   chooseVoice(info)
   anchor=el('body').firstElementChild
   last=snapshot
  }
  if(info.relink)return poll.cancel()
  timer=setTimeout(check,info.offline?12000:info.channels.length?8000:3000)
 }
 window.addEventListener('focus',check)
 check()
}
document.querySelector('dialog').addEventListener('close',()=>{if(!dlg.open)voicePoll?.cancel()})
document.getElementById('voice').onclick=openVoice
function restoreVoice(){
 const value=JSON.parse(sessionStorage.getItem('voiceTarget')||'null')
 if(value?.owner===data.owner)destination=value
 voiceStatus()
 if(!guest&&sessionStorage.getItem('resumeVoice')){
  sessionStorage.removeItem('resumeVoice')
  openVoice()
 }
}
async function playDiscord(a,n){
 const target=destination
 const send=()=>api('voice/play/'+a.id,{channel:target.id,volume:volume.value/100})
 try{await send()}catch(e){
  if(n===serial){destination=null;voiceStatus()}
  throw e
 }
 if(n===serial)timer=setTimeout(()=>stop(false),a.duration*1000+150)
}

