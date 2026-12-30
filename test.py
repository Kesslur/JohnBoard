from playwright.sync_api import sync_playwright
import subprocess,os,time,wave,io
with sync_playwright() as pw:
 p=subprocess.Popen(['.\\node.exe','-r',str(__import__('pathlib').Path(__file__).with_name('mock.cjs')),'server.js'],env=dict(os.environ,CLIENT_ID='fixture',DB=':memory:',PORT='3916',BASE_URL='http://127.0.0.1:3916'))
 try:
  time.sleep(5);print(p.poll())
  b=pw.chromium.launch(channel="msedge")
  page=b.new_page(viewport={'width':1350,'height':830})
  page.on('pageerror',lambda e:print('error',e))
  page.on('console',lambda m:print(m.text[:160]) if m.type=='error' else None)
  page.set_default_timeout(5000)
  page.goto('http://127.0.0.1:3916')
  page.click('#cancel')
  page.wait_for_selector('#empty')
  page.evaluate("async()=>{await api('add?name=Example&tags=game',new Int16Array(48000));await reload()}")
  page.screenshot(path='check.png')
  assert page.locator('article').count()==1
  assert page.locator('#pause').is_disabled()
  page.click('.preview')
  page.wait_for_selector('.playing')
  page.click('#pause')
  page.wait_for_selector('#pause[aria-label="Resume playback"]:enabled')
  assert page.evaluate("ctx.state==='suspended'&&paused&&previewing")
  page.evaluate('window.savedSource=source;window.frozen=ctx.currentTime')
  page.wait_for_timeout(2100)
  assert page.evaluate("ctx.currentTime===window.frozen&&source===window.savedSource")
  page.click('#pause')
  page.wait_for_function("ctx.currentTime>window.frozen&&ctx.state==='running'&&!paused")
  assert page.evaluate("source===window.savedSource")
  page.click('.preview')
  assert page.locator('#pause').is_disabled()
  page.click('[data-fav]')
  page.wait_for_selector('[data-fav][aria-pressed=true]')
  page.click('[data-view="1"]')
  assert page.locator('article').count()==1
  page.click('#filter')
  page.click('[data-index]')
  page.click('#clear')
  page.click('#submit')
  page.click('#add')
  buf=io.BytesIO()
  with wave.open(buf,'wb') as w:
   w.setparams((1,2,24000,0,'NONE','NONE'))
   w.writeframes(open('starter/1.pcm','rb').read())
  page.set_input_files('#files',dict(name='Test.wav',mimeType='audio/wav',buffer=buf.getvalue()))
  page.click('#newTag')
  page.fill('#tags','testing, example')
  page.press('#tags','Enter')
  assert page.locator('#tagChoices [aria-pressed=true]').count()==2
  page.click('#submit')
  page.wait_for_selector('article:has-text("Test")')
  page.locator('.more').first.click()
  page.fill('#name','Edited')
  page.click('#submit')
  page.wait_for_selector('article:has-text("Edited")')
  page.reload()
  page.click('#cancel')
  page.fill('#query','testing')
  page.wait_for_selector('article:has-text("Edited")')
  assert page.locator('article').count()==1
  page.locator('.more').first.click()
  page.click('#remove')
  page.click('#submit')
  page.wait_for_selector('#empty')
  page.evaluate("""async()=>{for(let i=0;i<998;i++)await api('add?name=clip'+i,new Int16Array(100).fill(i+1));await reload()}""")
  assert page.evaluate('data.items.length')==999
  page.click('#add')
  page.set_input_files('#files',[dict(name=name,mimeType='audio/wav',buffer=buf.getvalue()) for name in ('Last.wav','Renamed.wav')])
  page.click('#submit')
  page.wait_for_selector('#importReport .duplicate')
  assert page.locator('.importCounts').inner_text()=='1 added · 1 duplicate skipped'
  page.click('#cancel')
  page.fill('#query','clip981')
  page.wait_for_selector('article:has-text("clip981")')
  assert page.evaluate('data.items.length')==1000
  page.set_viewport_size(dict(width=390,height=844))
  assert page.evaluate('document.documentElement.scrollWidth')<=390
  def login(tab):
   target=tab.request.get('http://127.0.0.1:3916/login',max_redirects=0).headers['location']
   assert target.startswith('https://discord.com/oauth2/authorize?')
   from urllib.parse import urlparse,parse_qs
   params=parse_qs(urlparse(target).query)
   assert 'openid' in params['scope'][0] and len(params['nonce'][0])==43
   state=params['state'][0]
   import hashlib,base64
   verifier=next(c['value'] for c in tab.context.cookies() if c['name']=='pkce')
   assert params['code_challenge_method']==['S256']
   assert params['code_challenge'][0]==base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
   tab.goto('http://127.0.0.1:3916/callback?code=test&state='+state)
   tab.wait_for_selector('article')
  login(page)
  voice={'id':'1584252580127711346','channels':[],'offline':True}
  page.route('**/api/voice/connect',lambda route:route.fulfill(json=voice))
  page.wait_for_selector('#refreshVoice')
  page.click('#refreshVoice')
  page.wait_for_selector('dialog .voiceTools #refreshVoice')
  assert page.locator('a.invite,#voiceWait').count()==0
  voice.update(offline=False,reason='Join a regular voice channel using your linked Discord account in a server with JohnBoard.')
  page.click('#refreshVoice')
  page.wait_for_selector('#voiceWait')
  assert page.locator('#dialogTitle').inner_text()=='Join a voice channel in Discord'
  assert page.locator('#voiceWait bdi').inner_text()=='Example'
  assert page.locator('a.invite').is_hidden()
  page.click('#voiceSetup summary')
  page.wait_for_selector('a.invite')
  assert page.locator('#botSecret').count()==0
  assert 'client_id=1584252580127711346' in page.locator('a.invite').get_attribute('href')
  page.route('**/api/voice/connect',lambda route:route.fulfill(json={'id':'123','name':'Test bot','channels':[{'name':'Studio','id':'88','server':'Afterglow','channel':'Lounge'}]}))
  page.route('**/api/voice/play/**',lambda route:route.fulfill(status=200,body='OK'))
  page.evaluate("window.dispatchEvent(new Event('focus'))")
  page.wait_for_selector('[data-room]')
  assert page.locator('#voiceWait,#voiceSetup,a.invite').count()==0
  page.set_viewport_size(dict(width=1280,height=820))
  page.locator('dialog').screenshot(path='picker-check.png')
  joins=[]
  page.on('request',lambda r:joins.append(1) if '/voice/join' in r.url else None)
  page.click('[data-room]')
  page.wait_for_function("data.board==='88' && !dlg.open")
  assert page.evaluate('data.items.length')==0
  assert page.evaluate('destination.hostVersion')=='1.5.0'
  assert page.evaluate('destination.guild')=='55'
  refreshed=page.evaluate('async()=> (await api("changes?art=1&version="+revision)).json()')
  assert refreshed['artwork']==dict(guild='55',hostVersion='1.5.0')
  assert refreshed['version']==page.evaluate('async()=> (await api("changes?version="+revision)).text()')
  page.evaluate("async()=>{await api('add?name=Shared',new Int16Array(48000));await reload()}")
  page.wait_for_selector('article:has-text("Shared")')
  page.click('#untagged')
  assert page.locator('#untagged em').inner_text()=='1'
  page.click('.more')
  assert page.locator('#tagChoices button').count()==0
  page.click('#newTag')
  page.fill('#tags','music')
  page.click('#submit')
  page.wait_for_selector('#empty:has-text("No untagged sounds")')
  assert page.locator('#untagged em').inner_text()=='0'
  assert page.locator('#untagged').get_attribute('aria-pressed')=='true'
  page.click('#untagged')
  page.click('.more')
  assert page.locator('#tagChoices [aria-pressed=true]').inner_text()=='Music'
  page.click('#tagChoices [title="Music"]')
  page.click('#submit')
  page.wait_for_selector('#untagged em:has-text("1")')
  page.click('[data-fav]')
  page.wait_for_selector('[data-fav][aria-pressed="true"]')
  page.evaluate('reload()')
  assert page.evaluate('data.items[0].fav')==1
  assert not joins
  with page.expect_request('**/api/voice/play/**') as sent:
   page.click('.play')
  assert sent.value.post_data_json['channel']=='88'
  page.click('#pause')
  assert 'Update JohnBoard Host' in page.locator('#toast').inner_text()
  page.keyboard.press('Escape')
  assert page.locator('#output,#localOnly').count()==0
  assert page.evaluate('data.items.length')==1
  assert page.locator('#leaveVoice').is_hidden() # Legacy host has no call information.
  # Use the complete desktop HTTP API and real host handler with a fake voice adapter.
  page.unroute('**/api/voice/play/**')
  page.route('**/api/voice/connect*',lambda route:route.fulfill(json={'id':'123','channels':[{'name':'Studio / Lounge','id':'90','guild':'55','server':'Studio','channel':'Lounge'}]}))
  page.click('#voice')
  page.click('[data-room]')
  page.wait_for_function("data.board==='90' && !dlg.open")
  assert page.locator('#leaveVoice').is_hidden()
  page.evaluate("async()=>{await api('add?name=Studio',new Int16Array(144000));await reload()}")
  page.fill('#query','Studio')
  page.click('.play')
  page.wait_for_selector('#leaveVoice')
  with page.expect_request('**/api/voice/pause*') as pause:
   page.click('#pause')
  page.wait_for_selector('#pause[aria-label="Resume playback"]:enabled')
  assert page.locator('#status').inner_text()=='Paused · Studio'
  clip=page.evaluate('discordClip.id')
  assert pause.value.post_data_json==dict(channel='90',playbackId=clip)
  assert page.evaluate("async()=>{try{await api('voice/resume',{channel:'91',playbackId:discordClip.id})}catch(e){return e.status}}")==400
  assert page.evaluate("async()=>{try{await api('voice/resume',{channel:'90',playbackId:'old'})}catch(e){return e.status}}")==410
  page.evaluate('reload()')
  assert page.evaluate('paused&&!timer&&discordClip.paused')
  with page.expect_request('**/api/voice/resume*') as resume:
   page.click('#pause')
  page.wait_for_selector('#pause[aria-label="Pause playback"]:enabled')
  assert resume.value.post_data_json==pause.value.post_data_json
  assert page.evaluate('!paused&&!!timer')
  with page.expect_request('**/api/voice/stop*') as stop:
   page.click('article.playing .play')
  assert stop.value.post_data_json==dict(playbackId=clip)
  assert page.locator('#status').inner_text()=='In voice'
  before=page.evaluate("destination.call.leaveId")
  assert page.evaluate("async()=>{try{await api('voice/leave',{channel:'90',leaveId:'old'})}catch(e){return e.message}}").startswith('JohnBoard rejoined')
  assert page.evaluate("async()=>{try{await api('voice/leave',{channel:'91',leaveId:destination.call.leaveId})}catch(e){return e.message}}").startswith('Choose the current')
  page.evaluate('reload()')
  assert page.evaluate('destination.call.leaveId')==before
  with page.expect_request('**/api/voice/leave*') as leaving:
   page.click('#leaveVoice')
  assert leaving.value.post_data_json==dict(channel='90',leaveId=before)
  page.wait_for_selector('#leaveVoice',state='hidden')
  assert page.locator('#status').inner_text()=='Ready for Discord'
  assert page.locator('#query').input_value()=='Studio'
  assert page.locator('article').count()==1 and not joins
  page.wait_for_timeout(400)
  page.click('.play')
  page.wait_for_selector('#leaveVoice')
  assert page.evaluate('destination.call.leaveId')!=before
  page.click('#pause')
  page.wait_for_selector('#pause[aria-label="Resume playback"]')
  page.click('#leaveVoice')
  page.wait_for_selector('#leaveVoice',state='hidden')
  assert not page.locator('article.playing').count()
  assert not joins
  other=b.new_page()
  other.goto('http://127.0.0.1:3916')
  other.click('#cancel')
  other.wait_for_selector('#empty')
  assert other.evaluate('data.items.length')==0
  login(other)
  assert other.evaluate('data.items.length')==1000
  other.click('#cancel')
  other.click('#settings')
  other.click('#account')
  with other.expect_navigation():
   other.click('#submit')
  other.click('#cancel')
  other.wait_for_selector('#empty')
  assert other.evaluate('data.items.length')==0
  base='http://127.0.0.1:3916'
  def post(tab,path):return tab.request.post(base+path,headers={'Origin':base})
  state=post(other,'/desktop/login').json()['state']
  claim='/desktop/claim/'+state
  assert post(other,claim).status==202
  assert page.request.get(base+'/callback?code=fixture&state='+state).ok
  assert post(page,claim).status==403
  assert post(other,claim).status==200
  assert post(other,claim).status==403
  assert other.request.get(base+'/api/list').json()['owner']=='123456789'
  print('passed')

 finally:p.terminate();p.wait()
