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
                window.saved = (startup='on',updates='on',error='')=>{
                  window.current=[startup,updates]
                  handler({data:['preferences',startup,updates,error].join('|')})
                }
              },
              postMessage(msg) {
                window.messages.push(msg)
                if(msg==='updates:status')window.notify('idle')
                if(msg==='updates:check')window.notify('checking')
                if(msg==='preferences:status')window.saved(...(window.current||[]))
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
        settings=page.get_by_role('dialog',name='Settings')
        start=settings.get_by_role('switch',name='Start with Windows',exact=True)
        auto=settings.get_by_role('switch',name='Check for updates at startup',exact=True)
        expect(start).to_be_checked()
        expect(auto).to_be_checked()
        notice=page.locator('#preferenceStatus')
        expect(notice).to_be_hidden()
        expect(notice).to_be_empty()
        panel_height=settings.bounding_box()['height']
        expect(page.locator('main[inert]')).to_have_count(1)
        expect(page.locator('#settings')).to_have_attribute('aria-expanded','true')
        page.keyboard.press('/')
        expect(settings).to_be_visible()
        # A double click cannot invert the setting while waiting on Windows.
        start.dblclick()
        assert page.evaluate("messages.filter(m=>m.startsWith('preferences:startup:'))")==['preferences:startup:off']
        expect(start).to_be_checked()
        page.evaluate("saved('off','on')")
        expect(start).not_to_be_checked()
        page.locator('label[for=startWithWindows]').click()
        assert page.evaluate('messages.at(-1)')=='preferences:startup:on'
        page.evaluate("saved('off','on','startup')")
        expect(start).not_to_be_checked()
        expect(notice).to_be_visible()
        expect(notice).to_contain_text('Start with Windows')
        assert notice.evaluate("el=>getComputedStyle(el).borderTopWidth")=='0px'
        page.evaluate("saved('on','on')")
        expect(start).to_be_checked()
        expect(notice).to_be_hidden()
        expect(notice).to_be_empty()
        assert settings.bounding_box()['height']==panel_height
        auto.focus()
        page.keyboard.press('Space')
        assert page.evaluate('messages.at(-1)')=='preferences:updates:off'
        page.evaluate("saved('on','on','updates')")
        expect(auto).to_be_checked()
        expect(notice).to_be_visible()
        expect(notice).to_contain_text('update setting')
        page.keyboard.press('Enter')
        page.evaluate("saved('on','off')")
        expect(auto).not_to_be_checked()
        expect(notice).to_be_hidden()
        expect(notice).to_be_empty()
        expect(auto).to_be_focused()
        expect(page.locator('#updateCheckHelp')).to_contain_text('Six-hour')
        page.click('#done')
        expect(page.locator('#settingsBackdrop')).to_be_hidden()
        expect(page.locator('#settings')).to_be_focused()
        expect(page.locator('main[inert]')).to_have_count(0)
        page.click('#settings')
        expect(auto).not_to_be_checked()
        # A manual request still works while the startup check is off.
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
        expect(auto).not_to_be_checked()
        page.screenshot(path='update-check.png')
        page.keyboard.press('Escape')
        expect(button).to_be_hidden()
        expect(page.locator('#settings')).to_be_focused()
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
        page.click('#settings')
        expect(settings).to_be_hidden()
        # The browser build has no Windows bridge or inert desktop controls.
        web=browser.new_page()
        web.goto(url)
        web.click('#cancel')
        web.click('#settings')
        expect(web.locator('#account')).to_be_visible()
        expect(web.get_by_role('switch')).to_have_count(0)
        expect(web.locator('#updates')).to_be_hidden()
        expect(web.locator('#settingsBackdrop')).to_be_visible()
        web.click('#done')
        expect(web.locator('main[inert]')).to_have_count(0)
        web.close()
        assert not errors, errors
        browser.close()
        print('Settings, saved switches, errors, keyboard, browser fallback and manual updates passed')
finally:
    server.terminate()
    server.wait()
