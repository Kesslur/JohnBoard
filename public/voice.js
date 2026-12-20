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
 const message=info.pair?'Invite JohnBoard once per server. Join voice, then request a private Discord message to approve this device.':info.offline?'The JohnBoard bot is offline or unreachable. You can still invite it now.':info.channels.length?'Select your voice channel. Everyone in it will hear the clips you play.':'Join a server voice channel and unmute, then refresh. A server manager can invite JohnBoard once for everyone.'
 modal('Discord voice','<p>'+message+'</p><a class=invite target=_blank rel=noopener href="'+url+'">Invite JohnBoard ↗</a><button type=button id=refreshVoice>'+(info.pair?'Approve device':'Refresh')+'</button><div id=rooms>'+info.channels.map((c,i)=>'<button type=button data-room="'+i+'">'+icon('volume-2')+esc(c.name)+'</button>').join('')+'</div><p>JohnBoard joins deafened. Listeners only need Discord.</p>',null,null,'<button type=button id=localOnly>Local playback</button>')
 el('refreshVoice').onclick=info.pair?async()=>{
  el('refreshVoice').disabled=true
  try{
   const {code}=await (await api('voice/pair',{})).json()
   if(!dlg.open)return
   modal('Check your Discord messages','<p>Approve only the JohnBoard request matching this code within two minutes.</p><h3>'+esc(code)+'</h3><button type=button id=checkPair>Check approval</button>')
   el('checkPair').onclick=openVoice
   const button=el('checkPair')
   for(let i=0;i<40;i++){
    await new Promise(resolve=>setTimeout(resolve,3000))
    if(!dlg.open||el('checkPair')!==button)return
    const result=await (await api('voice/connect',{})).json()
    if(!result.pair&&dlg.open&&el('checkPair')===button)return chooseVoice(result)
   }
  }finally{if(el('refreshVoice'))el('refreshVoice').disabled=false}
 }:openVoice
 el('localOnly').onclick=async()=>{await stop();await api('voice/leave',{});destination=null;voiceStatus();status();dlg.close()}
 el('rooms').onclick=async e=>{
  const b=e.target.closest('[data-room]')
  if(!b)return
  await stop()
  if(channel){localStorage.removeItem(liveKey());await listen(false)}
  destination=info.channels[b.dataset.room]
  voiceStatus();status();dlg.close();toast('Next clip plays in '+destination.name)
 }
 draw()
}
async function openVoice(){
 if(guest)return el('account').click()
 modal('Discord voice','<p>Looking for your channel…</p><a class=invite target=_blank rel=noopener href="https://discord.com/oauth2/authorize?client_id=1584252580127711346&scope=bot&permissions=3146752">Invite JohnBoard ↗</a>')
 const info=await (await api('voice/connect',{})).json()
 if(dlg.open&&$('dialog .invite'))chooseVoice(info)
}

document.getElementById('voice').onclick=openVoice
function restoreVoice(){
 const value=JSON.parse(sessionStorage.getItem('voiceTarget')||'null')
 if(value?.owner===data.owner)destination=value
 voiceStatus()
}
async function playDiscord(a,n){
 const target=destination
 const send=()=>api('voice/play/'+a.id,{channel:target.id,volume:volume.value/100})
 await send()
 if(n===serial)timer=setTimeout(()=>stop(false),a.duration*1000+150)
}

