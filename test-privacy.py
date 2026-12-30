"""Run the real desktop server and UI against a disposable library and a fake host."""
import http.client
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import time
from playwright.sync_api import expect, sync_playwright

url = 'http://127.0.0.1:3929'
policy = 'https://github.com/Kesslur/JohnBoard/blob/main/PRIVACY.md'
uid = '123456789'
origin = {'Origin': url}
fixture = r"""
const fs=require('node:fs'), dir=require('node:path').dirname(process.env.DB)
const schedule=global.setInterval
global.setInterval=(fn,ms,...args)=>schedule(fn,fn.name==='sweepSessions'?150:ms,...args)
const wire=require('./wire'),connect=wire.client
wire.client=()=>{
 const client=connect()
 const normal=client.request
 client.request=async m=>{
  if(m.op!=='deleteData')return normal(m)
  if(m.uid!=='123456789'||m.confirm!=='delete-my-data'||m.channel)throw Error()
  const mode=fs.readFileSync(dir+'/mode','utf8')
  fs.appendFileSync(dir+'/requests',mode+'\n')
  if(mode==='old')return {error:'channel'}
  if(mode==='offline')return null
  if(mode==='relink')return {relink:true}
  await new Promise(r=>setTimeout(r,500))
  return {deleted:true}
 }
 return client
}
require('./server')
"""


def wait_for(test):
    end = time.monotonic() + 5
    while not test():
        if time.monotonic() > end:
            raise AssertionError('Timed out waiting for cleanup')
        time.sleep(.05)


def login(page):
    request = page.request
    state = request.post(url+'/desktop/login', headers=origin).json()['state']
    assert request.get(url+'/callback?code=test&state='+state).ok
    assert request.post(url+'/desktop/claim/'+state, headers=origin).ok
    page.reload()
    page.wait_for_function("data?.owner==='123456789'")
    page.click('#cancel')


