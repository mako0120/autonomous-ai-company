"""Real-browser E2E for apps/studio-local (Python Playwright + Chromium, no network).

Run from the repository root:  python apps/studio-local/e2e/test_studio_e2e.py
Starts `node apps/studio-local/server.ts` on a free localhost port, runs both service flows at
desktop (1280x900) and mobile-width (390x844) viewports, and blocks every non-localhost request.
"""
import re
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[3]
results = []


def check(name, cond):
    results.append((name, bool(cond)))
    if not cond:
        print(f'FAIL: {name}')


def start_server():
    proc = subprocess.Popen(['node', 'apps/studio-local/server.ts'], cwd=ROOT, env={**__import__('os').environ, 'PORT': '0'},
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8')
    line = proc.stdout.readline()
    m = re.search(r'http://127\.0\.0\.1:\d+', line)
    if not m:
        proc.kill()
        raise RuntimeError(f'server did not start: {line}{proc.stdout.read()}')
    return proc, m.group(0)


def run_flows(browser, base, width, height):
    tag = f'{width}x{height}'
    ctx = browser.new_context(viewport={'width': width, 'height': height})
    page = ctx.new_page()
    external, errors, dialogs = [], [], []
    page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(base) else (external.append(route.request.url), route.abort()))
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)

    resp = page.goto(base)
    csp = resp.headers.get('content-security-policy', '')
    check(f'{tag} CSP forbids inline script', "script-src 'self'" in csp and 'unsafe-inline' not in csp)
    expect(page.locator('#quota')).to_contain_text('残り')
    check(f'{tag} paid shown disabled', '有料処理: 無効' in page.locator('#quota').inner_text())
    check(f'{tag} every control has a label', page.evaluate(
        "[...document.querySelectorAll('textarea,input')].every(e => e.labels && e.labels.length > 0)"))

    # --- Prompt Studio ---
    p = page.locator('#panel-prompt')
    p.get_by_role('button', name='下書きを作成').click()
    expect(p.locator('.status')).to_contain_text('必須項目')
    check(f'{tag} prompt required field marked invalid', page.get_attribute('#p-goal', 'aria-invalid') == 'true')
    check(f'{tag} focus moved to first missing field', page.evaluate('document.activeElement.id') == 'p-goal')

    page.fill('#p-goal', '会議メモを欠席者向けに要約したい')
    page.fill('#p-context', '<img src=x onerror=alert(1)> 参考資料')
    page.fill('#p-constraints', '日本語で\n300字以内\n個人名を出さない')
    page.fill('#p-output', '箇条書き5点')
    p.get_by_role('button', name='下書きを作成').click()
    expect(p.locator('.status')).to_contain_text('作成しました')
    draft = page.input_value('#p-draft')
    check(f'{tag} constraints verbatim and ordered', '1. 日本語で\n2. 300字以内\n3. 個人名を出さない' in draft)
    check(f'{tag} markup kept literal in draft', '<img src=x onerror=alert(1)>' in draft)
    check(f'{tag} output labelled as template', 'テンプレート（AI未使用）' in p.locator('.kind').inner_text())
    check(f'{tag} stale hidden after generation', p.locator('.stale').is_hidden())

    page.fill('#p-goal', '会議メモを欠席者向けに短く要約したい')
    check(f'{tag} stale shown after input edit', p.locator('.stale').is_visible())

    # Invalid rebuild keeps the current draft
    page.fill('#p-output', '   ')
    p.get_by_role('button', name='下書きを作成').click()
    expect(p.locator('.status')).to_contain_text('必須項目')
    check(f'{tag} draft kept after invalid rebuild', page.input_value('#p-draft') == draft)

    # Manual edit is protected by a confirmation
    page.fill('#p-output', '箇条書き3点')
    page.fill('#p-draft', draft + '\n自分で追記')
    page.once('dialog', lambda d: (dialogs.append(d.message), d.dismiss()))
    p.get_by_role('button', name='下書きを作成').click()
    page.wait_for_timeout(300)
    check(f'{tag} confirm before replacing edited draft', len(dialogs) == 1 and '置き換え' in dialogs[0])
    check(f'{tag} dismiss keeps manual edit', page.input_value('#p-draft').endswith('自分で追記'))
    page.once('dialog', lambda d: d.accept())
    p.get_by_role('button', name='下書きを作成').click()
    expect(p.locator('#p-draft')).to_have_value(re.compile('箇条書き3点'))
    check(f'{tag} accept replaces draft', '自分で追記' not in page.input_value('#p-draft'))

    p.get_by_role('button', name='入力をクリア').click()
    check(f'{tag} clear keeps draft', '箇条書き3点' in page.input_value('#p-draft'))

    # --- keyboard tab switching ---
    page.focus('#tab-prompt')
    page.keyboard.press('ArrowRight')
    check(f'{tag} ArrowRight selects Career tab', page.get_attribute('#tab-career', 'aria-selected') == 'true')
    check(f'{tag} Career panel visible, Prompt hidden', page.is_visible('#panel-career') and not page.is_visible('#panel-prompt'))
    check(f'{tag} focus on Career tab', page.evaluate('document.activeElement.id') == 'tab-career')

    # --- Career Studio ---
    c = page.locator('#panel-career')
    page.fill('#c-facts', 'ゼミで発表資料を作成した。\nチームで調査を分担した')
    c.get_by_role('button', name='下書きを作成').click()
    expect(c.locator('.status')).to_contain_text('作成しました')
    cd = page.input_value('#c-draft')
    check(f'{tag} career facts verbatim', '・ゼミで発表資料を作成した。' in cd and '・チームで調査を分担した' in cd)
    check(f'{tag} career placeholders for missing info', '【要記入：強み】' in cd and '【要記入：志望職種' in cd)
    check(f'{tag} career has no invented numbers', not re.search(r'[0-9０-９]', cd))
    check(f'{tag} career states no guarantee', '保証するものではなく' in cd)
    check(f'{tag} prompt draft untouched by career', '箇条書き3点' in page.input_value('#p-draft'))

    check(f'{tag} no horizontal overflow', page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    check(f'{tag} tap targets >= 44px', page.evaluate(
        "[...document.querySelectorAll('button:not([hidden])')].filter(b => b.offsetParent).every(b => b.getBoundingClientRect().height >= 44)"))
    check(f'{tag} no external requests', external == [])
    check(f'{tag} no JS errors', errors == [])
    ctx.close()


def main():
    proc, base = start_server()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            print('chromium', browser.version)
            for w, h in ((1280, 900), (390, 844)):
                run_flows(browser, base, w, h)
            browser.close()
    finally:
        proc.kill()
    passed = sum(ok for _, ok in results)
    print(f'{passed}/{len(results)} E2E assertions passed')
    return 0 if passed == len(results) else 1


if __name__ == '__main__':
    sys.exit(main())
