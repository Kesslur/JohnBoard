let destination=null,volumeDelay
function personalLibrary(){
 sessionStorage.setItem('personalOnce','1')
 sessionStorage.removeItem('serverBoard')
 location.reload()
}
function voiceStatus(){
 serverArt(destination)
 el('voice').classList.toggle('live',!!destination)
 el('voice').title=destination?'Playing to '+destination.name:'Play into your Discord voice channel'
 el('voice').querySelector('b').textContent=destination?(destination.channel||destination.name):'Discord voice'
}
function chooseVoice(info){
 const url='https://discord.com/oauth2/authorize?client_id='+encodeURIComponent(info.id)+'&scope=bot&permissions=3146752'
 const ready=info.channels.length&&!info.offline
 const note=info.channels.some(c=>c.deafened)?'Undeafen to play. Browsing is available.':'The bot joins deafened on first play'
 const rows=info.channels.map((c,i)=>{
  return '<button type=button data-room="'+i+'"><i class=roomIcon>'+icon('volume-2')+'</i><span><small>'+esc(c.server||'Discord')+'</small><strong>'+esc(c.channel||c.name)+'</strong></span><b>Open</b></button>'
 }).join('')
 const help=ready?'':'<p>'+esc(info.reason||'Join voice and unmute in Discord. Check that JohnBoard can view, connect and speak in the channel.')+'</p>'
 modal('Discord voice',help+'<div id=rooms>'+rows+'</div><div class=voiceTools><span>'+icon('shield-check')+note+'</span><a class=invite target=_blank rel=noopener href="'+url+'">Invite JohnBoard ↗</a><button type=button id=refreshVoice>'+(info.relink?'Link Discord':'Refresh')+'</button></div>')
 el('cancel').innerHTML=icon('x')
 el('cancel').setAttribute('aria-label','Close')
 if(info.channels.length||info.relink||info.reason&&!info.reason.includes('server with JohnBoard'))$('dialog .invite').hidden=true
 if(info.channels.length&&!info.offline)el('refreshVoice').hidden=true
 if(info.relink){el('refreshVoice').classList.add('primary');el('cancel').title='Personal library'}
 if(destination){
  el('actions').insertAdjacentHTML('afterbegin','<button type=button id=personal>Personal library</button>')
  el('personal').onclick=personalLibrary
 }
 el('refreshVoice').onclick=info.relink?()=>{dlg.close();sessionStorage.setItem('resumeVoice','1');return linkDiscord()}:openVoice
 el('rooms').onclick=async e=>{
  const b=e.target.closest('[data-room]')
  if(!b)return
  const target=info.channels[b.dataset.room]
  target.hostVersion=info.hostVersion
  voicePoll?.cancel()
  const prior=destination
  modal('Opening '+target.name,'<p>Loading shared sounds…</p>')
  el('cancel').disabled=true
  try{
   await stop()
   while(loading)await new Promise(resolve=>setTimeout(resolve,50))
   destination=target
   selected=[];view=0;query.value='';sort.selectedIndex=0
   await reload()
   reconnecting=null
   voiceStatus();status();scrollTo(0,0);dlg.close()
  }catch(e){destination=prior;voiceStatus();chooseVoice({...info,offline:true,reason:e.message})}
 }
 draw()
}
let voicePoll
function openVoice(){
 if(guest){
  modal('Connect to Discord','<p>Sign in to choose a voice channel and open your server’s shared sounds.</p><button type=button class=primary id=signInVoice>Link Discord</button>')
  el('signInVoice').onclick=()=>{dlg.close();return linkDiscord()}
  el('cancel').textContent='Personal library'
  return
 }
 voicePoll?.cancel()
 modal('Choose a voice channel','<p>Checking your Discord voice channel…</p>')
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
 voiceStatus()
 if(sessionStorage.getItem('personalOnce'))sessionStorage.removeItem('personalOnce')
 else if(!guild)openVoice()
}
async function playDiscord(a,n){
 const target=destination
 const send=()=>api('voice/play/'+a.id,{channel:target.id,volume:volume.value/100})
 try{await send()}catch(e){
  if(n===serial&&e.unavailable&&reconnect(target))throw Error('Host reconnecting. Play again when ready.')
  if(n===serial&&!e.message.startsWith('Undeafen'))openVoice()
  throw e
 }
 if(n===serial)timer=setTimeout(()=>stop(false),a.duration*1000+150)
}

