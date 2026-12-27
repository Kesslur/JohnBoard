// The Windows shell owns the release feed, verification and launch path.
;(()=>{
 const bridge=window.chrome?.webview
 if(!bridge?.addEventListener)return
 const panel=document.getElementById('updates')
 const button=document.getElementById('checkUpdates')
 const label=button.querySelector('span')
 const status=document.getElementById('updateStatus')
 const start=document.getElementById('startWithWindows')
 const autoCheck=document.getElementById('checkAtStartup')
 const preferenceStatus=document.getElementById('preferenceStatus')
 const frame=document.documentElement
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
  document.getElementById('updateCheckHelp').textContent=updates==='on'
   ?'Check 30 seconds after launch.':'Six-hour checks are still on.'
  const problem=start.disabled?'Windows startup settings are unavailable.':
   error==='startup'?'Couldn’t save Start with Windows. Try again.':
   error==='updates'?'Couldn’t save the update setting. Try again.':''
  preferenceStatus.hidden=false
  preferenceStatus.classList.toggle('error',!!problem)
  preferenceStatus.textContent=problem||'Changes are saved automatically.'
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
 const phases={
  checking:'Checking GitHub…',
  downloading:'Downloading…',
  verifying:'Verifying update…'
 }
 function render(state,installed,ready){
  const busy=!!phases[state]
  const version='v'+installed
  document.getElementById('version').textContent=version
  document.getElementById('installedVersion').textContent=version
  document.getElementById('settings').classList.toggle('available',state==='ready')
  panel.hidden=false
  panel.dataset.state=state
  button.disabled=busy
  button.setAttribute('aria-busy',String(busy))
  label.textContent=phases[state]||(state==='ready'?'Restart to update':'Check for updates')
  status.textContent=({
   current:'Up to date',
   ready:'v'+ready+' ready to install',
   error:'Check failed. Try again.',
   limited:'GitHub is busy. Try later.',
   invalid:'Update verification failed.'
  })[state]||'Updates download automatically.'
 }
 bridge.addEventListener('message',event=>{
  if(typeof event.data!=='string')return
  const [type,...values]=event.data.split('|')
  if(type==='update')render(...values)
  if(type==='preferences')renderPreferences(...values)
  if(type==='window')windowState(values[0])
 })
 button.onclick=()=>{
  if(button.disabled)return
  button.disabled=true
  bridge.postMessage('updates:check')
 }
 bridge.postMessage('updates:status')
 bridge.postMessage('preferences:status')
 bridge.postMessage('window:status')
})()
