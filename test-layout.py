"""Exercise the pinned player and Discord art with a local, synthetic library."""
import json
import os
import subprocess
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

url = 'http://127.0.0.1:3921'
desktop_version = json.loads(Path('package.json').read_text())['version']
room = dict(id='88', guild='55', server='Afterglow', channel='Lounge', name='Afterglow / Lounge',
            icon='a' * 32, banner='b' * 32)
names = ['Sparkle', 'Take two', 'Night drive', 'Applause', 'Rewind', 'High five', 'Drum roll', 'Encore']
items = [dict(id=str(i), name=names[i % 8] + (f' {i//8+1}' if i >= 8 else ''), icon='music',
              duration=4.9 - i % 5 * .6, color=i % 6, fav=int(i % 7 == 1), recent=int(i < 3), editable=1,
              tags=['intro', 'reaction', 'effects'][i % 3],
              wave=json.dumps([(j * (13+i) % 79) + 4 for j in range(48)])) for i in range(72)]
icon = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect width="100" height="100" fill="#241052"/><circle cx="50" cy="48" r="27" fill="#ffa097"/>
<path d="M10 70L40 41L54 56L63 45L90 70Z" fill="#8159f5" stroke="#241052" stroke-width="5"/></svg>'''
banner = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 320">
<linearGradient id="d" x2="0" y2="1"><stop stop-color="#170e46"/><stop offset=".65" stop-color="#a04ece"/>
<stop offset="1" stop-color="#ffad98"/></linearGradient>
<rect width="960" height="320" fill="url(#d)"/><circle cx="652" cy="153" r="65" fill="#ffd6ad"/>
<path d="M0 130L210 92L377 170L508 148L671 200L817 106L960 169V320H0Z" fill="#58378e"/>
<path d="M0 221L262 185L478 241L579 208L673 232L883 165L960 209V320H0Z" fill="#321f6c"/>
<path d="M0 270L300 224L690 270L960 210V320H0Z" fill="#17123e"/></svg>'''
errors = []
assets = []
art = {}
changes = []
restart = []
plays = []
playback = {}
call = dict(connected=False)
leaves = []


def intercept(route):
    uri = urlparse(route.request.url)
    path = uri.path
    if route.request.url.startswith(url + '/'):
        if path == '/api/list':
            return route.fulfill(json=dict(owner='1', board=room['id'] if uri.query else '1', boards=[],
                                           name='Avery', items=items, version='1', call=call if uri.query else None,
                                           playback=playback or None))
        if path == '/api/voice/connect':
            info=dict(id='1', channels=[room])
            if room['guild']=='55':
                info['hostVersion']='1.6.0'
            return route.fulfill(json=info)
        if path == '/api/changes':
            changes.append(uri.query)
            if restart:
                return route.fulfill(status=restart.pop(), body='Host unavailable')
            return route.fulfill(json=dict(version='1', artwork=art.get('latest'), call=call, playback=playback or None))
        if path.startswith('/api/voice/play/'):
            plays.append(path)
            call.update(connected=True, leaveId='test-call')
            playback.update(id=f'test-clip-{len(plays)}',paused=False,remainingMs=4900)
            return route.fulfill(json=dict(call=call,playback=playback))
        if path in ('/api/voice/pause', '/api/voice/resume'):
            assert route.request.post_data_json == dict(channel=room['id'],playbackId=playback['id'])
            playback.update(paused=path.endswith('/pause'),remainingMs=3200)
            return route.fulfill(json=dict(playback=playback))
        if path == '/api/voice/stop':
            assert route.request.post_data_json == dict(playbackId=playback['id'])
            playback.clear()
            return route.fulfill(body='OK')
        if path == '/api/voice/leave':
            leaves.append(route.request.post_data_json)
            playback.clear()
            call.clear()
            call.update(connected=False)
            return route.fulfill(json=dict(left=True, call=call))
        if path.startswith('/api/'):
            return route.fulfill(body='1')
        return route.continue_()
    if uri.netloc == 'cdn.discordapp.com' and path.startswith(('/icons/', '/banners/')):
        assets.append(path)
        if '/56/' in path or ('/59/' in path and path.endswith('.webp')):
            return route.fulfill(status=404, body='')
        return route.fulfill(content_type='image/svg+xml', body=icon if path.startswith('/icons/') else banner)
    errors.append('Unexpected network request ' + uri.netloc)
    route.abort()


