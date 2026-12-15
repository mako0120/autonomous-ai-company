"""Optional offline Chromium smoke test; existing Playwright/Chromium required.
Run: python docs/design/test-studio-browser.py. No downloads or network.
Tests the exact HTML bytes loaded via set_content, not a deployed URL.
"""
from pathlib import Path
from shutil import which
from hashlib import sha1
from playwright.sync_api import sync_playwright

HTML = Path(__file__).with_name('studio-flow-reference.html').read_bytes()
print('HTML git blob:', sha1(f'blob {len(HTML)}\0'.encode() + HTML).hexdigest())

with sync_playwright() as p:
    executable = which('chromium') or which('google-chrome')
    browser = p.chromium.launch(executable_path=executable)
    print('Chromium:', browser.version)
    total = 0
    for width, height in [(1280, 900), (390, 844)]:
        page = browser.new_page(viewport={'width': width, 'height': height})
        errors, requests = [], []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('request', lambda q: requests.append(q.url))
        page.route('**/*', lambda route: route.abort())
        page.set_content(HTML.decode('utf-8'))
        loc = page.locator
        def check(name, condition):
            global total
            assert condition, f'{width}: {name}'
            total += 1
            print(f'{width}: PASS {name}')
        check('initial view', loc('#prompt').is_visible() and loc('#career').is_hidden())
        loc('#pBuild').click()
        check('required fields', '目的と成果物' in loc('#pStatus').inner_text() and not loc('#pOut').input_value())
        loc('#goal').fill('会議メモを要約する')
        loc('#output').fill('箇条書き')
        loc('#constraints').fill('日本語\n外部送信禁止')
        loc('#pBuild').click()
        draft = loc('#pOut').input_value()
        check('prompt constraints preserved', '日本語\n外部送信禁止' in draft and '箇条書き' in draft)
        loc('#pOut').fill(draft + '\n手動編集')
        check('manual edit marker', '手動編集済み' in loc('#pDraftState').inner_text())
        loc('#goal').fill('')
        loc('#pBuild').click()
        check('invalid rebuild retains draft', loc('#pOut').input_value() == draft+'\n手動編集' and '保持' in loc('#pStatus').inner_text())
        check('stale marker', '未更新' in loc('#pDraftState').inner_text())
        loc('#pSelect').click()
        check('selection retains stale marker', '未更新' in loc('#pDraftState').inner_text() and loc('#pOut').evaluate('(e)=>e.selectionEnd-e.selectionStart') == len(draft+'\n手動編集'))
        loc('#goal').fill('<img src=x onerror=window.testInjected=1>')
        loc('#pBuild').click()
        check('literal markup', '<img src=x' in loc('#pOut').input_value() and loc('img').count()==0 and page.evaluate('window.testInjected===undefined'))
        check('rebuild clears stale marker', '現在の入力' in loc('#pDraftState').inner_text())
        loc('#cTab').focus()
        page.keyboard.press('Enter')
        check('keyboard service switch', loc('#career').is_visible() and loc('#prompt').is_hidden() and loc('#cTab').get_attribute('aria-pressed')=='true')
        loc('#cBuild').click()
        check('career required facts', '経験を1件以上' in loc('#cStatus').inner_text() and not loc('#cOut').input_value())
        loc('#facts').fill('大学で資料を作成した')
        loc('#cBuild').click()
        career = loc('#cOut').input_value()
        check('career grounded template', '大学で資料を作成した' in career and '［実際の結果］' in career and '保証しません' in career)
        loc('#cOut').fill(career+'\n編集済み')
        loc('#facts').fill('')
        loc('#cBuild').click()
        check('career invalid rebuild retains draft', loc('#cOut').input_value()==career+'\n編集済み' and '未更新' in loc('#cDraftState').inner_text())
        loc('#cReset').click()
        check('career reset', not loc('#cOut').input_value() and loc('#cDraftState').inner_text()=='下書きなし')
        loc('#pTab').click()
        check('separate service state', '<img src=x' in loc('#pOut').input_value())
        loc('#pReset').click()
        check('prompt reset', all(not loc('#'+i).input_value() for i in ['goal','context','constraints','output','verification','pOut']) and loc('#pDraftState').inner_text()=='下書きなし')
        loc('#selftest').click()
        check('embedded selftest', '14/14' in loc('#testResult').inner_text())
        check('viewport fits', page.evaluate('document.documentElement.scrollWidth <= innerWidth'))
        check('no requests or JS exceptions', not requests and not errors)
        page.close()
    browser.close()
    print(f'{total}/{total} browser checks passed')
