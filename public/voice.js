let destination=null,volumeDelay,leaving=null,callEpoch=0,pendingPlay=0
// A catalog request started before a playback command must not overwrite
// its reply. The call may also change without any edits to the board.
function updateCall(room,call,epoch,playback){
 if(!room||room!==destination||leaving||epoch!==callEpoch||typeof call?.connected!=='boolean')return
 const changed=room.call?.connected!==call.connected||room.call?.leaveId!==call.leaveId
 room.call=call
 if(current&&!previewing&&!pendingPlay&&!pausePending){
  if(!call.connected)return stop(false)
  if(discordClip?.id&&playback!==undefined){
   if(playback?.id!==discordClip.id)return stop(false)
   if(paused!==playback.paused||(!paused&&!timer))return syncPlayback(playback)
  }
 }
 if(changed&&data)status()
}
function showLeave(){
 const button=el('leaveVoice')
 const busy=!!leaving
 button.hidden=!(destination?.call?.connected&&destination.call.leaveId)
 button.disabled=busy||waitingForHost()
 button.setAttribute('aria-busy',String(busy))
 button.querySelector('b').textContent=busy?'Leaving…':'Leave'
 button.title='Disconnect JohnBoard from '+(destination?.channel||'voice')+'. You stay in the call.'
 el('voice').disabled=busy
}
async function leaveVoice(){
 const target=destination,leaveId=target?.call?.leaveId
 if(!leaveId||leaving||waitingForHost())return
 leaving=target
 ++callEpoch
 clearTimeout(volumeDelay)
 status()
 try{
  const reply=await (await api('voice/leave',{channel:target.id,leaveId})).json()
  if(target!==destination)return
  if(typeof reply.left!=='boolean')throw Error('Could not confirm that JohnBoard left voice.')
  target.call={connected:false}
  if(current&&!previewing)stop(false)
  toast(reply.left?'JohnBoard left voice. Play a sound to bring it back.':'JohnBoard already left voice.')
 }catch(e){
  if(target===destination){
   if(e.unavailable)reconnect(target)
   toast(e.message)
  }
 }finally{
  leaving=null
  ++callEpoch
  status()
  scheduleRefresh(0)
 }
}
document.getElementById('leaveVoice').onclick=leaveVoice
async function personalLibrary(){
 if(current&&!previewing)await stop()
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
// Current hosts send a sentence for this state. Keep permission and connection
// errors separate so they never point someone back to the invite flow.
const noVoiceChannel='Join a regular voice channel using your linked Discord account in a server with JohnBoard.'
function waitingForVoice(id){
 const url='https://discord.com/oauth2/authorize?client_id='+encodeURIComponent(id)+'&scope=bot&permissions=3146752'
 return `<p id="voiceGuide">Open your server and click a channel with the <span role="img" aria-label="speaker">${icon('volume-2')}</span> icon.<br> Your channel will appear here automatically.</p>
  <div id="voiceWait">
   <span role="status">Waiting for <bdi>${esc(data.name||'you')}</bdi> to join…</span>
   <button type="button" id="refreshVoice">${icon('refresh-cw')}Refresh</button>
  </div>
  <details id="voiceSetup">
   <summary>${icon('chevron-right')}Is JohnBoard missing from your server?</summary>
   <div>A server manager only needs to invite the bot once.
    <a class="invite" target="_blank" rel="noopener" href="${url}">Invite JohnBoard ${icon('external-link')}</a>
   </div>
  </details>`
}
function chooseVoice(info){
 const ready=info.channels.length&&!info.offline&&!info.relink
 const waiting=!info.channels.length&&!info.offline&&!info.relink&&(!info.reason||info.reason===noVoiceChannel)
 const rows=info.channels.map((c,i)=>{
  return '<button type=button data-room="'+i+'"><i class=roomIcon>'+icon('volume-2')+'</i><span><small>'+esc(c.server||'Discord')+'</small><strong>'+esc(c.channel||c.name)+'</strong></span><b>Open</b></button>'
 }).join('')
 let heading='Discord voice',help='',tools=''
 if(waiting){
  heading='Join a voice channel in Discord'
  help=waitingForVoice(info.id)
 }else if(ready){
  heading=info.channels.length===1?'Your voice channel':'Choose a voice channel'
  const note=info.channels.some(c=>c.deafened)?'Undeafen to play. Browsing is available.':'JohnBoard joins deafened when you play a sound.'
  tools='<div class=voiceTools><span>'+icon('shield-check')+note+'</span></div>'
 }else{
  help='<p>'+esc(info.reason||'Couldn’t reach the voice host. Retrying automatically.')+'</p>'
  tools='<div class=voiceTools><button type=button id=refreshVoice>'+(info.relink?'Link Discord':'Refresh')+'</button></div>'
 }
 modal(heading,help+'<div id=rooms>'+rows+'</div>'+tools)
 if(waiting){
  el('dialogTitle').insertAdjacentHTML('afterbegin','<span aria-hidden=true>'+discord+'</span>')
  $('#voiceWait bdi').title=data.name||''
 }
 el('cancel').innerHTML=icon('x')
 el('cancel').setAttribute('aria-label','Close')
 if(info.relink){
  el('refreshVoice').classList.add('primary')
  el('cancel').title='Personal library'
  el('refreshVoice').onclick=()=>{dlg.close();sessionStorage.setItem('resumeVoice','1');return linkDiscord()}
 }else if(!ready)el('refreshVoice').onclick=voicePoll?.refresh||openVoice
 if(destination){
  el('actions').insertAdjacentHTML('afterbegin','<button type=button id=personal>Personal library</button>')
  el('personal').onclick=personalLibrary
 }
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
  modal('Connect to Discord','<p>Sign in to choose a voice channel and open your server’s shared sounds.</p><div class="signInActions"><button type=button class=primary id=signInVoice>Link Discord</button></div>')
  const link=el('privacyPolicy').cloneNode(true)
  link.removeAttribute('id')
  $('.signInActions').append(link)
  draw()
  el('signInVoice').onclick=()=>{dlg.close();return linkDiscord()}
  el('cancel').textContent='Personal library'
  return
 }
 voicePoll?.cancel()
 modal('Choose a voice channel','<p>Checking your Discord voice channel…</p>')
 let timer,busy=false,last='',anchor=el('body').firstElementChild
 const poll=voicePoll={
  async refresh(){
   const button=el('refreshVoice')
   button.disabled=true
   button.setAttribute('aria-busy','true')
   try{await check()}finally{
    button.disabled=false
    button.removeAttribute('aria-busy')
   }
  },
  cancel(){clearTimeout(timer);window.removeEventListener('focus',check);if(voicePoll===poll)voicePoll=null}
 }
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
 const epoch=pendingPlay=++callEpoch
 let clip
 try{
  const response=await api('voice/play/'+a.id,{channel:target.id,volume:volume.value/100})
  if(response.headers.get('content-type')?.includes('application/json')){
   const {call,playback}=await response.json()
   clip=playback
   if(epoch===callEpoch){
    callEpoch++
    updateCall(target,call,callEpoch)
   }
  }else if(!target.call&&!target.notified&&destination===target){
   target.notified=true
   toast('Update JohnBoard Host to v1.6 for the Leave button and no idle timeout.')
  }
 }catch(e){
  if(n===serial&&e.unavailable&&reconnect(target))throw Error('Host reconnecting. Play again when ready.')
  if(n===serial&&!leaving&&!e.message.startsWith('Undeafen'))openVoice()
  throw e
 }finally{if(pendingPlay===epoch)pendingPlay=0}
 if(n===serial)syncPlayback(clip||{paused:false,remainingMs:a.duration*1000})
}
function syncPlayback(clip){
 clearTimeout(timer);timer=null
 discordClip=clip
 paused=clip.paused
 if(!paused){
  const n=serial
  timer=setTimeout(()=>{if(n===serial)stop(false)},clip.remainingMs+150)
 }
 status()
}
async function pauseDiscord(next,n){
 const target=destination,playbackId=discordClip.id
 const epoch=++callEpoch
 // A late acknowledgement may arrive after the old end time. Only the host
 // knows how much audio was actually played before pausing.
 clearTimeout(timer);timer=null
 try{
  const response=await api(next?'voice/pause':'voice/resume',{channel:target.id,playbackId})
  const {playback}=await response.json()
  if(n===serial&&target===destination&&playback.id===playbackId)syncPlayback(playback)
 }catch(e){
  if(n===serial&&target===destination&&e.status!==410){
   if(e.unavailable)reconnect(target)
   scheduleRefresh(0)
  }
  throw e
 }finally{if(callEpoch===epoch)++callEpoch}
}