def check_layout(page, scrolled=False):
    # Action buttons must remain reachable when the long list scrolls.
    layout = page.evaluate("""scrolled => {
      const box = selector => document.querySelector(selector).getBoundingClientRect()
      const hasLeave = !document.getElementById('leaveVoice').hidden
      const selectors = ['#status','#pause','#mute','#volume','#voice',...(hasLeave?['#leaveVoice']:[])]
      const controls = selectors.map(box)
      const problems = []
      function separate(selectors) {
        const rects = selectors.map(box)
        rects.forEach((r,i) => {
          if (!r.width || !r.height || r.left<0 || r.right>innerWidth)
            problems.push('Offscreen '+selectors[i])
          rects.forEach((s,j) => {
            if (i<j && s.left<r.right && s.right>r.left && s.top<r.bottom && s.bottom>r.top)
              problems.push('Overlap '+selectors[i]+' and '+selectors[j])
          })
        })
      }
      separate(selectors)
      if (controls.some(r=>r.top<0 || r.bottom>innerHeight))
        problems.push('Player is offscreen')
      for (const id of ['pause','mute','volume','voice','settings','maximize',...(hasLeave?['leaveVoice']:[])]) {
        const button=document.getElementById(id), p=button.getBoundingClientRect()
        if(!button.contains(document.elementFromPoint(p.x+p.width/2,p.y+p.height/2)))problems.push('Covered button '+id)
      }
      const center=box('.brand')
      if(Math.abs(center.left+center.width/2-innerWidth/2)>2)problems.push('Title not centered')
      if(box('#hero').width>900.5 || box('#hero').width!==box('#grid').width)problems.push('Card alignment')
      if(innerWidth>=700 && Math.abs(box('#hero').height-224)>1)problems.push('Unexpected player height')
      if (!scrolled) {
        separate(['.libraries button:not([hidden])','.brand img','#settings','#minimize','#maximize','#closeWindow',
          ...(innerWidth>480?['.brand']:[]),...(innerWidth>560?['#version']:[])])
        separate(['#search','#filter','#untagged','#sort','#nav'])
        separate(['#listTitle','#count','#add'])
        separate(['#add svg','#dropTitle','#addLabel'])
        if (box('#filters').bottom>box('#add').top || box('#add').bottom>box('#grid').top)
          problems.push('File drop target outside the library header')
        for (const id of ['add','dropTitle','dropHint','addLabel','untagged']) {
          const node=document.getElementById(id)
          if(node.scrollWidth>node.clientWidth)problems.push('Truncated '+id)
        }
        separate(['article .play','article .preview','article [data-fav]','article .more'])
        if (box('#hero').bottom>box('#filters').top || box('#filters').bottom>box('#grid').top)
          problems.push('Library sections overlap')
        if (box('#grid article').bottom>box('#grid article:nth-of-type(2)').top)
          problems.push('Sounds should occupy separate rows')
      }
      if (document.documentElement.scrollWidth>innerWidth || document.querySelector('aside,footer'))
        problems.push('Unexpected page width, sidebar or footer')
      return problems
    }""", scrolled)
    assert not layout, (page.viewport_size, layout)


