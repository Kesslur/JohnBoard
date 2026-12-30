const $=s=>document.querySelector(s),el=id=>$('#'+id),icon=n=>'<i data-lucide="'+n+'"></i>',esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),colors=['#e28aff','#88eadb','#b499ff','#70cbff','#68e3be','#ff85d9'],draw=()=>lucide.createIcons()
const discord='<svg viewBox="0 0 24 20" fill="currentColor"><path fill-rule="evenodd" d="M4 2L9 0l1 2h4l1-2 5 2q4 6 4 14l-6 3-1.5-2.5 2.5-1.4Q12 18 5 15l2.5 1.5L6 19l-6-3Q0 8 4 2M6 10a2 2.4 0 1 0 4 0 2 2.4 0 1 0-4 0M14 10a2 2.4 0 1 0 4 0 2 2.4 0 1 0-4 0"/></svg>'
let data,guest,view=0,selected=[],tags=[],current,ctx,source,previewing=false,timer,serial=0,notice,shown=[],limit=48,loading=false
let refreshTimer,idleTimer,revision,reconnecting=null,importJob=null
let paused=false,pausePending=false,discordClip=null
const dlg=$('dialog'),query=el('query'),volume=el('volume'),sort=el('sort'),grid=el('grid')
const add=el('add')
const preferences=el('preferences')
function syncOverlay(){
 const prompt=document.documentElement.classList.contains('prompt')
 for(const item of document.querySelectorAll('main,.libraries'))item.inert=prompt||!preferences.hidden
 el('settings').inert=prompt
}
function showSettings(open){
 if(!open&&preferences.hasAttribute('data-installing'))return
 if(open===!preferences.hidden)return
 preferences.hidden=el('settingsBackdrop').hidden=!open
 document.documentElement.classList.toggle('settingsOpen',open)
 syncOverlay()
 el('settings').setAttribute('aria-expanded',String(open))
 if(open){
  $('.settingsBody').scrollTop=0
  el('done').focus({preventScroll:true})
  window.chrome?.webview?.postMessage('preferences:status')
 }else el('settings').focus({preventScroll:true})
}
el('settings').onclick=()=>showSettings(preferences.hidden)
el('done').onclick=el('settingsBackdrop').onclick=()=>showSettings(false)
el('personalLibrary').onclick=personalLibrary
function toast(msg){el('toast').textContent=msg;clearTimeout(notice);notice=setTimeout(()=>el('toast').textContent='',4500)}
window.onunhandledrejection=e=>{if(dlg.open)el('error').textContent=e.reason.message;else toast(e.reason.message)}
let guild=sessionStorage.getItem('serverBoard')||''
el('board').onchange=async()=>{
 await stop()
 sessionStorage.setItem('serverBoard',el('board').value)
 location.reload()
}
async function api(path,obj,method='POST',signal){
 if(destination)path+=(path.includes('?')?'&':'?')+'room='+encodeURIComponent(destination.id)
 else if(guild&&!path.startsWith('voice/'))path+=(path.includes('?')?'&':'?')+'guild='+encodeURIComponent(guild)
 const raw=obj instanceof Int16Array
 const r=await fetch('/api/'+path,obj===undefined?{}:{method,signal,headers:{'X-Library':data.owner,'Content-Type':raw?'application/octet-stream':'application/json'},body:raw?obj:JSON.stringify(obj)})
 if(guild&&r.status===403&&path.startsWith('list?')){sessionStorage.removeItem('serverBoard');location.reload();throw Error('Board unavailable')}
 if(r.status===401){location.reload();throw Error('Session expired. Please link Discord again.')}
 if(r.status===409&&r.headers.get('content-type')?.includes('application/json')){
  const conflict=await r.json()
  if(conflict.error==='duplicate'&&conflict.match){
   throw Object.assign(Error('Already in this library as “'+conflict.match.name+'”.'),{duplicate:conflict.match})
  }
  throw Error('The library changed. Try again.')
 }
 if(!r.ok)throw Object.assign(Error(await r.text()),{unavailable:r.status===503,status:r.status})
 return r
}
// Match tags case-insensitively, but keep the original spelling when saving.
function parseTags(text){
 const values=new Map()
 for(const part of (text??'').split(',')){
  const value=part.trim(),key=value.toLowerCase()
  if(value&&!values.has(key))values.set(key,value)
 }
 return values
}
const split=text=>[...parseTags(text).keys()]
// Empty entries are never real tags. The filter also leaves the upload field blank.
const UNTAGGED=''
function toggleTag(list,tag){
 if(list.includes(tag))return list.filter(t=>t!==tag)
 if(tag===UNTAGGED||list.includes(UNTAGGED))return [tag]
 return [...list,tag]
}
const title=t=>t[0].toUpperCase()+t.slice(1)
const views=['All sounds','Favorites','Recently played']
async function reload(){
 if(loading)return
 loading=true
 try{
 const target=destination,epoch=callEpoch
 const d=await (await api('list')).json()
 if(target!==destination)return
 if(data?.owner&&d.owner!==data.owner)return location.reload()
 if(target&&d.artwork)updateArtwork(target,d.artwork)
 updateCall(target,d.call,epoch,d.playback)
 if(JSON.stringify(data)===JSON.stringify(d))return
 data=d;scheduleRefresh();guest=d.owner.startsWith('guest-')
 const picker=el('board')
 revision=d.version
 picker.hidden=!d.boards.length
 const room=d.boards.find(b=>b.id===guild)
 el('peers').hidden=!!destination
 el('personalLibrary').hidden=!destination
 el('peers').innerHTML=icon('folder-closed')+'<b>'+(room?(room.pending?'Syncing '+room.pending:room.online?room.online+' connected':room.issue?'Offline':'Waiting for peers'):'Shared boards')+'</b>'
 picker.innerHTML='<option value="">Personal library</option>'+d.boards.map(g=>'<option value="'+esc(g.id)+'">'+esc(g.name)+'</option>').join('')
 picker.value=guild
 const name=destination?.server||room?.name||'Personal library'
 el('libraryKind').textContent=(destination?'Discord server':guild?'Shared board':'On this PC')+(d.offline?' · Offline':'')
 $('h1').textContent=name
 $('h1').title=name
 const initials=Array.from(name).length<=3?name:name.trim().split(/\s+/u).slice(0,2).map(word=>Array.from(word)[0]).join('')
 el('initials').textContent=destination?initials.toUpperCase():''
 if(!destination)el('initials').innerHTML=icon(guild?'users':'library')
 el('addLabel').textContent=destination?'Upload sounds':'Add sounds'

 el('account').title=guest?'Link Discord':d.name
 el('account').innerHTML=discord+'<b>'+esc(guest?(d.auth?'Link Discord':'Local guest'):d.name)+'</b>'
 el('deleteData').disabled=false
 render()
 }finally{loading=false}
}
function render(){
 const items=data.items,labels=items.map(a=>split(a.tags))
 const available=new Set(labels.flat())
 tags=[...available].sort()
 selected=selected.filter(t=>t===UNTAGGED||available.has(t))
 const untagged=selected.includes(UNTAGGED)
 const totals=[items.length,items.filter(a=>a.fav).length,items.filter(a=>a.recent).length]
 el('nav').innerHTML=views.map((v,i)=>'<button data-view="'+i+'" aria-pressed="'+(i===view)+'">'+
  icon(['layout-grid','star','history'][i])+'<b>'+v+'</b><em>'+totals[i]+'</em></button>').join('')
 el('usage').innerHTML='<span>'+items.length+' / 1,000</span>Sound slots<progress aria-label="Sound slots" max=1000 value='+items.length+'></progress>'
 el('serverStats').textContent=items.length+' sound'+(items.length===1?'':'s')+'  ·  '+tags.length+' tag'+(tags.length===1?'':'s')
 const chosen=untagged?0:selected.length
 el('filter').innerHTML=icon('list-filter')+'Tags'+(chosen?' ('+chosen+')':'')
 el('filter').classList.toggle('active',!!chosen)
 el('untagged').setAttribute('aria-pressed',String(untagged))
 el('tagList').innerHTML=tags.map((t,i)=>'<button data-tag="'+i+'" aria-pressed="'+selected.includes(t)+'" title="'+esc(title(t))+'"><i style="--tag:'+colors[i%6]+'"></i><b>'+esc(title(t))+'</b></button>').join('')
 el('listTitle').textContent=view?views[view]:'Sounds'
 const words=query.value.toLowerCase().trim().split(/\s+/)
 let untaggedCount=0
 shown=items.filter((a,i)=>{
  if((view===1&&!a.fav)||(view===2&&!a.recent))return false
  const text=(a.name+' '+(a.tags??'')).toLowerCase()
  if(!words.every(w=>text.includes(w)))return false
  const hasNoTags=labels[i].length===0
  if(hasNoTags)untaggedCount++
  return untagged ? hasNoTags : selected.every(t=>labels[i].includes(t))
 })
 $('#untagged em').textContent=untaggedCount
 const order=sort.selectedIndex|| (view===2?3:0)
 if(order)shown.sort((a,b)=>order===1?a.name.localeCompare(b.name):order===2?a.duration-b.duration:b.recent-a.recent)
 el('count').textContent=shown.length
 limit=0
 if(shown.length)grid.innerHTML=''
 else if(untagged&&items.length)grid.innerHTML='<section id=empty><h2>No untagged sounds'+(view||query.value.trim()?' match':'')+'</h2>Select Untagged again to show tagged sounds.</section>'
 else grid.innerHTML='<section id=empty><h2>No sounds here yet</h2>'+(destination&&!items.length?'Add the first sound for everyone on '+esc(destination.server)+'.':'Try another search or add a sound.')+'</section>'
 more();status()
}
function more(){
 const part=shown.slice(limit,limit+48);limit+=part.length
 grid.insertAdjacentHTML('beforeend',part.map(a=>{
 const wave=JSON.parse(a.wave).map((v,i)=>{const h=3+Math.sqrt(v)*2.8;return 'M'+(i*4+2)+' '+(18-h/2)+'v'+h}).join('')
 const labels=split(a.tags).map(title).join('  ·  ')
 const active=current===a.id
 return '<article id="a'+a.id+'" class="'+(active?'playing':'')+'">'+
  '<button class=play title="Play in Discord" aria-label="Play in Discord '+esc(a.name)+'">'+icon(active&&!previewing?'square':'play')+'</button>'+
  '<div class=clip><b title="'+esc(a.name)+'">'+esc(a.name)+'</b><small title="'+esc(labels)+'">'+
  '<time>'+a.duration.toFixed(1)+'s</time>'+(labels?'  ·  '+esc(labels):'')+'</small></div>'+
  '<svg class=wave aria-hidden=true viewBox="0 0 192 36" preserveAspectRatio="none"><path d="'+wave+'" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>'+
  '<button class=preview title="Preview only on this PC" aria-label="Preview '+esc(a.name)+' privately">'+icon(active&&previewing?'square':'headphones')+'</button>'+
  '<button data-fav aria-label="Favorite '+esc(a.name)+'" aria-pressed="'+!!a.fav+'" title="'+(a.fav?'Remove from favorites':'Add to favorites')+'">'+icon('star')+'</button>'+
  '<button class=more '+(a.editable?'':'disabled ')+'title="'+(a.editable?'Edit or delete':'Only the uploader can edit this sound')+'" aria-label="Edit '+esc(a.name)+'">'+icon('pencil')+'<b>Edit</b></button></article>'
 }).join(''))
 draw()
 if(limit<shown.length&&grid.getBoundingClientRect().bottom<innerHeight+200)requestAnimationFrame(more)
}
onscroll=()=>{
 document.documentElement.classList.toggle('scrolled',scrollY>2)
 document.documentElement.classList.toggle('pinned',scrollY>=(innerWidth<=650?80:92))
 if(limit<shown.length&&grid.getBoundingClientRect().bottom<innerHeight+300)more()
}
function waitingForHost(){
 return !!destination&&reconnecting?.room===destination
}
function reconnect(room){
 if(!room||room!==destination)return false
 if(!waitingForHost()){
  reconnecting={room,since:Date.now()}
  status()
 }
 return Date.now()-reconnecting.since<60000
}
function status(){
 const a=data.items.find(x=>x.id===current)
 const waiting=waitingForHost()
 const label=leaving?'Leaving voice…':a?(paused?'Paused · ':previewing?'Preview · ':'Discord · ')+a.name:waiting?'Reconnecting…':destination?.call?.connected?'In voice':destination?'Ready for Discord':'No channel'
 const indicator=el('status')
 indicator.title=a||destination?label:'Choose a Discord channel'
 indicator.classList.toggle('ready',!waiting&&(!!destination||!!a))
 indicator.classList.toggle('waiting',waiting)
 showLeave()
 add.disabled=!!data.offline||waiting||!!importJob
 if(add.disabled)highlightDrop(false)
 grid.classList.toggle('waiting',waiting)
 indicator.innerHTML='<i></i><b>'+esc(label)+'</b>'
 el('hero').classList.toggle('playing',!!a)
 const pause=el('pause'),action=paused?'Resume':'Pause'
 pause.disabled=!a||!!leaving||pausePending||(previewing?!source:!discordClip||waiting)
 pause.setAttribute('aria-label',action+' playback')
 pause.title=!a?'Play a sound to pause it':action+(previewing?' private preview':' in Discord')+' (Esc to stop)'
 pause.querySelector('.symbol').textContent=paused?'\uE768':'\uE769'
 pause.querySelector('b').textContent=action
 document.querySelectorAll('article.playing,#a'+(current||'none')).forEach(node=>{
  const on=node.id==='a'+current,name=node.querySelector('.clip b').textContent
  node.classList.toggle('playing',on)
  for(const local of [false,true]){
   const button=node.querySelector(local?'.preview':'.play'),active=on&&previewing===local
   button.innerHTML=icon(active?'square':local?'headphones':'play')
   button.title=active?'Stop playback (Esc)':local?'Preview only on this PC':'Play in Discord'
   button.setAttribute('aria-label',active?'Stop '+name:local?'Preview '+name+' privately':'Play in Discord '+name)
  }
 })
 draw()
}
function stop(remote=true){
 serial++;clearTimeout(timer);clearTimeout(volumeDelay)
 if(source){source.onended=null;source.stop();source=null}
 const botStop=current&&!previewing&&destination&&remote
 const playbackId=discordClip?.id
 paused=false;pausePending=false;discordClip=null
 current=null;previewing=false;status();idleCheck()
 if(botStop)return api('voice/stop',{playbackId})
}
async function play(a,preview=false){
 if(leaving)return toast('Wait for JohnBoard to leave voice.')
 if(current===a.id&&previewing===preview)return stop()
 if(waitingForHost())return toast('Reconnecting. Try again when the channel is ready.')
 if(!preview&&!destination)return openVoice()
 if(preview&&current&&!previewing)return toast('Stop the Discord clip before previewing.')
 // Release a paused clip even if the next Play fails. Stop is scoped to
 // that clip, so a delayed request cannot stop its replacement.
 stop(paused||pausePending);const n=serial;current=a.id;previewing=preview;status()
 try{
 if(!preview){await playDiscord(a,n);if(n!==serial)return}else{
 ctx??=new AudioContext();await ctx.resume()
 const raw=new Int16Array(await (await api('audio/'+a.id)).arrayBuffer())
 if(n!==serial)return
 const buf=ctx.createBuffer(1,raw.length,24000)
 buf.copyToChannel(Float32Array.from(raw,v=>v/32768),0)
 source=ctx.createBufferSource();const gain=ctx.createGain();gain.gain.value=.55
 source.buffer=buf;source.connect(gain).connect(ctx.destination);source.onended=()=>stop(false);source.start();status()
 }
 }catch(e){if(n===serial){stop(false);throw e}}
 if(data.offline)return
 await api('update/'+a.id,{recent:true});a.recent=Date.now()
 if(view===2||sort.selectedIndex===3)render()
}
el('pause').onclick=async()=>{
 if(!current||pausePending||el('pause').disabled)return
 if(!previewing&&!discordClip?.id)return toast('Update JohnBoard Host to v1.7 to pause. Press Esc to stop.')
 const n=serial,next=!paused
 pausePending=true;status()
 try{
  if(previewing){
   // Only private playback uses this context. Imports have their own decoder.
   if(next)await ctx.suspend()
   else await ctx.resume()
   if(n===serial)paused=next
  }else await pauseDiscord(next,n)
 }catch(e){
  if(n===serial){
   if(e.status===410)stop(false)
   toast(e.message)
  }
 }finally{
  if(n===serial){pausePending=false;status();idleCheck()}
 }
}
function volumeDisplay(){
 const mute=el('mute')
 mute.innerHTML=icon(+volume.value?'volume-2':'volume-x')+'<b>'+(+volume.value?'Mute':'Unmute')+'</b>'
 mute.setAttribute('aria-pressed',String(!+volume.value))
 mute.title=+volume.value?'Mute Discord clips':'Unmute Discord clips'
 mute.setAttribute('aria-label',mute.title)
 el('volumeValue').textContent=volume.value+'%'
 volume.style.setProperty('--level',volume.value+'%')
}
let previousVolume=70
let savedVolume
try{savedVolume=localStorage.getItem('johnboard-volume')}catch{}
if(savedVolume!==null&&/^([0-9]{1,2}|100)$/.test(savedVolume))volume.value=savedVolume
volumeDisplay()
volume.oninput=()=>{
 if(destination&&!waitingForHost()){clearTimeout(volumeDelay);volumeDelay=setTimeout(()=>api('voice/volume',{volume:volume.value/100,playbackId:discordClip?.id}),80)}
 volumeDisplay();draw()
 try{localStorage.setItem('johnboard-volume',volume.value)}catch{}
}
el('mute').onclick=()=>{
 if(+volume.value){previousVolume=volume.value;volume.value=0}
 else volume.value=previousVolume
 volume.oninput()
}
query.oninput=sort.onchange=()=>{scrollTo(0,0);render()}
onkeydown=e=>{
 if(dlg.open){
  if(e.key==='Escape'&&document.documentElement.classList.contains('prompt')){
   e.preventDefault()
   if(!el('cancel').disabled)dlg.close()
  }
  return
 }
 if(!preferences.hidden){
  if(e.key==='Escape')showSettings(false)
  return
 }
 if(e.key==='Escape'&&!e.repeat)stop()
 if(e.key==='/'&&document.activeElement!==query){e.preventDefault();query.focus()}
}
document.onclick=async e=>{
 const b=e.target.closest('button'),a=e.target.closest('article')
 if(b?.hasAttribute('data-view')){
  view=+b.dataset.view
  if(!view||!selected.includes(UNTAGGED))selected=[]
  query.value='';sort.selectedIndex=0
 }
 else if(b?.id==='untagged')selected=toggleTag(selected,UNTAGGED)
 else if(b?.hasAttribute('data-tag'))selected=toggleTag(selected,tags[b.dataset.tag])
 else if(a){
 const clip=data.items.find(x=>x.id===a.id.slice(1))
 if(b?.hasAttribute('data-fav')){await api('update/'+clip.id,{fav:!clip.fav});clip.fav=+!clip.fav;return render()}
 if(b?.classList.contains('more'))return edit(clip)
 return play(clip,!!b?.classList.contains('preview'))
 }else return
 scrollTo(0,0);render()
}
function desktopPrompt(open){
 document.documentElement.classList.toggle('prompt',open)
 syncOverlay()
}
dlg.addEventListener('close',()=>{if(!dlg.open)desktopPrompt(false)})
dlg.addEventListener('cancel',event=>{if(el('deletion')&&el('cancel').disabled)event.preventDefault()})
function modal(name,html,label,fn,extra=''){
 showSettings(false)
 el('body').onclick=null
 $('#form h2').textContent=name;el('body').innerHTML=html+'<div id=error style="color:#ffa4ab"></div>'
 el('actions').innerHTML=extra+'<button type=button id=cancel>Close</button>'+(label?'<button class=primary id=submit>'+label+'</button>':'')
 el('cancel').onclick=()=>dlg.close()
 el('form').onsubmit=async e=>{
 e.preventDefault();if(!fn)return
 const btn=el('submit');if(btn.disabled)return
 btn.disabled=true
 try{
  const close=await fn()
  if(close!==false&&btn.isConnected)dlg.close()
 }finally{btn.disabled=false}
 }
 if(!dlg.open){
  if(document.documentElement.classList.contains('desktop')){
   desktopPrompt(true)
   dlg.show()
  }else dlg.showModal()
 }
}
el('filter').onclick=()=>{
 const names=tags
 let draft=selected
 const choices=names.map((t,i)=>'<button type=button data-index='+i+'>'+esc(title(t))+'</button>').join('')
 modal('Filter by tags','<button type=button class=untagged title="Show sounds without tags">'+el('untagged').innerHTML+'</button>'+
  (names.length?'<p>Or match every selected tag.</p>':'<p>Add tags when uploading or editing a sound.</p>')+choices,
  'Apply',()=>{selected=draft;scrollTo(0,0);render()},'<button type=button id=clear>Clear</button>')
 const tagOf=b=>b.classList.contains('untagged')?UNTAGGED:names[b.dataset.index]
 function update(next){
  draft=next
  for(const b of document.querySelectorAll('#body button'))b.setAttribute('aria-pressed',String(draft.includes(tagOf(b))))
 }
 update(draft)
 el('body').onclick=e=>{
  const b=e.target.closest('button')
  if(b)update(toggleTag(draft,tagOf(b)))
 }
 el('clear').onclick=()=>update([])
}
const fields=name=>'<label>Sound name<input id=name maxlength=60 value="'+esc(name)+'" placeholder="Use filename"></label>'+
 '<div id=tagPicker role=group aria-labelledby=tagLabel>'+
  '<div class=tagHeading><span id=tagLabel>Tags</span><span id=tagCount role=status></span>'+
   '<button type=button id=clearTags hidden>Clear</button>'+
   '<button type=button id=newTag aria-controls=tagEntry aria-expanded=false>New tag</button></div>'+
  '<div id=tagEntry hidden><input id=tags autocomplete=off aria-label="New tags, separated by commas" placeholder="Gaming, Reactions">'+
   '<button type=button id=addTag>Add</button></div>'+
  '<div id=tagChoices></div><div id=tagError role=alert></div>'+
 '</div>'
