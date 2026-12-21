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
 const message=info.offline?esc(info.reason||'Cannot reach the voice host. Check the host service and retry.'):info.channels.length?'Select your voice channel. Everyone in it will hear the clips you play.':'Join a server voice channel and unmute, then refresh. A server manager can invite JohnBoard once for everyone.'
 modal('Discord voice','<p>'+message+'</p><a class=invite target=_blank rel=noopener href="'+url+'">Invite JohnBoard ↗</a><button type=button id=refreshVoice>'+(info.relink?'Link Discord':'Refresh')+'</button><div id=rooms>'+info.channels.map((c,i)=>'<button type=button data-room="'+i+'">'+icon('volume-2')+esc(c.name)+'</button>').join('')+'</div><p>JohnBoard joins deafened. Listeners only need Discord.</p>')
 el('refreshVoice').onclick=info.relink?()=>{dlg.close();return linkDiscord()}:openVoice
 el('rooms').onclick=async e=>{
  const b=e.target.closest('[data-room]')
  if(!b)return
  await stop()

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
 try{await send()}catch(e){
  if(n===serial){destination=null;voiceStatus()}
  throw e
 }
 if(n===serial)timer=setTimeout(()=>stop(false),a.duration*1000+150)
}

