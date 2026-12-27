# Exercise the settings bridge in an isolated WebView-like browser.
import os
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

url = 'http://127.0.0.1:3920'
server = subprocess.Popen([str(Path('node.exe').resolve()), 'server.js'],
    stdout=subprocess.PIPE, env=dict(os.environ, BASE_URL=url, DB=':memory:', PORT='3920'))
try:
    assert server.stdout.readline().decode().strip() == url
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge')
        page = browser.new_page(viewport=dict(width=1350, height=820))
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.add_init_script('''window.messages = []
            window.chrome.webview = {
              addEventListener(kind, handler) {
                window.notify = state=>handler({data:'update|'+state+'|1.4.0|1.4.1'})
                window.frameState = state=>handler({data:'window|'+state})
              },
              postMessage(msg) {
                window.messages.push(msg)
                if(msg==='updates:status')window.notify('idle')
                if(msg==='updates:check')window.notify('checking')
              }
            }''')
        page.goto(url)
        page.set_default_timeout(5000)
        # The channel picker can finish loading before Windows reports its state.
        expect(page.locator('dialog:modal')).to_be_visible()
        page.evaluate("frameState('normal')")
        expect(page.locator('html.desktop.prompt dialog[open]:not(:modal)')).to_be_visible()
        assert page.evaluate("document.querySelector('main').inert")
        page.evaluate("frameState('maximized')")
        expect(page.locator('#maximize')).to_have_attribute('title', 'Restore down')
        page.click('#cancel')
        expect(page.locator('main[inert]')).to_have_count(0)
        expect(page.locator('html.prompt')).to_have_count(0)
        expect(page.locator('#version')).to_contain_text('1.4.0')
        expect(page.locator('#hero canvas')).to_be_visible()
        expect(page.locator('#peers')).to_be_visible()
        button = page.locator('#checkUpdates')
        status = page.locator('#updateStatus')
        expect(button).to_be_hidden()
        page.click('#settings')
        expect(button).to_be_visible()
        expect(button).to_have_text('Check for updates')
        expect(page.locator('#usage')).to_contain_text('1,000')
        button.click()
        expect(button).to_be_disabled()
        assert page.evaluate("messages.filter(m=>m.startsWith('updates:'))") == ['updates:status', 'updates:check']
        for state in ['downloading', 'verifying']:
            page.evaluate('s=>notify(s)', state)
            expect(button).to_be_disabled()
            assert state in button.inner_text().lower()
        for state in ['error', 'limited', 'invalid', 'current']:
            page.evaluate('s=>notify(s)', state)
            expect(button).to_be_enabled()
            expect(button).to_have_text('Check for updates')
        expect(status).to_contain_text('Up to date')
        page.screenshot(path='update-check.png')
        page.keyboard.press('Escape')
        expect(button).to_be_hidden()
        page.set_viewport_size(dict(width=780, height=540))
        page.click('#settings')
        expect(button).to_be_visible()
        page.evaluate("notify('ready')")
        expect(button).to_have_text('Restart to update')
        expect(status).to_contain_text('1.4.1')
        expect(button).to_be_in_viewport(ratio=1)
        expect(status).to_be_in_viewport(ratio=1)
        button.click()
        assert page.evaluate("messages.filter(m=>m==='updates:check').length") == 2
        assert not errors, errors
        browser.close()
        print('Desktop check, progress, retry, ready state and narrow settings menu passed')
finally:
    server.terminate()
    server.wait()