def check_untagged(page):
    original = items[:]
    # Include blank legacy fields and a real tag with the same name as the filter.
    samples = [('Rain', ''), ('Breeze', '  , , '), ('Rain two', None),
               ('Drum', 'intro, reaction'), ('Named', 'untagged'), ('Voice', 'reaction')]
    items[:] = [dict(original[i], name=name, tags=tags, fav=int(i in (1, 3)), recent=int(i in (2, 4)))
                for i, (name, tags) in enumerate(samples)]
    page.evaluate('reload()')
    toggle = page.locator('#untagged')
    names = page.locator('#grid .clip b')
    expect(toggle.locator('em')).to_have_text('3')
    expect(page.locator('#serverStats')).to_contain_text('3 tags')
    page.locator('#tagList [title="Untagged"]').click()
    expect(names).to_have_text(['Named'])
    toggle.press('Space')
    expect(names).to_have_text(['Rain', 'Breeze', 'Rain two'])
    expect(page.locator('#tagList [aria-pressed=true]')).to_have_count(0)
    page.select_option('#sort', index=1)
    expect(names).to_have_text(['Breeze', 'Rain', 'Rain two'])
    page.fill('#query', 'rain')
    expect(toggle.locator('em')).to_have_text('2')
    expect(names).to_have_text(['Rain', 'Rain two'])
    for view, name in [(1, 'Breeze'), (2, 'Rain two')]:
        page.click(f'[data-view="{view}"]')
        expect(names).to_have_text([name])
        expect(toggle.locator('em')).to_have_text('1')
    page.click('[data-view="0"]')
    expect(names).to_have_count(len(samples))
    expect(toggle).to_have_attribute('aria-pressed', 'false')
    page.click('#tagList [title="Reaction"]')
    page.click('#tagList [title="Intro"]')
    expect(names).to_have_text(['Drum'])
    page.click('#filter')
    page.click('#body .untagged em')
    expect(page.locator('#body [data-index][aria-pressed=true]')).to_have_count(0)
    page.click('#cancel')
    expect(names).to_have_text(['Drum'])
    page.click('#filter')
    page.click('#body .untagged')
    page.click('#submit')
    expect(toggle).to_have_attribute('aria-pressed', 'true')
    expect(names).to_have_count(3)
    page.click('#filter')
    page.click('#body [data-index]')
    expect(page.locator('#body .untagged')).to_have_attribute('aria-pressed', 'false')
    page.click('#clear')
    page.click('#submit')
    expect(names).to_have_count(len(samples))
    items[:] = original
    page.evaluate('reload()')


def check_tag_editor(page):
    original = items[:]
    labels = ['ArCaDe', 'game night', 'a' * 200, '<b>bonus</b>'] + [f'Take {i}' for i in range(60)]
    items[:] = [dict(original[i], tags=label) for i, label in enumerate(labels)]
    page.evaluate('reload()')
    page.locator('.more').first.click()
    expect(page.locator('#tagChoices [aria-pressed=true]')).to_have_text('Arcade')
    expect(page.locator('#tagChoices b')).to_have_count(0)
    expect(page.locator('#tagChoices button')).to_have_count(len(labels))
    for w, h in [(320, 490), (390, 540), (950, 540), (1100, 720)]:
        page.set_viewport_size(dict(width=w, height=h))
        expect(page.locator('#submit')).to_be_in_viewport(ratio=1)
        assert page.evaluate("dlg.scrollWidth<=dlg.clientWidth && el('body').scrollWidth<=el('body').clientWidth")
    page.click('#tagChoices [title="' + 'A' + 'a' * 199 + '"]')
    expect(page.locator('#tagError')).to_contain_text('200 characters')
    expect(page.locator('#tagChoices [aria-pressed=true]')).to_have_count(1)
    page.click('#newTag')
    page.fill('#tags', 'b' * 200)
    page.click('#submit')
    expect(page.locator('#tagError')).to_be_visible()
    expect(page.locator('#tags')).to_be_focused()
    page.press('#tags', 'Escape')
    expect(page.locator('#tags')).to_be_hidden()
    expect(page.locator('#tagChoices [aria-pressed=true]')).to_have_text('Arcade')
    page.click('#cancel')
    items[:] = original
    page.evaluate('reload()')


def check_filters(page):
    rows = page.locator('#grid article')
    expect(page.locator('#filters #nav [data-view]')).to_have_count(3)
    page.fill('#filters #search input','Night drive 4')
    expect(rows).to_have_count(1)
    expect(rows).to_contain_text('Night drive 4')
    page.fill('#query','')
    page.click('#filters #nav [data-view="1"]')
    expect(rows).to_have_count(sum(it['fav'] for it in items))
    rows.first.locator('[data-fav]').click()
    expect(rows).to_have_count(sum(it['fav'] for it in items)-1)
    page.click('#nav [data-view="2"]')
    expect(rows).to_have_count(3)
    page.click('#nav [data-view="0"]')
    page.click('#filters #tagList [data-tag]')
    expect(rows).to_have_count(24)
    page.click('#filters #filter')
    page.click('#clear')
    page.click('#submit')
    expect(rows.nth(24)).to_be_attached()
    page.select_option('#sort',index=1)
    expect(rows.first).to_contain_text('Applause')
    page.select_option('#sort',index=0)
    expect(page.locator('#hero h1')).to_have_text(room['server'])