function tagPicker(initial){
 const choices=el('tagChoices'),input=el('tags'),error=el('tagError')
 const create=el('newTag'),entry=el('tagEntry'),clear=el('clearTags')
 const options=new Map()
 let chosen=new Map()
 function addOption(key,value){
  if(options.has(key))return
  const button=document.createElement('button')
  button.type='button'
  button.textContent=button.title=title(key)
  button.setAttribute('aria-pressed','false')
  button.onclick=()=>{
   const next=new Map(chosen)
   if(next.has(key))next.delete(key)
   else next.set(key,value)
   update(next)
  }
  choices.append(button)
  options.set(key,button)
 }
 function serialize(values){
  const names=[...values.values()],text=names.join(', ')
  return text.length<=200?text:names.join(',')
 }
 function update(next){
  if(serialize(next).length>200){
   error.textContent='Tags can use up to 200 characters in total.'
   return false
  }
  for(const key of chosen.keys())if(!next.has(key))options.get(key).setAttribute('aria-pressed','false')
  for(const [key,value] of next){
   addOption(key,value)
   options.get(key).setAttribute('aria-pressed','true')
  }
  chosen=next
  error.textContent=''
  el('tagCount').textContent=chosen.size?chosen.size+' selected':''
  clear.hidden=!chosen.size
  return true
 }
 function showEntry(open){
  entry.hidden=!open
  create.setAttribute('aria-expanded',String(open))
  create.textContent=open?'Cancel':'New tag'
  input.value=error.textContent=''
  if(open)input.focus()
  else create.focus()
 }
 function addTyped(){
  const additions=parseTags(input.value),next=new Map(chosen)
  for(const [key,value] of additions)if(!next.has(key))next.set(key,value)
  if(!update(next)){input.focus();return false}
  showEntry(false)
  options.get([...additions.keys()].pop())?.focus()
  return true
 }
 // Keep current tags visible first. Toggling a button never moves its neighbors.
 update(parseTags(initial))
 const original=serialize(chosen)
 for(const key of tags)addOption(key,key)
 clear.onclick=()=>{update(new Map());showEntry(false)}
 create.onclick=()=>showEntry(entry.hidden)
 el('addTag').onclick=addTyped
 input.oninput=()=>{error.textContent=''}
 input.onkeydown=e=>{
  if(e.isComposing||!['Enter','Escape'].includes(e.key))return
  e.preventDefault();e.stopPropagation()
  if(e.key==='Enter')addTyped()
  else showEntry(false)
 }
 // Save and Import also accept a new tag before the user has pressed Add.
 return ()=>{
  if(!entry.hidden&&!addTyped())return null
  const text=serialize(chosen)
  // Renaming alone should preserve existing capitalization and spacing.
  return text===original&&initial?.length<=200?initial:text
 }
}
function edit(a){
 if(data.offline||waitingForHost())return toast('Editing requires a connection.')
 if(!a.editable)return toast('Only the uploader can edit this clip.')
 modal('Edit sound',fields(a.name),'Save',async()=>{
  const tags=readTags()
  if(tags===null)return false
  await api('update/'+a.id,{name:el('name').value,tags})
  await reload()
 },'<button type=button id=remove class=danger>Delete</button>')
 const readTags=tagPicker(a.tags)
 if(!destination&&!guild&&data.boards.length){
  el('body').insertAdjacentHTML('beforeend','<label>Copy saved sound to a board<select id=target>'+data.boards.map(b=>'<option value="'+b.id+'">'+esc(b.name)+'</option>').join('')+'</select></label><button type=button id=share>Share copy</button>')
  el('share').onclick=async()=>{await api('share/'+a.id,{board:el('target').value});dlg.close();toast('Copied to shared board')}
 }
 el('name').required=true
 el('remove').onclick=()=>modal('Delete sound?',esc(a.name)+' will be permanently removed.','Delete',async()=>{if(current===a.id)await stop();await api('remove/'+a.id,{},'DELETE');await reload()})
}
function importReport(added,skipped){
 const duplicates=skipped.filter(s=>s.match).length,failed=skipped.length-duplicates
 const counts=[added+' added']
 if(duplicates)counts.push(duplicates+' duplicate'+(duplicates===1?'':'s')+' skipped')
 if(failed)counts.push(failed+' failed')
 const rows=skipped.map(({file,match,reason},i)=>{
  const detail=match?'Already saved as “'+match.name+'”':reason
  return '<li class="'+(match?'duplicate':'invalid')+'">'+icon(match?'copy':'circle-alert')+
   '<div><strong>'+esc(file)+'</strong><span>'+esc(detail)+'</span></div>'+
   (match?'<button type=button data-show="'+i+'">Show</button>':'')+'</li>'
 }).join('')
 modal(added?'Import complete':duplicates&&!failed?'Already in this library':'No sounds added',
  '<div class=importCounts role=status>'+counts.join(' · ')+'</div><ul id=importReport>'+rows+'</ul>')
 el('cancel').textContent='Done'
 el('cancel').focus()
 el('importReport').onclick=e=>{
  const button=e.target.closest('[data-show]')
  if(!button)return
  const match=skipped[button.dataset.show].match
  const original=data.items.find(a=>a.id===match.id)
  if(!original){el('error').textContent='This sound is no longer available.';return}
  dlg.close();view=0;selected=[];sort.selectedIndex=0;query.value=original.name;render()
  const index=shown.indexOf(original)
  while(index>=limit)more()
  const row=el('a'+original.id)
  row?.scrollIntoView({block:'center'})
  row?.querySelector('.preview').focus({preventScroll:true})
 }
 draw()
}
async function readAudio(file,decoder){
 if(file.size>15000000)throw Error('Maximum file size is 15 MB.')
 const buf=await decoder.decodeAudioData(await file.arrayBuffer())
 if(buf.duration>30)throw Error('Maximum clip length is 30 seconds.')
 const off=new OfflineAudioContext(1,Math.round(buf.duration*24000),24000),s=off.createBufferSource()
 s.buffer=buf;s.connect(off.destination);s.start()
 return Int16Array.from((await off.startRendering()).getChannelData(0),x=>32767*Math.max(-1,Math.min(1,x)))
}
async function importFiles(files,{name='',tags='',progress=null}={}){
 if(!files.length||add.disabled||importJob)return
 const room=destination,board=guild,owner=data.owner,skipped=[]
 const job=importJob={cancelled:false}
 // A drop runs alongside the library. Never send the rest of a batch to
 // another server or the personal library if the user switches mid-decode.
 const sameLibrary=()=>destination===room&&guild===board&&data.owner===owner
 const active=()=>sameLibrary()&&!job.cancelled&&(!progress||dlg.open&&progress.isConnected)
 let added=0
 try{
  if(progress){
   for(const input of el('body').querySelectorAll('input,button'))input.disabled=true
   el('cancel').textContent='Cancel'
  }else{
   add.hidden=true
   el('cancelDrop').disabled=false
   el('dropProgress').hidden=false
  }
  status()
  // Keep imports reproducible across PCs with different playback sample rates.
  const decoder=new OfflineAudioContext(1,1,48000)
  for(const [i,file] of files.entries()){
   if(!active())break
   const count=(i+1)+' of '+files.length
   if(progress)progress.textContent='Checking '+count+' · '+file.name
   else{
    el('dropCount').textContent=(room?'Uploading ':'Adding ')+count
    el('dropFilename').textContent=file.name
   }
   try{
    const pcm=await readAudio(file,decoder)
    if(!active())break
    if(data.offline||waitingForHost())throw Error('The library is offline.')
    await api('add?'+new URLSearchParams({name:name||file.name.replace(/\.[^.]+$/,''),tags}),pcm)
    added++
   }catch(error){
    skipped.push({file:file.name,match:error.duplicate,reason:error.name==='EncodingError'?'Could not read this audio file.':error.message})
   }
  }
  if(!sameLibrary())return toast('Library changed. Import stopped.')
  if(added&&active()){view=0;selected=[];query.value='';sort.selectedIndex=0}
  while(loading&&sameLibrary())await new Promise(resolve=>setTimeout(resolve,50))
  if(sameLibrary())await reload()
  if(job.cancelled)return toast('Import stopped. '+added+' of '+files.length+' added.')
  if(!active())return
  if(skipped.length){
   if(!progress&&dlg.open)toast(added+' added · '+skipped.length+' skipped.')
   else importReport(added,skipped)
  }else if(!progress||added>1)toast(added+' sound'+(added===1?'':'s')+(room?' uploaded to '+room.server:' added')+'.')
 }finally{
  importJob=null
  add.hidden=false
  el('dropProgress').hidden=true
  status();idleCheck()
 }
}
el('cancelDrop').onclick=()=>{
 if(importJob)importJob.cancelled=true
 el('cancelDrop').disabled=true
 el('dropCount').textContent='Stopping…'
}
add.onclick=()=>{
 modal(destination?'Upload to '+destination.server:guild?'Add to '+el('board').selectedOptions[0].textContent:'Add sounds',
  '<label>Audio files · up to 30 seconds and 15 MB each<input required id=files type=file accept="audio/*" multiple></label>'+
  fields('')+'<div id=progress role=status>Matching audio is skipped, even if you rename the file.</div>','Import',()=>{
   const files=[...el('files').files],tags=readTags()
   if(tags===null)return false
   return importFiles(files,{name:files.length===1?el('name').value.trim():'',tags,progress:el('progress')})
  })
 const readTags=tagPicker(selected.join(', '))
 el('files').onchange=()=>el('name').disabled=el('files').files.length>1
}
let dragReset
function highlightDrop(over){
 // An external drag cancelled by the OS can stop sending dragover without
 // a final dragleave or dragend. Restore the normal button in that case.
 clearTimeout(dragReset)
 if(over)dragReset=setTimeout(()=>highlightDrop(false),1500)
 if(add.classList.contains('dragging')===over)return
 add.classList.toggle('dragging',over)
 el('dropTitle').textContent=over?(destination?'Release to upload':'Release to add'):'Drop sounds here'
 el('dropHint').textContent=over?$('h1').textContent:'Up to 30s · 15 MB per file'
}
function fileDrag(e){
 const transfer=e.dataTransfer
 if(!transfer||(!transfer.types.includes('Files')&&!transfer.files.length))return
 // Keep native file selection inside the menu. Block WebView navigation
 // when a file is released anywhere outside the upload button.
 if(dlg.open&&e.target===el('files'))return
 e.preventDefault()
 const over=add.contains(e.target)&&!add.disabled&&!add.hidden&&!dlg.open&&preferences.hidden
 if(e.type==='drop'){
  highlightDrop(false)
  if(over)importFiles([...transfer.files])
 }else{
  transfer.dropEffect=over?'copy':'none'
  highlightDrop(over)
 }
}
for(const type of ['dragenter','dragover','drop'])window.addEventListener(type,fileDrag)
add.addEventListener('dragleave',()=>highlightDrop(false))
for(const type of ['dragend','blur'])window.addEventListener(type,()=>highlightDrop(false))
async function linkDiscord(){
 if(guest&&!data.auth)return toast('Discord sign-in is unavailable in this build.')
 if(window.chrome?.webview){
  const button=el('account')
  showSettings(true)
  button.disabled=true;button.textContent='Waiting for Discord…'
  try{
   const response=await fetch('/desktop/login',{method:'POST'})
   if(!response.ok)throw Error('Could not start Discord linking.')
   const {url,state}=await response.json()
   window.chrome.webview.postMessage(url)
   for(;;){
    await new Promise(resolve=>setTimeout(resolve,900))
    const result=await fetch('/desktop/claim/'+state,{method:'POST'})
    if(result.status===202)continue
    if(!result.ok){
     const {reason}=await result.json().catch(()=>({}))
     throw Error('Discord sign-in failed ('+(reason||'expired')+').')
    }
    window.chrome.webview.postMessage('linked')
    return location.reload()
   }
  }finally{button.disabled=false;button.innerHTML=discord+'Link Discord'}
 }
 return location.assign('/login')
}
el('account').onclick=async()=>{
 if(guest)return linkDiscord()
 modal(data.name,'Your personal library stays on this device. Shared boards sync while JohnBoard is open. Use a board invite on each additional device.','Sign out',async()=>{await stop();sessionStorage.removeItem('serverBoard');await fetch('/logout',{method:'POST'});location.reload()})
}
el('deleteData').onclick=()=>{
 if(importJob||el('account').disabled)return toast('Finish importing or linking Discord before deleting data.')
 const owner=data.owner
 const scope=guest?'':'<select id="deleteScope" aria-label="Where to delete data"><option value="all">This PC and all servers</option><option value="local">This PC only</option></select>'
 modal('Delete my data?',`<div id="deletion">
   <p class="profileName"><bdi>${esc(guest?'Local guest':data.name)}</bdi></p>${scope}
   <ul>
    <li id="hostDeletion">Remove your uploads from every server on this host and revoke all your JohnBoard host logins.</li>
    <li>Erase your personal sounds, favorites, recent plays and shared board copies and keys on this PC.</li>
   </ul>
   <p id="deleteLimit"></p>
   <label><input id="confirmDelete" type="checkbox" required>I understand this can’t be undone.</label>
  </div>`,'Delete permanently',async()=>{
  if(!check.checked||data.owner!==owner)return false
  const choice=select?.value||'guest'
  check.disabled=cancel.disabled=true
  if(select)select.disabled=true
  submit.textContent='Deleting…'
  el('error').textContent=''
  try{
   const response=await fetch('/api/privacy/delete',{method:'POST',headers:{'X-Library':owner,'Content-Type':'application/json'},
    body:JSON.stringify({confirm:'delete-my-data',scope:choice})})
   if(response.status===401)throw Error('Your session expired. Reopen JohnBoard and sign in again.')
   if(!response.ok)throw Error(await response.text())
   const result=await response.json()
   if(result.deleted!==true||result.scope!==choice)throw Error('Could not confirm deletion. Please retry.')
  }catch(e){
   el('error').textContent=e.message||'Could not confirm deletion. Please retry.'
   submit.textContent='Delete permanently'
   check.disabled=cancel.disabled=false
   if(select)select.disabled=false
   cancel.focus()
   return false
  }
  try{localStorage.removeItem('johnboard-volume')}catch{}
  for(const key of ['serverBoard','resumeVoice','showInvite'])sessionStorage.removeItem(key)
  sessionStorage.setItem('personalOnce','1')
  sessionStorage.setItem('deletedScope',choice)
  location.reload()
  return false
 })
 const select=el('deleteScope'),check=el('confirmDelete'),submit=el('submit'),cancel=el('cancel')
 function describe(){
  const host=select?.value==='all'
  el('hostDeletion').hidden=!host
  const limit=guest?'Only this guest library will be deleted.':host?'You’ll be signed out on this PC.':'Server uploads and host logins will stay in place.'
  el('deleteLimit').textContent=limit+' Original files and copies on other devices will remain.'
  check.checked=false
  submit.disabled=true
  el('error').textContent=''
 }
 el('error').setAttribute('role','alert')
 cancel.textContent='Cancel'
 cancel.focus()
 if(select)select.onchange=describe
 check.onchange=()=>{submit.disabled=!check.checked}
 describe()
}
function switchBoard(id){
 sessionStorage.setItem('serverBoard',id);location.reload()
}
el('peers').onclick=()=>{
 const room=data.boards.find(b=>b.id===guild)
 modal(room?room.name:'Shared boards',
 (room?'<label>Private invite<input readonly id=invite value="'+esc(data.code)+'"></label><button type=button id=copy>Copy invite</button> <button type=button class=danger id=leave>Leave board</button>':'')+
 '<p>Everyone with the code can add sounds and keeps a local copy. Open JohnBoard at the same time to sync. Only invite people you trust. Direct connections can reveal your IP address.</p><button type=button id=create>Create board</button> <button type=button id=join>Join with code</button>')
 if(room){
  el('copy').onclick=async()=>{el('invite').select();await navigator.clipboard.writeText(data.code);el('copy').textContent='Copied'}
  el('leave').onclick=()=>modal('Leave board?','This removes your local copy and editing key. Other members keep their copies. You will need an invite to rejoin.','Leave',async()=>{await api('leave',{});switchBoard('')})
 }
 for(const [button,field,label] of [['create','name','Board name'],['join','code','Private invite']]){
  el(button).onclick=()=>modal(el(button).textContent,'<label>'+label+'<input id=entry required maxlength='+(field==='name'?48:320)+' autocomplete=off></label><p>Only sounds added to this board will be shared.</p>',field==='name'?'Create':'Join',async()=>{
   const result=await (await api('rooms',{[field]:el('entry').value.trim()})).json()
   if(field==='name')sessionStorage.setItem('showInvite','1')
   switchBoard(result.id)
  })
 }
}
const deletedScope=sessionStorage.getItem('deletedScope')
if(deletedScope){
 sessionStorage.removeItem('deletedScope')
 toast(deletedScope==='all'?'Your JohnBoard data was deleted on this PC and the host.':'Your JohnBoard data was deleted on this PC.')
}
const loginResult=new URLSearchParams(location.search).get('login')
if(loginResult){
 history.replaceState(null,'','/')
 toast(loginResult==='cancelled'?'Discord sign-in cancelled.':loginResult==='expired'?'Link expired. Click Link Discord to retry.':'Discord could not connect. Please try again.')
}
reload().then(()=>{restoreVoice();status();if(guild&&sessionStorage.getItem('showInvite')){sessionStorage.removeItem('showInvite');el('peers').click()}})
function scheduleRefresh(delay){
 clearTimeout(refreshTimer)
 if(document.hidden||(!destination&&!data?.boards.length))return
 refreshTimer=setTimeout(async()=>{
  const target=destination,epoch=callEpoch
  try{
   if(!document.hidden&&!dlg.open&&!preferences.hasAttribute('data-installing')&&(!current||target)&&!pendingPlay&&!pausePending&&!loading&&!leaving&&!importJob){
    const res=await api(target?'changes?art=1&version='+encodeURIComponent(revision):'changes')
    if(destination!==target)return
    let next
    if(target&&res.headers.get('content-type')?.includes('application/json')){
     const changes=await res.json()
     if(destination!==target)return
     next=changes.version
     updateArtwork(target,changes.artwork)
     updateCall(target,changes.call,epoch,changes.playback)
    }else next=await res.text()
    if(destination!==target)return
    if(next!==revision&&!document.hidden&&!dlg.open&&!current&&!loading&&!importJob){
     await reload()
    }
    if(target===destination&&waitingForHost()){
     reconnecting=null
     status()
    }
   }
  }
  catch(e){
   if(!target||target!==destination)return
   // Give Windows time to restart the worker and reconnect to Discord.
   // Only retry a temporary outage. Revoked access takes effect immediately.
   if(e.unavailable&&reconnect(target))return
   reconnecting=null
   if(current&&!previewing)stop(false)
   destination=null;voiceStatus();await reload();toast(e.message);openVoice()
  }
  finally{scheduleRefresh()}
 },delay??(destination||guild?5000:15000))
}
function idleCheck(){
 clearTimeout(idleTimer)
 if(!document.hidden||(current&&!paused)||pausePending||importJob)return
 idleTimer=setTimeout(()=>{
  if(document.hidden&&(!current||paused)&&!pausePending&&!dlg.open&&!el('account').disabled&&!importJob){
   if(ctx?.state==='running')ctx.suspend()
   window.chrome?.webview?.postMessage('idle')
  }
 },1500)
}
document.addEventListener('visibilitychange',()=>{
 scheduleRefresh(destination?0:undefined);idleCheck()
 if(!document.hidden&&!dlg.open&&!current&&!importJob&&data?.boards.length)reload()
})
