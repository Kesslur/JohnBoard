"""Exercise the pinned player and Discord art with a local, synthetic library."""
import json
import os
import subprocess
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

url = 'http://127.0.0.1:3921'
room = dict(id='88', guild='55', server='Afterglow', channel='Lounge', name='Afterglow / Lounge',
            icon='a' * 32, banner='b' * 32)
names = ['Sparkle', 'Take two', 'Night drive', 'Applause', 'Rewind', 'High five', 'Drum roll', 'Encore']
items = [dict(id=str(i), name=names[i % 8] + (f' {i//8+1}' if i >= 8 else ''), icon='music',
              duration=4.9, color=i % 6, tags=['intro', 'reaction', 'effects'][i % 3],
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


def intercept(route):
    uri = urlparse(route.request.url)
    path = uri.path
    if route.request.url.startswith(url + '/'):
        if path == '/api/list':
            return route.fulfill(json=dict(owner='1', board=room['id'] if uri.query else '1', boards=[],
                                           name='Avery', items=items, version='1'))
        if path == '/api/voice/connect':
            return route.fulfill(json=dict(id='1', channels=[room]))
        if path.startswith('/api/'):
            return route.fulfill(body='1')
        return route.continue_()
    if uri.netloc == 'cdn.discordapp.com' and path.startswith(('/icons/', '/banners/')):
        assets.append(path)
        if '/56/' in path:
            return route.fulfill(status=404, body='')
        return route.fulfill(content_type='image/svg+xml', body=icon if path.startswith('/icons/') else banner)
    errors.append('Unexpected network request ' + uri.netloc)
    route.abort()


def check_header(page):
    assert page.evaluate('''() => {
      const boxes = ["status","stop","mute","volume","voice","search","account"]
        .map(id=>document.querySelector("header #"+id).getBoundingClientRect())
      return boxes.every((r,i)=>r.width>0 && r.height>0 && r.left>=0 && r.right<=innerWidth &&
        r.top>=0 && r.bottom<innerHeight/2 && boxes.slice(i+1).every(s=>
          s.left>=r.right || r.left>=s.right || s.top>=r.bottom || r.top>=s.bottom)) &&
        document.documentElement.scrollWidth<=innerWidth && !document.querySelector("footer")
    }'''), page.viewport_size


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
        page.goto(url)
        page.click('[data-room]')
        for selector in ['#serverIcon', '#serverBanner']:
            expect(page.locator('#hero ' + selector)).to_be_visible()
            page.wait_for_function('s=>document.querySelector(s).naturalWidth>0', arg=selector)
        assert any(p.startswith('/icons/55/' + room['icon']) for p in assets)
        assert any(p.startswith('/banners/55/' + room['banner']) for p in assets)
        for width, height in [(1320, 830), (950, 540), (780, 540), (390, 844)]:
            page.set_viewport_size(dict(width=width, height=height))
            page.evaluate('scrollTo(0,0)')
            check_header(page)
            if width in (1320, 780):
                page.screenshot(path='layout.png' if width == 1320 else 'layout-narrow.png')
            page.evaluate('scrollTo(0,900)')
            assert page.evaluate('scrollY') > 0
            check_header(page)
        page.click('#mute')
        expect(page.locator('#volume')).to_have_value('0')
        page.click('#mute')
        with page.expect_request('**/api/voice/play/**'):
            page.locator('.play').first.click()
        expect(page.locator('#status')).to_contain_text('Sparkle')
        with page.expect_request('**/api/voice/stop*'):
            page.click('#stop')
        expect(page.locator('#status')).to_contain_text('Ready')
        for guild, image in [('56', 'f' * 32), ('57', None), ('58', 'https://invalid.example/a')]:
            room.update(guild=guild, id=guild, server='Studio ' + guild, icon=image, banner=image)
            page.click('#voice')
            page.click('[data-room]')
            expect(page.locator('#hero small')).to_have_text(room['server'])
            page.wait_for_load_state('networkidle')
            expect(page.locator('#hero canvas')).to_be_visible()
            expect(page.locator('#hero #serverBanner, #hero #serverIcon').filter(visible=True)).to_have_count(0)
        assert any('/56/' in path for path in assets)
        assert all('/55/' in path or '/56/' in path for path in assets)
        assert not errors, errors
        browser.close()
        print('Pinned playback, responsive layout, server artwork and fallback checks passed.')
finally:
    server.terminate()
    server.wait()