def check_voice_prompt(page):
    # A signed-in user can be in a server with JohnBoard without being in voice.
    connect = '**/api/voice/connect'
    state = dict(id='1', channels=[])
    page.route(connect, lambda route: route.fulfill(json=state))
    page.goto(url)
    expect(page.get_by_role('dialog', name='Join a voice channel in Discord')).to_be_visible()
    expect(page.locator('#voiceWait')).to_contain_text('Avery')
    expect(page.locator('#voiceGuide')).to_contain_text('automatically')
    expect(page.locator('dialog .invite')).to_be_hidden()
    page.locator('#voiceWait bdi').evaluate("label=>label.textContent='W'.repeat(32)")
    for width, height in [(1320,830), (666,490), (360,640)]:
        page.set_viewport_size(dict(width=width, height=height))
        for selector in ['#dialogTitle','#cancel','#voiceWait','#refreshVoice','#voiceSetup summary']:
            expect(page.locator(selector)).to_be_in_viewport(ratio=1)
        assert page.evaluate("""() => {
          const box=id=>el(id).getBoundingClientRect()
          return dlg.scrollWidth===dlg.clientWidth && box('dialogTitle').right<=box('cancel').left &&
            el('refreshVoice').scrollWidth<=el('refreshVoice').clientWidth &&
            document.querySelector('#voiceWait bdi').getBoundingClientRect().right<box('refreshVoice').left &&
            box('voiceWait').bottom<=box('voiceSetup').top
        }"""), (width, height)
    page.locator('#voiceSetup summary').focus()
    page.keyboard.press('Enter')
    expect(page.locator('dialog .invite')).to_be_visible()
    with page.expect_response(connect):
        page.click('#refreshVoice')
    expect(page.locator('#refreshVoice')).to_be_enabled()
    expect(page.locator('#voiceSetup[open] .invite')).to_be_visible()
    # An actionable host error replaces the waiting prompt, including its invite.
    state['reason']='JohnBoard needs Speak in this channel.'
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(page.locator('#body')).to_contain_text(state['reason'])
    expect(page.locator('#voiceSetup,#voiceWait')).to_have_count(0)
    state.update(relink=True, offline=True, reason='Sign in with Discord again to enable voice.')
    page.click('#refreshVoice')
    expect(page.locator('#refreshVoice')).to_have_text('Link Discord')
    expect(page.locator('dialog .invite')).to_have_count(0)
    page.keyboard.press('Escape')
    expect(page.locator('dialog')).to_be_hidden()
    state.clear()
    state.update(id='1', channels=[])
    page.set_viewport_size(dict(width=1320, height=830))
    page.click('#voice')
    expect(page.locator('#voiceWait')).to_be_visible()
    page.unroute(connect)
    # No focus change, invite or manual refresh. The next poll discovers the room.
    expect(page.locator('[data-room]')).to_be_visible(timeout=7500)
    expect(page.locator('#dialogTitle')).to_have_text('Your voice channel')
    expect(page.locator('#voiceWait,#voiceSetup,dialog .invite')).to_have_count(0)
    assert not plays


server = subprocess.Popen([str(Path('node.exe').resolve()), 'server.js'], stdout=subprocess.PIPE,
                          env=dict(os.environ, BASE_URL=url, DB=':memory:', PORT='3921'))
