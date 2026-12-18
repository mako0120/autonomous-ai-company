"""Optional actual two-browser-context smoke test. Existing Node + Python Playwright/Chromium required.
Run from any directory: python test-browser.py. Local only. No installs or X posting.
"""
import asyncio
import pathlib
import shutil
import socket
import subprocess
import urllib.request
from playwright.async_api import async_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent
URL = "http://127.0.0.1:8794/"
async def main():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 8794))
    proc = subprocess.Popen(["node", str(ROOT / "server.mjs")], cwd=ROOT)
    try:
        for _ in range(60):
            if proc.poll() is not None:
                raise RuntimeError("server exited")
            try:
                with urllib.request.urlopen(URL + "presence", timeout=0.5) as response:
                    if response.status == 200:
                        break
            except OSError:
                await asyncio.sleep(0.1)
        else:
            raise RuntimeError("server readiness timeout")
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(executable_path=shutil.which("chromium") or shutil.which("google-chrome"))
            a = await browser.new_context(viewport={"width": 390, "height": 844})
            b = await browser.new_context(viewport={"width": 1280, "height": 900})
            p, q = await a.new_page(), await b.new_page()
            for page in (p, q):
                await page.goto(URL)
                await page.locator("#intent").select_option("vent")
                await page.locator("#adult").check()
                await page.locator("#start").click()
            await expect(p.locator("#status")).to_have_text("相手とつながりました")
            await expect(q.locator("#status")).to_have_text("相手とつながりました")
            await expect(p.locator("#onlineCount")).to_have_text("2人接続中")
            entered, release = asyncio.Event(), asyncio.Event()
            async def delay_status(route):
                if route.request.post_data_json.get("action") == "status" and not entered.is_set():
                    entered.set()
                    await release.wait()
                await route.continue_()
            await p.route("**/action", delay_status)
            # A peer change wakes the SSE notification path; the fallback poll also works.
            await q.locator("#photoConsent").check()
            await asyncio.wait_for(entered.wait(), timeout=8)
            await p.locator("#text").fill("こんにちは")
            await p.locator("#send").click()
            release.set()
            await expect(q.locator("#log")).to_contain_text("こんにちは", timeout=10000)
            await p.unroute("**/action", delay_status)
            await q.locator("#text").fill("こんばんは")
            await q.locator("#send").click()
            await expect(p.locator("#log")).to_contain_text("こんばんは")
            await p.locator("#photoConsent").check()
            await expect(p.locator("#attach")).to_be_enabled()
            await expect(q.locator("#attach")).to_be_enabled()
            # Local synthetic PNG; no private photograph or external service.
            import base64
            png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK1sAAAAASUVORK5CYII=")
            p.once("dialog", lambda dialog: dialog.accept())
            await p.locator("#photoFile").set_input_files({"name":"synthetic.png","mimeType":"image/png","buffer":png})
            reveal = q.get_by_role("button", name="写真を表示（任意）", exact=True)
            await expect(reveal).to_be_visible(timeout=10000)
            await expect(q.locator("#log img")).to_have_count(0)
            await reveal.click()
            await expect(q.locator("#log img")).to_have_count(1)
            await q.locator("#photoConsent").uncheck()
            await expect(p.locator("#log img")).to_have_count(0)
            await expect(q.locator("#log img")).to_have_count(0)
            await p.locator("#shareSettings summary").click()
            await p.locator("#shareOwn").click()
            await expect(p.locator("#shareOpen")).to_be_enabled()
            await expect(p.locator("#sharePreview")).to_have_text("自分：こんにちは\n#よりみち")
            await expect(q.locator("#sharePanel")).to_be_hidden()
            await p.locator("#shareOpt").check()
            await q.locator("#shareSettings summary").click()
            await q.locator("#shareOpt").check()
            await expect(p.locator("#sharePropose")).to_be_enabled()
            await p.locator("#sharePropose").click()
            await expect(p.locator("#sharePreview")).to_have_text("A：こんにちは\nB：こんばんは\n#よりみち")
            await expect(p.locator("#shareOpen")).to_be_enabled()
            await q.locator("#shareOpt").uncheck()
            await expect(p.locator("#shareOpen")).to_be_disabled()
            await expect(p.locator("#sharePanel")).to_be_hidden()
            await p.locator("#exit").click()
            await expect(p.locator("#log")).to_be_empty()
            await expect(q.locator("#log")).to_be_empty(timeout=10000)
            await expect(q.locator("#status")).to_have_text("会話していません")
            await expect(q.locator("#sharePanel")).to_be_hidden()
            await browser.close()
        print("PASS: two independent browser contexts, live presence, send during notification refresh, photo and share consent/revocation, exit cleanup")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()

if __name__ == "__main__":
    asyncio.run(main())
