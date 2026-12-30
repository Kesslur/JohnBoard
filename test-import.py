"""Exercise the file picker and operating-system file drops on isolated libraries."""
import io
import os
from pathlib import Path
import struct
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit
import wave
from playwright.sync_api import expect, sync_playwright

base = 'http://127.0.0.1:3922'


def clip(name, polarity=1, extra=False):
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as output:
        output.setparams((1, 2, 44100, 0, 'NONE', 'NONE'))
        output.writeframes(b''.join(struct.pack('<h', polarity * (6000 if i % 101 == 0 else 0))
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
        page.click('#newTag')
        page.fill('#tags', tags)
    page.click('#submit')
    page.wait_for_function("!dlg.open || !!document.querySelector('#importReport')")


def drop(page, files, target='#add', cancel=False, during=None):
    """The browser builds the FileList from actual temporary files."""
    session = page.context.new_cdp_session(page)
    try:
        with TemporaryDirectory(prefix='JohnBoardDrop-') as temp:
            paths = []
            for file in files:
                path = Path(temp) / file['name']
                path.write_bytes(file['buffer'])
                paths.append(str(path))
            box = page.locator(target)
            box.scroll_into_view_if_needed()
            bounds = box.bounding_box()
            event = dict(x=bounds['x']+bounds['width']/2, y=bounds['y']+bounds['height']/2,
                         data=dict(items=[], files=paths, dragOperationsMask=1))
            for phase in ['dragEnter', 'dragOver']:
                session.send('Input.dispatchDragEvent', dict(event, type=phase))
            if target == '#add' or target.startswith('#add '):
                expect(page.locator('#dropTitle')).to_contain_text('Release')
                expect(page.locator('#dropHint')).to_have_text(page.locator('h1').inner_text())
            session.send('Input.dispatchDragEvent', dict(event, type='dragCancel' if cancel else 'drop'))
            expect(page.locator('#dropTitle')).to_have_text('Drop sounds here')
            if during:
                during(page)
            page.wait_for_function("!importJob")
    finally:
        session.detach()


def login(page):
    loc = page.request.get(base + '/login', max_redirects=0).headers['location']
    state = parse_qs(urlsplit(loc).query)['state'][0]
    page.goto(base + '/callback?code=test&state=' + state)
    page.wait_for_selector('[data-room]')
    page.click('[data-room]')
    page.wait_for_function("data.board==='88' && !dlg.open")


def check_tag_picker(page):
    shared = page.locator('article:has-text("Shared take")')
    pressed = page.locator('#tagChoices [aria-pressed=true]')
    page.click('#untagged')
    shared.locator('.more').click()
    expect(page.locator('#tags')).to_be_hidden()
    expect(page.locator('#tagChoices button')).to_have_text(['Arcade', 'Game night', 'Music'])
    expect(pressed).to_have_count(0)
    page.click('#tagChoices [title="Arcade"]')
    page.press('#tagChoices [title="Game night"]', 'Space')
    expect(pressed).to_have_count(2)
    page.click('#submit')
    expect(shared).to_have_count(0)
    page.click('#untagged')
    expect(shared).to_contain_text('Arcade · Game night')
    shared.locator('.more').click()
    expect(pressed).to_have_text(['Arcade', 'Game night'])
    page.click('#clearTags')
    expect(pressed).to_have_count(0)
    page.click('#cancel')
    shared.locator('.more').click()
    expect(pressed).to_have_count(2)
    page.click('#tagChoices [title="Arcade"]')
    page.click('#newTag')
    page.fill('#tags', 'GAME NIGHT,  Music, New take, new TAKE')
    page.click('#addTag')
    expect(pressed).to_have_text(['Game night', 'Music', 'New take'])
    page.click('#submit')
    expect(shared).to_contain_text('Game night · Music · New take')
    shared.locator('.more').click()
    page.click('#clearTags')
    page.click('#submit')
    expect(shared.locator('small')).not_to_contain_text('Game night')
    expect(page.locator('#tagList [title="New take"]')).to_have_count(0)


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
        drop(page, [original], target='#empty')
        drop(page, [original], cancel=True)
        assert page.url.startswith(base) and not page.evaluate('dlg.open||data.items.length')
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
        page.click('#tagList [data-tag]')
        drop(page, [clip('Bell.take 2.wav', 2), clip('Bounce & tap.wav', -2)], '#add #addLabel')
        expect(page.locator('#toast')).to_have_text('2 sounds added.')
        expect(page.locator('dialog')).to_be_hidden()
        expect(page.locator('article')).to_have_count(4)
        assert page.evaluate("data.items.filter(a=>!a.tags).map(a=>a.name).sort()") == [
            'Bell.take 2', 'Bounce & tap', 'Original']
        page.click('#untagged')
        expect(page.locator('#untagged em')).to_have_text('3')
        expect(page.locator('article')).to_have_count(3)
        page.click('#add')
        expect(page.locator('#tags')).to_be_hidden()
        expect(page.locator('#tagChoices [aria-pressed=true]')).to_have_count(0)
        expect(page.locator('#tagChoices button')).to_have_text(['Keep this'])
        page.click('#cancel')
        page.click('#untagged')
        expect(page.locator('article')).to_have_count(4)
        drop(page, [clip('Another name.wav', 2), broken, clip('New sound.wav', 3)])
        expect(page.locator('.importCounts')).to_have_text('1 added · 1 duplicate skipped · 1 failed')
        expect(page.locator('.duplicate')).to_contain_text('Bell.take 2')
        expect(page.locator('.invalid')).to_contain_text('Bad file.wav')
        page.click('#cancel')
        assert not page.locator('.playing').count()
        page.locator('#add').press('Enter')
        expect(page.locator('#name')).to_be_visible()
        expect(page.locator('#tags')).to_be_hidden()
        expect(page.locator('#newTag')).to_be_visible()
        page.click('#cancel')
        large = dict(name='Large.wav', buffer=bytes(15000001))
        buf = io.BytesIO()
        with wave.open(buf, 'wb') as wav:
            wav.setparams((1, 2, 8000, 0, 'NONE', 'NONE'))
            wav.writeframes(bytes(31*8000*2))
        drop(page, [large, dict(name='Long.wav', buffer=buf.getvalue())])
        expect(page.locator('#importReport')).to_contain_text('Maximum file size is 15 MB.')
        expect(page.locator('#importReport')).to_contain_text('Maximum clip length is 30 seconds.')
        page.click('#cancel')
        page.evaluate("data.offline=true;status()")
        expect(page.locator('#add')).to_be_disabled()
        drop(page, [clip('Offline.wav', -3)], target='#uploadTarget')
        assert page.evaluate('data.items.length') == 5
        page.evaluate("data.offline=false;status()")
        # A click opens the picker with the current real filters selected.
        # Every file in the batch receives that selection. A drop still has no tags.
        page.click('#tagList [title="Keep this"]')
        page.click('#add')
        expect(page.locator('#tagChoices [aria-pressed=true]')).to_have_text('Keep this')
        page.set_input_files('#files', [clip('One.wav', 4), clip('Two.wav', 5)])
        page.click('#newTag')
        page.fill('#tags', 'Batch')
        page.click('#submit')
        expect(page.locator('#toast')).to_have_text('2 sounds added.')
        page.click('#tagList [title="Batch"]')
        expect(page.locator('article')).to_have_count(2)
        expect(page.locator('article small')).to_contain_text(['Keep this · Batch'] * 2)
        page.route('**/api/voice/connect', lambda r: r.fulfill(json=dict(
            id='1', channels=[dict(id='88', guild='55', server='Example', channel='Lounge', name='Example / Lounge')])))
        login(page)
        upload(page, [original, copy], tags='Arcade, Game Night, Music')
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
        page.evaluate("destination.id='88'")
        with page.expect_request('**/api/add?*') as request:
            drop(page, [clip('Shared take.wav', 2)])
        params = parse_qs(urlsplit(request.value.url).query, keep_blank_values=True)
        assert params == dict(room=['88'], name=['Shared take'], tags=['']), params
        expect(page.locator('#toast')).to_have_text('1 sound uploaded to Example.')
        expect(page.locator('article')).to_have_count(3)
        expect(page.locator('dialog')).to_be_hidden()
        drop(page, [clip('Reupload.wav', 2, extra=True)])
        expect(page.locator('.importCounts')).to_have_text('0 added · 1 duplicate skipped')
        page.click('#cancel')
        check_tag_picker(page)
        # Pause a real read until the test cancels it or switches libraries.
        page.evaluate("""() => {
          const read=File.prototype.arrayBuffer
          File.prototype.arrayBuffer=async function(){
            await new Promise(resolve=>window.resumeRead=resolve)
            return read.call(this)
          }
        }""")
        requests = []
        page.on('request', lambda req: requests.append(req.url) if '/api/add?' in req.url else None)
        def stop_import(page):
            expect(page.locator('#dropCount')).to_have_text('Uploading 1 of 2')
            expect(page.locator('#dropFilename')).to_have_text('First.wav')
            page.click('#cancelDrop')
            page.evaluate('resumeRead()')
        batch = [clip('First.wav', 3), clip('Next.wav', -3)]
        drop(page, batch, during=stop_import)
        expect(page.locator('#toast')).to_contain_text('Import stopped.')
        expect(page.locator('#add')).to_be_enabled()
        drop(page, batch, during=lambda p: p.evaluate('destination=null;resumeRead()'))
        expect(page.locator('#toast')).to_contain_text('Library changed')
        assert not requests, requests
        expect(page.locator('article')).to_have_count(3)
        assert not errors, errors
        browser.close()
        print('Tag selection, editing, batch imports, file drops, hidden matches, server and legacy checks passed.')
finally:
    server.terminate()
    server.wait()