try:
    assert server.stdout.readline().decode().strip() == url
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge')
        page = browser.new_page(viewport=dict(width=1320, height=830))
        page.set_default_timeout(5000)
        page.route('**/*', intercept)
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.add_init_script('''window.chrome.webview = {
          addEventListener(_,cb){this.receive = cb},
          postMessage(msg){
            if(msg==='updates:status'||msg==='updates:later') this.receive({data:'update|current|VERSION|'})
            if(msg==='preferences:status') this.receive({data:'preferences|on|on|'})
            if(msg==='window:status') this.receive({data:'window|normal'})
          }
        }'''.replace('VERSION',desktop_version))
        check_voice_prompt(page)
        page.click('[data-room]')
        expect(page.locator('.topbar #version')).to_contain_text(desktop_version)
        expect(page.locator('#hero h1')).to_have_text(room['server'])
        for selector in ['#serverIcon', '#serverBanner']:
            expect(page.locator('#hero ' + selector)).to_be_visible()
            page.wait_for_function('s=>document.querySelector(s).naturalWidth>0', arg=selector)
        assert any(p.startswith('/icons/55/' + room['icon']) for p in assets)
        assert any(p.startswith('/banners/55/' + room['banner']) for p in assets)
        for width, height in [(1320, 830), (950, 540), (780, 540), (666,490), (390, 844)]:
            page.set_viewport_size(dict(width=width, height=height))
            page.evaluate('scrollTo(0,0)')
            check_layout(page)
            if width in (1320, 780):
                page.screenshot(path='layout.png' if width == 1320 else 'layout-narrow.png')
            page.click('#settings')
            expect(page.locator('#settingsBackdrop')).to_be_visible()
            expect(page.locator('#preferences [role=switch]')).to_have_count(2)
            assert page.evaluate("""() => {
              const box=s=>document.querySelector(s).getBoundingClientRect()
              const panel=box('#preferences'), backdrop=box('#settingsBackdrop')
              return panel.top===box('.topbar').bottom && panel.bottom<=innerHeight &&
                panel.left>=0 && panel.right<=innerWidth && panel.width<=480 &&
                backdrop.top===panel.top && backdrop.bottom===innerHeight &&
                document.querySelector('.settingsBody').scrollWidth<=document.querySelector('.settingsBody').clientWidth
            }"""), (width, height)
            if width in (1320, 666, 390):
                page.screenshot(path=f'layout-settings-{width}.png')
            page.locator('#checkAtStartup').scroll_into_view_if_needed()
            expect(page.locator('#checkAtStartup')).to_be_in_viewport(ratio=1)
            expect(page.locator('#done')).to_be_in_viewport(ratio=1)
            if width==1320:
                # Clicking where Play normally lives dismisses the panel without playing.
                rect=page.locator('.play').first.bounding_box()
                page.mouse.click(rect['x']+10,rect['y']+10)
                assert not plays
            else:
                page.click('#done')
            expect(page.locator('#preferences')).to_be_hidden()
            expect(page.locator('#settings')).to_be_focused()
            page.evaluate('scrollTo(0,900)')
            assert page.evaluate('scrollY') > 0
            before=page.evaluate('scrollY')
            page.click('#settings')
            page.keyboard.press('Escape')
            assert page.evaluate('scrollY')==before
            check_layout(page, scrolled=True)
            if width == 780:
                page.screenshot(path='layout-scroll.png')
            # Startup checks can finish after the listener scrolls down a long library.
            page.evaluate("""v=>window.chrome.webview.receive({
              data:'update|available|'+v+'|9.9.9|'+'Long release notes\\n'.repeat(20)
            })""", desktop_version)
            expect(page.locator('#installUpdate')).to_be_in_viewport(ratio=1)
            check_layout(page, scrolled=True)
            page.click('#updateLater')
            expect(page.locator('#updateDock')).to_be_hidden()
            check_layout(page, scrolled=True)
        page.set_viewport_size(dict(width=1100, height=720))
        page.evaluate('scrollTo(0,0)')
        check_untagged(page)
        check_tag_editor(page)
        check_filters(page)
        page.locator('#volume').focus()
        page.keyboard.press('ArrowLeft')
        expect(page.locator('#volumeValue')).to_have_text('69%')
        page.click('#mute')
        expect(page.locator('#volume')).to_have_value('0')
        page.click('#mute')
        expect(page.locator('#volume')).to_have_value('69')
        leave = page.locator('#leaveVoice')
        expect(leave).to_be_hidden()
        pause = page.locator('#pause')
        expect(pause).to_be_disabled()
        expect(pause).to_have_css('background-color','rgba(0, 0, 0, 0)')
        expect(pause.locator('b')).to_have_text('Pause')
        with page.expect_request('**/api/voice/play/**'):
            page.locator('.play').first.click()
        expect(page.locator('#status')).to_contain_text('Sparkle')
        expect(leave).to_be_visible()
        expect(leave.locator('svg')).to_be_visible()
        expect(pause).to_be_enabled()
        expect(pause).to_have_css('background-color','rgba(0, 0, 0, 0)')
        pause.hover()
        expect(pause).to_have_css('background-color','rgba(255, 255, 255, 0.07)')
        pause.click()
        expect(pause.locator('b')).to_have_text('Resume')
        expect(page.locator('#status')).to_have_text('Paused · Sparkle')
        page.mouse.move(1,1)
        expect(pause).to_have_css('background-color','rgba(0, 0, 0, 0)')
        check_layout(page)
        page.evaluate('scheduleRefresh(0)')
        pause.click()
        expect(pause.locator('b')).to_have_text('Pause')
        expect(page.locator('#status')).to_have_text('Discord · Sparkle')
        assert not playback['paused'] and len(plays)==1
        with page.expect_request('**/api/voice/stop*'):
            page.keyboard.press('Escape')
        expect(page.locator('#status')).to_have_text('In voice')
        assert not leaves
        for width, height in [(1320, 830), (780, 540), (666, 490), (570, 600), (390, 844)]:
            page.set_viewport_size(dict(width=width, height=height))
            page.evaluate('scrollTo(0,0)')
            check_layout(page)
            if width in (1320, 666, 390):
                page.screenshot(path=f'layout-call-{width}.png')
            page.evaluate('scrollTo(0,900)')
            check_layout(page, scrolled=True)
        page.set_viewport_size(dict(width=1100, height=720))
        page.fill('#query','Sparkle')
        # A hidden or reopened window must recover ownership from the host.
        page.evaluate('destination.call=undefined;status();scheduleRefresh(0)')
        expect(leave).to_be_visible()
        # A refused request must not claim success or discard the board.
        page.route('**/api/voice/leave*',lambda route: route.fulfill(status=409,body='Call changed.'),times=1)
        leave.click()
        expect(page.locator('#toast')).to_have_text('Call changed.')
        expect(leave).to_be_enabled()
        expect(page.locator('#status')).to_have_text('In voice')
        leave.click()
        expect(leave).to_be_hidden()
        expect(page.locator('#status')).to_contain_text('Ready')
        expect(page.locator('#query')).to_have_value('Sparkle')
        assert len(plays)==1 and leaves==[dict(channel='88',leaveId='test-call')]
        page.fill('#query','')
        # Other members can play but cannot force a disconnect.
        call.update(connected=True)
        page.evaluate('scheduleRefresh(0)')
        expect(page.locator('#status')).to_have_text('In voice')
        expect(leave).to_be_hidden()
        call.update(connected=False)
        page.evaluate('scheduleRefresh(0)')
        expect(page.locator('#status')).to_have_text('Ready for Discord')
        # Ignore catalog data from before Leave, even on the same channel.
        page.evaluate("updateCall(destination,{connected:true,leaveId:'old'},callEpoch-1)")
        expect(leave).to_be_hidden()
        # The caller retains Leave when another device replaces their paused sound.
        page.locator('.play').first.click()
        pause.click()
        expect(pause.locator('b')).to_have_text('Resume')
        playback.clear()
        page.evaluate('scheduleRefresh(0)')
        expect(pause).to_be_disabled()
        expect(leave).to_be_visible()
        expect(page.locator('#status')).to_have_text('In voice')
        # A late acknowledgement must never pause a newer clip or reset its end timer.
        pending = []
        page.route('**/api/voice/pause*',lambda route: pending.append(route),times=1)
        page.locator('.play').first.click()
        expect(pause).to_be_enabled()
        late = dict(playback,paused=True)
        with page.expect_request('**/api/voice/pause*'):
            pause.click()
        expect(pause).to_be_disabled()
        with page.expect_request('**/api/voice/stop*'):
            page.keyboard.press('Escape')
        page.locator('.play').nth(1).click()
        expect(pause).to_be_enabled()
        with page.expect_response('**/api/voice/pause*'):
            pending.pop().fulfill(json=dict(playback=late))
        expect(page.locator('#status')).to_have_text('Discord · Take two')
        assert page.evaluate('!paused&&!pausePending&&!!timer&&discordClip.id')==playback['id']!=late['id']
        # If the host paused but the reply was lost, reconcile from the catalog.
        def missing_reply(route):
            playback.update(paused=True)
            route.fulfill(status=503,body='Host unavailable')
        page.route('**/api/voice/pause*',missing_reply,times=1)
        pause.click()
        expect(pause.locator('b')).to_have_text('Resume',timeout=2000)
        expect(pause).to_be_enabled()
        with page.expect_request('**/api/voice/stop*'):
            page.keyboard.press('Escape')
        # Losing the call must clear an active clip before the local timer ends.
        page.locator('.play').first.click()
        expect(leave).to_be_visible()
        page.wait_for_function('!pendingPlay')
        call.clear()
        call.update(connected=False)
        page.evaluate('scheduleRefresh(0)')
        expect(leave).to_be_hidden(timeout=2000)
        expect(page.locator('article.playing')).to_have_count(0)
        for guild, image in [('56', 'f' * 32), ('57', None), ('58', 'https://invalid.example/a')]:
            room.update(guild=guild, id=guild, server='Studio ' + guild, icon=image, banner=image)
            page.click('#voice')
            page.click('[data-room]')
            expect(page.locator('#hero h1')).to_have_text(room['server'])
            page.wait_for_load_state('networkidle')
            expect(page.locator('#hero canvas')).to_be_visible()
            expect(page.locator('#hero #serverBanner, #hero #serverIcon').filter(visible=True)).to_have_count(0)
        assert any('/56/' in path for path in assets)
        assert all('/55/' in path or '/56/' in path for path in assets)
        # A legacy host supplies no artwork. A rolling host update must
        # hydrate the same open library with no manual reconnect or join.
        room.update(guild='59',id='59',icon=None,banner=None,server='Studio')
        page.click('#voice')
        page.click('[data-room]')
        expect(page.locator('#hero h1')).to_have_text(room['server'])
        page.click('#settings')
        expect(page.locator('#artStatus')).to_contain_text('check for updates')
        expect(page.locator('#account')).to_contain_text('Avery')
        page.click('#done')
        restart.extend([503, 503])
        page.fill('#query', 'sparkle')
        prior_plays = len(plays)
        art['latest']=dict(guild='59',icon='a_'+'1'*32,banner='2'*32,hostVersion='1.5.0')
        expect(page.locator('#status')).to_have_text('Reconnecting…',timeout=9000)
        expect(page.locator('#add')).to_be_disabled()
        page.locator('.play').first.click()
        expect(page.locator('#serverIcon')).to_be_visible(timeout=16000)
        expect(page.locator('#status')).to_have_text('Ready for Discord')
        expect(page.locator('#add')).to_be_enabled()
        expect(page.locator('#query')).to_have_value('sparkle')
        assert len(plays)==prior_plays
        page.fill('#query', '')
        expect(page.locator('#serverBanner')).to_be_visible()
        assert changes[-1]=='art=1&version=1&room=59',changes[-1]
        assert page.locator('#serverBanner').get_attribute('src').endswith('.png?size=1024')
        assert len([p for p in assets if '/59/' in p])==4
        page.click('#settings')
        expect(page.locator('#artStatus')).to_have_text('Host v1.5.0 · Icon and banner loaded.')
        page.click('#done')
        art['latest'].pop('banner')
        expect(page.locator('#serverBanner')).to_be_hidden(timeout=8000)
        expect(page.locator('#serverIcon')).to_be_visible()
        assert len([p for p in assets if '/59/' in p])==4
        page.evaluate("updateArtwork(destination,{guild:'60',icon:'b'.repeat(32)})")
        assert '/59/' in page.locator('#serverIcon').get_attribute('src')
        room.update(icon='2'*32,banner='3'*32)
        page.click('#settings')
        page.click('#refreshArt')
        expect(page.locator('#serverBanner')).to_be_visible()
        assert room['banner'] in page.locator('#serverBanner').get_attribute('src')
        page.click('#done')
        art.clear()
        # A server denying access must immediately close the selected library.
        restart.append(409)
        expect(page.locator('[data-room]')).to_be_visible(timeout=9000)
        expect(page.locator('#serverIcon')).to_be_hidden()
        assert page.evaluate('destination===null')
        page.click('[data-room]')
        expect(page.locator('#hero h1')).to_have_text(room['server'])
        page.click('#voice')
        page.click('#personal')
        expect(page.locator('#peers')).to_be_visible()
        expect(page.locator('#hero canvas')).to_be_visible()
        expect(page.locator('#hero h1')).to_have_text('Personal library')
        expect(page.locator('#grid article').first).to_be_visible()
        expect(page.locator('#volume')).to_have_value('69')
        check_layout(page)
        page.evaluate("""() => {
          data.items[0].name = 'A'.repeat(60)
          data.items[0].tags = Array.from({length:28},(_,i)=>'tag'+i).join(', ')
          render()
        }""")
        for width in [1320,780,666,620,550,520,390]:
            page.set_viewport_size(dict(width=width, height=820))
            check_layout(page)
            assert page.locator('#tagList').bounding_box()['height'] <= 66
        assert not errors, errors
        browser.close()
        print('Server header, filters, sound rows, playback and personal library checks passed.')
finally:
    server.terminate()
    server.wait()
