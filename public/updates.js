// The Windows shell owns the release feed, verification and launch path.
;(()=>{
 const bridge=window.chrome?.webview
 if(!bridge?.addEventListener)return
 const panel=document.getElementById('updates')
 const button=document.getElementById('checkUpdates')
 const label=button.querySelector('span')
 const status=document.getElementById('updateStatus')
 const dock=el('updateDock'),notes=el('updateNotes'),install=el('installUpdate')
 const later=el('updateLater'),fullNotes=el('fullReleaseNotes')
 const frame=document.documentElement
 let offered='',cancelable=false
 // Reserve the exact height of the fixed panel, including wrapped notes,
 // for the pinned player, settings and channel picker below it.
 function measureOffer(){
  frame.style.setProperty('--review-height',dock.offsetHeight+'px')
 }
 new ResizeObserver(measureOffer).observe(dock)
 const start=document.getElementById('startWithWindows')
 const autoCheck=document.getElementById('checkAtStartup')
 const preferenceStatus=document.getElementById('preferenceStatus')
 const zoom=document.getElementById('maximize')
 for(const [toggle,key] of [[start,'startup'],[autoCheck,'updates']]){
  // Wait for Windows to confirm the saved value, including changes from the tray.
  toggle.onclick=()=>{
   if(toggle.hasAttribute('aria-busy'))return
   toggle.setAttribute('aria-busy','true')
   const next=toggle.getAttribute('aria-checked')==='true'?'off':'on'
   bridge.postMessage('preferences:'+key+':'+next)
  }
 }
 function renderPreferences(startup,updates,error){
  for(const [toggle,value] of [[start,startup],[autoCheck,updates]]){
   toggle.removeAttribute('aria-busy')
   toggle.disabled=value!=='on'&&value!=='off'
   toggle.setAttribute('aria-checked',String(value==='on'))
   toggle.closest('.settingRow').hidden=false
  }
  const problem=start.disabled?'Windows startup settings are unavailable.':
   error==='startup'?'Couldn’t save Start with Windows. Try again.':
   error==='updates'?'Couldn’t save the update setting. Try again.':''
  preferenceStatus.hidden=!problem
  preferenceStatus.classList.toggle('error',!!problem)
  preferenceStatus.textContent=problem
 }
 function windowState(state){
  const maximized=state==='maximized'
  frame.classList.add('desktop')
  // The first channel prompt can open before the Windows bridge replies.
  // Convert that browser modal once so it doesn't block the title bar.
  if(dlg.open&&!frame.classList.contains('prompt')){
   const focused=document.activeElement
   dlg.close()
   desktopPrompt(true)
   dlg.show()
   if(dlg.contains(focused))focused.focus({preventScroll:true})
  }
  frame.classList.toggle('maximized',maximized)
  document.getElementById('windowButtons').hidden=false
  zoom.textContent=maximized?'\uE923':'\uE922'
  zoom.title=maximized?'Restore down':'Maximize'
  zoom.setAttribute('aria-label',zoom.title)
 }
 for(const id of ['minimize','maximize','closeWindow']){
  document.getElementById(id).onclick=event=>{
   if(event.detail)event.currentTarget.blur()
   bridge.postMessage('window:'+id)
  }
 }
 function render(state,installed,next,...body){
  const available=state==='available'
  const installing=['downloading','verifying','restarting'].includes(state)
  cancelable=state==='checking'||state==='downloading'
  const version='v'+installed
  el('version').textContent=version
  el('installedVersion').textContent=version
  dock.hidden=!available
  if(available&&next!==offered){
   el('updateHeading').textContent='What’s new in v'+next
   // Release notes are display text. Never render markup or follow links in them.
   notes.textContent=body.join('|')
   notes.scrollTo({top:0,behavior:'instant'})
  }else if(!available)notes.textContent=''
  offered=available?next:''
  install.disabled=later.disabled=false
  measureOffer()
  // Keep editing and imports outside the short download and restart window.
  preferences.toggleAttribute('data-installing',installing)
  el('done').disabled=el('settings').disabled=installing
  for(const row of preferences.querySelectorAll('.settingsBody > :not(#updates),#updateCheckRow'))row.inert=installing
  panel.hidden=false
  panel.dataset.state=state
  button.disabled=installing&&!cancelable
  button.title=cancelable?'Cancel update':installing?'':'Check GitHub and review what’s new before you download.'
  label.textContent=cancelable?'Cancel':installing?'Installing…':'Check for updates'
  status.textContent=({
   checking:'Checking GitHub…',
   current:'You’re up to date.',
   available:'Review v'+next+' above.',
   downloading:'Downloading v'+next+'…',
   verifying:'Verifying update…',
   restarting:'Restarting with v'+next+'…',
   canceled:'Update canceled.',
   changed:'The release changed. Check again to review it.',
   error:'Couldn’t reach GitHub. Try again later.',
   limited:'GitHub is busy. Try later.',
   invalid:'Couldn’t verify the update. Please try again later.',
   restartFailed:'Update ready. Quit JohnBoard from the tray and reopen it.'
  })[state]||'Review changes before installing.'
  if(!preferences.hidden&&(installing||available))button.closest('.settingRow').scrollIntoView({block:'center'})
 }
 bridge.addEventListener('message',event=>{
  if(typeof event.data!=='string')return
  const [type,...values]=event.data.split('|')
  if(type==='update')render(...values)
  if(type==='updateLinkError')toast('Couldn’t open the release page in your browser.')
  if(type==='privacyLinkError')toast('Couldn’t open your browser. See PRIVACY.md on GitHub at Kesslur/JohnBoard.')
  if(type==='preferences')renderPreferences(...values)
  if(type==='window')windowState(values[0])
 })
 button.onclick=()=>{
  if(button.disabled)return
  button.disabled=true
  bridge.postMessage(cancelable?'updates:cancel':'updates:check')
 }
 fullNotes.onclick=()=>{if(offered)bridge.postMessage('updates:notes')}
 later.onclick=()=>{
  if(!offered)return
  later.disabled=install.disabled=true
  bridge.postMessage('updates:later')
  if(!preferences.hidden)button.focus({preventScroll:true})
  else if(dlg.open)el('cancel')?.focus({preventScroll:true})
  else el('settings').focus({preventScroll:true})
 }
 install.onclick=()=>{
  if(!offered||install.disabled)return
  if(importJob||leaving||loading||el('account').disabled||dlg.open&&(!el('rooms')&&!el('signInVoice')||el('cancel').disabled))
   return toast('Finish the current operation before updating.')
  if(dlg.open){dlg.close();desktopPrompt(false)}
  later.disabled=install.disabled=true
  showSettings(true)
  button.focus({preventScroll:true})
  bridge.postMessage('updates:install:'+offered)
 }
 bridge.postMessage('updates:status')
 bridge.postMessage('preferences:status')
 bridge.postMessage('window:status')
})()
