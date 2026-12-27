"""Use the real file picker flow with in-memory libraries and an offline host."""
import io
import os
from pathlib import Path
import struct
import subprocess
from urllib.parse import parse_qs, urlsplit
import wave
from playwright.sync_api import expect, sync_playwright

base = 'http://127.0.0.1:3922'


def clip(name, polarity=1, extra=False):
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as output:
        output.setparams((1, 2, 44100, 0, 'NONE', 'NONE'))
        output.writeframes(b''.join(struct.pack('<h', polarity * (8500 if i % 101 == 0 else 0))
                                    for i in range(15000)))
    audio = buf.getvalue()
    if extra:
        # Different container metadata, identical samples.
        audio = audio[:4] + struct.pack('<I', len(audio) + 4) + audio[8:12] + b'JUNK\x04\0\0\0test' + audio[12:]
    return dict(name=name, mimeType='audio/wav', buffer=audio)


def upload(page, files, name='', tags=''):
    page.click('#add')
    page.set_input_files('#files', files)
    if name:
        page.fill('#name', name)
    if tags:
        page.fill('#tags', tags)
    page.click('#submit')
    page.wait_for_function("!dlg.open || !!document.querySelector('#importReport')")


def login(page):
    loc = page.request.get(base + '/login', max_redirects=0).headers['location']
    state = parse_qs(urlsplit(loc).query)['state'][0]
    page.goto(base + '/callback?code=test&state=' + state)
    page.wait_for_selector('[data-room]')
    page.click('[data-room]')
    page.wait_for_function("data.board==='88' && !dlg.open")


server = subprocess.Popen([str(Path('node.exe').resolve()), '-r', './mock.cjs', 'server.js'],
                          env=dict(os.environ, CLIENT_ID='fixture', DB=':memory:', PORT='3922', BASE_URL=base),
                          stdout=subprocess.PIPE)
try:
    assert server.stdout.readline().decode().strip() == base
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge')
        page = browser.new_page(viewport={'width': 950, 'height': 600})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(12000)
        page.goto(base)
        page.click('#cancel')
        original = clip('Original.wav')
        copy = clip('Different name.wav', extra=True)
        other = clip('Original.wav', polarity=-1)
        broken = dict(name='Bad file.wav', mimeType='audio/wav', buffer=b'invalid')
        upload(page, [original], 'First clip', 'keep this')
        expect(page.locator('article')).to_have_count(1)
        page.click('[data-fav]')
        page.wait_for_selector('[data-fav][aria-pressed=true]')
        page.fill('#query', 'hidden by filter')
        upload(page, [copy], 'Do not overwrite', 'other')
        expect(page.locator('.importCounts')).to_have_text('0 added · 1 duplicate skipped')
        expect(page.locator('.duplicate')).to_contain_text('First clip')
        page.click('[data-show]')
        expect(page.locator('article')).to_have_count(1)
        expect(page.locator('article')).to_contain_text('Keep this')
        expect(page.locator('[data-fav]')).to_have_attribute('aria-pressed', 'true')
        assert not page.locator('.playing').count()
        upload(page, [other, copy, clip('Same batch.wav', -1), broken])
        expect(page.locator('.importCounts')).to_have_text('1 added · 2 duplicates skipped · 1 failed')
        expect(page.locator('.duplicate')).to_have_count(2)
        expect(page.locator('.invalid')).to_contain_text('Bad file.wav')
        expect(page.locator('article')).to_have_count(2)
        if os.environ.get('JB_IMPORT_PREVIEW'):
            page.locator('dialog').screenshot(path=os.environ['JB_IMPORT_PREVIEW'])
        page.set_viewport_size(dict(width=390, height=540))
        expect(page.locator('dialog #cancel')).to_be_in_viewport()
        assert page.evaluate('dlg.scrollWidth<=dlg.clientWidth')
        page.click('#cancel')
        page.route('**/api/voice/connect', lambda r: r.fulfill(json=dict(
            id='1', channels=[dict(id='88', guild='55', server='Example', channel='Lounge', name='Example / Lounge')])))
        login(page)
        upload(page, [original, copy])
        expect(page.locator('.importCounts')).to_have_text('1 added · 1 duplicate skipped')
        page.click('#cancel')
        upload(page, [other])
        expect(page.locator('article')).to_have_count(2)
        # Same server, another channel with the older host protocol.
        page.evaluate("destination.id='89'")
        upload(page, [copy])
        expect(page.locator('.importCounts')).to_have_text('0 added · 1 duplicate skipped')
        page.click('#cancel')
        assert page.evaluate('data.items.length') == 2
        assert not errors, errors
        browser.close()
        print('Import UI, metadata, hidden matches, mixed batches, server and legacy checks passed.')
finally:
    server.terminate()
    server.wait()