def exercise(page, root, db):
    def count(table, cond='1', *args):
        return db.execute('select count(*) from '+table+' where '+cond, args).fetchone()[0]

    def remove(owner, body, source=url):
        return page.request.post(url+'/api/privacy/delete', data=body,
                                 headers={'Origin': source, 'X-Library': owner})

    mode, requests = root/'mode', root/'requests'
    page.set_default_timeout(9000)
    page.goto(url)
    expect(page.locator('.signInActions .privacyLink')).to_have_attribute('href', policy)
    page.click('#cancel')
    assert not count('sqlite_master', "name='jb_devices'")
    assert not count('voice_sessions') and not count('jb_background')
    assert not (root/'link-status.txt').exists()
    page.evaluate("async()=>{await api('add?name=Original',new Int16Array(4800));await reload()}")
    guest = page.evaluate('data.owner')
    page.click('#settings')
    expect(page.locator('#privacyPolicy')).to_have_attribute('href', policy)
    page.click('#deleteData')
    expect(page.locator('#deleteScope')).to_have_count(0)
    expect(page.locator('#hostDeletion')).to_be_hidden()
    expect(page.locator('#submit')).to_be_disabled()
    page.check('#confirmDelete')
    page.click('#cancel')
    assert count('sounds') == 1
    login(page)
    assert not count('sessions', 'owner=?', guest)
    assert count('sounds', 'owner=? and author=?', uid, uid) == 1
    # A login should store just the protected device seed.
    secret = db.execute('select hex(secret) from voice_sessions').fetchone()[0]
    subprocess.run(['.\\node.exe', '-e',
                    "require('./voice').protect(Buffer.from(require('fs').readFileSync(0,'utf8'),'hex'),false)"
                    ".then(v=>require('assert').deepStrictEqual(Object.keys(JSON.parse(v)),['seed']))"],
                   input=secret, text=True, check=True)
    valid = dict(confirm='delete-my-data', scope='all')
    assert remove(uid, valid, 'https://example.invalid').status == 403
    assert remove('foreign', valid).status == 409
    assert remove(uid, dict(scope='all')).status == 400
    assert remove(uid, dict(valid, scope='guest')).status == 400
    assert not requests.exists()
    page.click('#settings')
    page.locator('#preferences').screenshot(path='johnboard-privacy-settings.png')
    page.click('#deleteData')
    expect(page.locator('#cancel')).to_be_focused()
    expect(page.locator('#submit')).to_be_disabled()
    page.locator('dialog').screenshot(path='johnboard-privacy-dialog.png')
    for width, height in [(320, 490), (390, 640), (666, 490), (1320, 830)]:
        page.set_viewport_size(dict(width=width, height=height))
        assert page.evaluate("dlg.scrollWidth<=dlg.clientWidth && el('body').scrollWidth<=el('body').clientWidth")
    with db:
        # Other account, shared audio, another active session, legacy and expired credentials.
        for key, who in [('other', 'foreign'), ('same', uid), ('expire', 'expired')]:
            db.execute('insert into sessions values(?,?,?,unixepoch()+500)', (key, who, 'Name'))
            db.execute('insert into voice_sessions values(?,?)', (key, b'secret'))
        db.execute("insert into jb_background values(1,'expire')")
        db.execute("update sessions set expires=unixepoch() where key='expire'")
        db.execute("insert into sounds(owner,id,digest) select 'foreign','shared',digest from sounds where owner=?", (uid,))
        for who in [uid, 'foreign']:
            db.execute("insert into prefs values(?,'fav',1,1)", (who,))
            db.execute('insert into jb_rooms values(?,?,?,?,?,?)', (who, who, 'id', 'code', 'room', b'dummy'))
            db.execute("insert into jb_clips(room,id,bytes) values(?,'sound',?)", (who, b'audio'))
    wait_for(lambda: not count('sessions', "key='expire'"))
    assert not count('voice_sessions', "session='expire'") and not count('jb_background')
    page.check('#confirmDelete')
    for status, message in [('old', 'Update JohnBoard Host'), ('offline', 'did not confirm'), ('relink', 'link Discord again')]:
        mode.write_text(status)
        page.click('#submit')
        expect(page.locator('#error')).to_contain_text(message)
        assert count('sessions', 'owner=?', uid) == 2
        assert count('sounds', 'owner=?', uid) == 1
    page.select_option('#deleteScope', 'local')
    expect(page.locator('#hostDeletion')).to_be_hidden()
    expect(page.locator('#submit')).to_be_disabled()
    page.select_option('#deleteScope', 'all')
    page.check('#confirmDelete')
    pending = page.request.post(url+'/desktop/login', headers=origin).json()['state']
    # Hold the last part of an upload until the account has disappeared.
    slow = http.client.HTTPConnection('127.0.0.1', 3929, timeout=5)
    sid = next(c['value'] for c in page.context.cookies() if c['name'] == 'sid')
    slow.request('POST', '/api/add?name=Late', b'\0\0',
                 {**origin, 'Cookie': 'sid='+sid,'X-Library': uid, 'Content-Length':'4',
                  'Content-Type':'application/octet-stream'})
    page.evaluate("localStorage.setItem('johnboard-volume','90');sessionStorage.setItem('serverBoard','test')")
    mode.write_text('ok')
    page.click('#submit')
    page.keyboard.press('Escape')
    expect(page.locator('#cancel')).to_be_disabled()
    expect(page.locator('#toast')).to_contain_text('and the host')
    assert page.evaluate("guest && !localStorage.getItem('johnboard-volume') && !sessionStorage.getItem('serverBoard')")
    slow.send(b'\0\0')
    assert slow.getresponse().status == 401
    slow.close()
    assert page.request.post(url+'/desktop/claim/'+pending, headers=origin).status == 403
    for table, field in [('sessions','owner'), ('prefs','person'), ('jb_rooms','owner'),
                         ('jb_clips','room'), ('sounds','owner')]:
        assert not count(table, field+'=?', uid)
        assert count(table, field+"='foreign'") == 1
    assert count('voice_sessions') == count('voice_sessions', "session='other'") == 1
    assert count('audio') == 1
    # A distinct guest can clear their data locally without contacting the host.
    page.evaluate("async()=>{await api('add?name=Guest',new Int16Array(4800).fill(2));await reload()}")
    assert count('audio') == 2
    page.click('#settings')
    page.click('#deleteData')
    page.check('#confirmDelete')
    page.click('#submit')
    expect(page.locator('#toast')).to_have_text('Your JohnBoard data was deleted on this PC.')
    assert count('audio') == 1
    login(page)
    page.click('#settings')
    page.click('#deleteData')
    page.select_option('#deleteScope', 'local')
    page.check('#confirmDelete')
    page.click('#submit')
    expect(page.locator('#toast')).to_have_text('Your JohnBoard data was deleted on this PC.')
    assert not count('sessions', 'owner=?', uid)
    assert requests.read_text().splitlines() == ['old', 'offline', 'relink', 'ok']
    # Legacy protected credentials are reduced to the key on first use.
    legacy = subprocess.check_output(['.\\node.exe','-e',
        "require('./voice').protect(JSON.stringify({seed:Buffer.alloc(32).toString('base64'),proof:'obsolete'}),true)"
        ".then(v=>process.stdout.write(v))"])
    with db:
        db.execute("insert into sessions values('legacy',?,'Legacy',unixepoch()+100)", (uid,))
        db.execute("insert into voice_sessions values('legacy',?)", (legacy,))
        db.execute("insert into sounds(owner,id) values(?,'local')", (uid,))
    headers = {**origin, 'X-Library':uid, 'Cookie':'sid=legacy'}
    assert page.request.post(url+'/api/voice/connect', headers=headers, data={}).json()['channels'] == []
    assert db.execute("select secret from voice_sessions where session='legacy'").fetchone()[0] != legacy
    assert page.request.post(url+'/logout',headers=headers).ok
    assert count('sounds','owner=?',uid)==1 and not count('voice_sessions',"session='legacy'")


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    root = Path(tmp)
    (root/'link-status.txt').write_text('old')
    db = sqlite3.connect(root/'library.db')
    db.executescript("""
      create table jb_devices(owner text primary key,secret blob);
      create table voice_sessions(session text primary key,secret blob);
      insert into voice_sessions values('abandoned',null);
      create table jb_background(slot integer primary key,session text);
      insert into jb_background values(1,'abandoned');
    """)
    env = dict(os.environ, DB=str(root/'library.db'), JB_DESKTOP='1', CLIENT_ID='fixture', BASE_URL=url, PORT='3929')
    server = subprocess.Popen(['.\\node.exe', '-r', './mock.cjs', '-e', fixture], env=env, stdout=subprocess.PIPE)
    try:
        assert server.stdout.readline().decode().strip() == url
        browser = pw.chromium.launch(channel='msedge')
        exercise(browser.new_page(), root, db)
        browser.close()
        print('Login cleanup, protected credentials, confirmation, host failure, session and library isolation passed.')
    finally:
        server.terminate()
        server.wait()
        db.close()
