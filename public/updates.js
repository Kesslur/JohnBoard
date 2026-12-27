// The Windows shell owns the release feed, verification and launch path.
;(()=>{
 const bridge=window.chrome?.webview
 if(!bridge?.addEventListener)return
 const panel=document.getElementById('updates')
 const button=document.getElementById('checkUpdates')
 const label=button.querySelector('span')
 const status=document.getElementById('updateStatus')
 const frame=document.documentElement
 const zoom=document.getElementById('maximize')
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
  document.getElementById('settings').classList.toggle('available',state==='ready')
  panel.hidden=false
  panel.dataset.state=state
  button.disabled=busy
  button.setAttribute('aria-busy',String(busy))
  label.textContent=phases[state]||(state==='ready'?'Restart to update':'Check for updates')
  status.textContent=({
   current:version+'  ·  Up to date',
   ready:'v'+ready+' ready to install',
   error:'Check failed. Try again.',
   limited:'GitHub is busy. Try later.',
   invalid:'Update verification failed.'
  })[state]||version
 }
 bridge.addEventListener('message',event=>{
  if(typeof event.data!=='string')return
  const [type,state,installed,ready]=event.data.split('|')
  if(type==='update')render(state,installed,ready)
  if(type==='window')windowState(state)
 })
 button.onclick=()=>{
  if(button.disabled)return
  button.disabled=true
  bridge.postMessage('updates:check')
 }
 bridge.postMessage('updates:status')
 bridge.postMessage('window:status')
})()
