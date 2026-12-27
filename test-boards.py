from playwright.sync_api import sync_playwright
import subprocess,os,time
with sync_playwright() as pw:
 p=subprocess.Popen(['.\\node.exe','isolated.cjs'],env=dict(os.environ,DB=':memory:',PORT='3917',BASE_URL='http://127.0.0.1:3917'),stdout=subprocess.PIPE)
 try:
  url=p.stdout.readline().decode().strip()
  b=pw.chromium.launch(channel='msedge',args=['--autoplay-policy=no-user-gesture-required'])
  def page():
   a=b.new_page()
   a.set_default_timeout(18000)
   a.on('pageerror',lambda e:print(e))
   a.goto(url)
   a.click('#cancel')
   a.evaluate("""async()=>{
     window.testClip=Int16Array.from({length:48000},(_,i)=>i%120?0:4500)
     await api('add?name=Example',testClip);await reload()
   }""")
   a.click('#peers')
   return a
  a=page()
  a.click('#create')
  a.fill('#entry','Friends')
  a.click('#submit')
  code=a.input_value('#invite')
  a.click('#cancel')
  a.select_option('#board','')
  a.click('#cancel')
  a.click('.more')
  a.click('#share')
  a.select_option('#board',label='Friends')
  a.wait_for_selector('article')
  assert a.evaluate("""async()=>{
    try{await api('add?name=Another',Int16Array.from({length:48000},(_,i)=>i%120?0:4500))}
    catch(e){return e.duplicate?.name}
  }""")=='Example'
  c=page()
  c.click('#join')
  c.fill('#entry',code)
  c.click('#submit')
  c.wait_for_selector('#empty')
  c.wait_for_selector('article')
  assert c.locator('article').count()==1
  assert c.evaluate("""async()=>{
    try{await api('add?name=Rename',Int16Array.from({length:48000},(_,i)=>i%120?0:4500))}
    catch(e){return e.duplicate?.id===data.items[0].id}
  }""")
  assert a.locator('#output').count()==0
  a.click('.preview')
  a.wait_for_selector('.playing')
  assert not c.locator('.playing').count()
  a.keyboard.press('Escape')
  assert not a.locator('article.playing').count()
  c.reload()
  c.wait_for_selector('article')
  c.click('#peers')
  c.click('#leave')
  c.click('#submit')
  c.wait_for_function('data.items.length===1')
  print('board UI passed')
 finally:p.terminate();p.wait()
