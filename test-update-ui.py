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
                window.notify = (state,notes='Changes')=>handler({data:'update|'+state+'|1.4.0|1.4.1|'+notes})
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
                if(msg==='updates:cancel')window.notify('canceled')
                if(msg==='updates:later')window.notify('idle')
                if(msg==='updates:install:1.4.1')window.notify('downloading')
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
        dock=page.locator('#updateDock')
        card=page.locator('#updatePrompt')
        notes=page.locator('#updateNotes')
        install=page.locator('#installUpdate')
        later=page.locator('#updateLater')
        page.evaluate("notify('available')")
        expect(card).to_be_visible()
        assert page.evaluate("el('updateDock').getBoundingClientRect().bottom<=dlg.getBoundingClientRect().top+1")
        later.click()
        expect(dock).to_be_hidden()
        expect(page.locator('dialog')).to_be_visible()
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
        expect(page.locator('#updateCheckHelp')).to_have_text('Check 30 seconds after launch.')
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
        expect(button).to_have_text('Cancel')
        expect(status).to_contain_text('Checking GitHub')
        button.click()
        expect(status).to_have_text('Update canceled.')
        assert page.evaluate("messages.filter(m=>m.startsWith('updates:'))") == ['updates:status', 'updates:later', 'updates:check','updates:cancel']
        for state in ['error', 'limited', 'invalid', 'changed', 'restartFailed', 'current']:
            page.evaluate('s=>notify(s)', state)
            expect(button).to_be_enabled()
            expect(button).to_have_text('Check for updates')
            expect(dock).to_be_hidden()
        expect(status).to_contain_text('up to date')
        expect(auto).not_to_be_checked()
        page.screenshot(path='update-check.png')
        page.keyboard.press('Escape')
        expect(button).to_be_hidden()
        expect(page.locator('#settings')).to_be_focused()
        page.set_viewport_size(dict(width=780, height=540))
        page.click('#settings')
        expect(button).to_be_visible()
        button.click()
        body='•  Example | text\n•  <img onerror="throw 1" src=bad> & more\n'+'•  More changes\n'*23+'z'*256
        page.evaluate("s=>notify('available',s)",body)
        expect(button).to_have_text('Check for updates')
        expect(status).to_contain_text('1.4.1')
        expect(button).to_be_in_viewport(ratio=1)
        expect(status).to_be_in_viewport(ratio=1)
        expect(card).to_be_visible()
        expect(page.locator('#updateHeading')).to_have_text('What’s new in v1.4.1')
        assert notes.text_content()==body
        expect(notes.locator('img,a')).to_have_count(0)
        assert not page.evaluate("messages.some(m=>m.startsWith('updates:install'))")
        for width,height in [(1140,820),(780,540),(666,490),(480,600),(390,844)]:
            page.set_viewport_size(dict(width=width,height=height))
            page.wait_for_function("""() => {
              const box=s=>document.querySelector(s).getBoundingClientRect()
              return Math.abs(box('#preferences').top-box('#updateDock').bottom)<1
            }""")
            for selector in ['#updateTitle','#fullReleaseNotes','#updateNotes','#updateLater','#installUpdate','#done']:
                expect(page.locator(selector)).to_be_in_viewport(ratio=1)
            assert page.evaluate("""() => {
              const box=s=>document.querySelector(s).getBoundingClientRect()
              return box('#updatePrompt').width<=900 && box('#updatePrompt').top===box('.topbar').bottom &&
                box('#updateNotes').height<=132 && el('updateNotes').scrollHeight>el('updateNotes').clientHeight &&
                box('#updateLater').right<box('#installUpdate').left &&
                box('#settingsBackdrop').top===box('#preferences').top &&
                document.documentElement.scrollWidth<=innerWidth
            }"""),(width,height)
        page.set_viewport_size(dict(width=740,height=540))
        notes.focus()
        page.keyboard.press('End')
        page.wait_for_function("el('updateNotes').scrollTop>0")
        page.click('#fullReleaseNotes')
        assert page.evaluate("messages.at(-1)")== 'updates:notes'
        later.focus()
        page.keyboard.press('Enter')
        expect(dock).to_be_hidden()
        expect(notes).to_be_empty()
        expect(button).to_be_focused()
        expect(status).to_have_text('Review changes before installing.')
        assert not page.evaluate("messages.some(m=>m.startsWith('updates:install'))")
        page.click('#done')
        page.evaluate("s=>notify('available',s)",body)
        expect(notes).to_have_js_property('scrollTop',0)
        page.click('#add')
        expect(card).to_be_hidden()
        page.fill('#name','Unsaved name')
        expect(page.locator('#name')).to_have_value('Unsaved name')
        page.click('#cancel')
        expect(card).to_be_visible()
        page.evaluate("importJob={}")
        install.click()
        expect(page.locator('#toast')).to_contain_text('Finish the current operation')
        assert not page.evaluate("messages.some(m=>m.startsWith('updates:install'))")
        page.evaluate("importJob=null")
        install.click()
        expect(settings).to_be_visible()
        expect(dock).to_be_hidden()
        expect(status).to_contain_text('Downloading v1.4.1')
        expect(button).to_have_text('Cancel')
        expect(button).to_be_in_viewport(ratio=1)
        page.keyboard.press('Escape')
        expect(settings).to_be_visible()
        button.click()
        expect(status).to_contain_text('canceled')
        page.evaluate("notify('available')")
        install.click()
        assert page.evaluate("messages.filter(m=>m==='updates:install:1.4.1').length")==2
        page.evaluate("notify('verifying')")
        expect(button).to_be_disabled()
        expect(status).to_contain_text('Verifying')
        page.evaluate("notify('restarting')")
        expect(status).to_contain_text('Restarting with v1.4.1')
        page.evaluate("notify('invalid')")
        expect(button).to_be_enabled()
        page.click('#done')
        expect(settings).to_be_hidden()
        # The browser build has no Windows bridge or inert desktop controls.
        web=browser.new_page()
        web.goto(url)
        web.click('#cancel')
        web.click('#settings')
        expect(web.locator('#account')).to_be_visible()
        expect(web.get_by_role('switch')).to_have_count(0)
        expect(web.locator('#updates')).to_be_hidden()
        expect(web.locator('#updateDock')).to_be_hidden()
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
