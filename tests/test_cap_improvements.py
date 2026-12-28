"""1.6.0 Cap-inspired improvements: presentation frame, blackout tool, evidence
JSON, page-text download, and the Quick/Careful capture mode toggle.
Run: pip install playwright && python -m playwright install chromium && python tests/test_cap_improvements.py"""
import shutil, tempfile, json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ext = Path(tempfile.mkdtemp()) / "lassolve"
shutil.copytree(ROOT, ext, ignore=shutil.ignore_patterns("store", "tests", "dist", "*.md"))

with sync_playwright() as pw:
    ctx = pw.chromium.launch_persistent_context(
        tempfile.mkdtemp(), headless=False, viewport={"width": 1440, "height": 900},
        args=["--headless=new", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    eid = sw.url.split("/")[2]
    p = ctx.new_page()
    p.goto(f"chrome-extension://{eid}/editor.html"); p.wait_for_timeout(600)
    # a test capture with 1.6.0 metadata and page text, stored the way Lassolve stores captures
    p.evaluate("""() => new Promise(done => { const c = new OffscreenCanvas(1200, 800), x = c.getContext('2d');
      x.fillStyle = '#5b4cf0'; x.fillRect(0, 0, 1200, 800); x.fillStyle = '#fff'; x.font = '40px sans-serif'; x.fillText('Secret name: Jane Doe', 80, 200);
      c.convertToBlob().then(blob => { const r = indexedDB.open('lassoft', 1); r.onsuccess = () => { const tx = r.result.transaction('caps', 'readwrite');
      tx.objectStore('caps').put({ id: 43, blob, w: 1200, h: 800, title: 'Test capture', url: 'https://example.com/page', host: 'example.com', kind: 'fullpage', dpr: 1,
        text: 'Secret name: Jane Doe\\nSome page text.', meta: { mode: 'careful', steps: 3, totalSteps: 3, textGrew: true, reshot: true, stopped: false } }); tx.oncomplete = done; }; }); })""")
    p.goto(f"chrome-extension://{eid}/editor.html?id=43"); p.wait_for_timeout(900)

    # presentation frame: export grows by padding on every side
    plain = p.evaluate("() => { const c = exportCanvas(); return [c.width, c.height]; }")
    assert plain == [1200, 800], plain
    p.click("#prOn"); p.wait_for_timeout(300)
    framed = p.evaluate("() => { const c = exportCanvas(); return [c.width, c.height]; }")
    assert framed == [1296, 896], f"48px padding should add 96 to each side, got {framed}"
    print("PASS presentation frame:", plain, "->", framed)

    # blackout tool paints opaque black over the secret text
    p.click('[data-t="blackout"]')
    assert p.evaluate("() => tool") == "blackout"
    box = p.locator("#cv").bounding_box()
    p.mouse.move(box["x"] + box["width"] * 0.15, box["y"] + box["height"] * 0.2)
    p.mouse.down(); p.mouse.move(box["x"] + box["width"] * 0.55, box["y"] + box["height"] * 0.3); p.mouse.up()
    p.wait_for_timeout(300)
    n = p.evaluate("() => objs.filter(o => o.t === 'blackout').length")
    assert n == 1, f"expected one blackout object, got {n}"
    print("PASS blackout tool")

    # evidence JSON downloads with mode, steps and a SHA-256 fingerprint
    with p.expect_download() as dl:
        p.click("#evBtn")
    path = Path(tempfile.mkdtemp()) / "evidence.json"
    dl.value.save_as(str(path))
    rec = json.loads(path.read_text())
    assert rec["capture"]["mode"] == "careful" and rec["capture"]["steps"] == 3, rec["capture"]
    assert rec["capture"]["reshotLateRender"] is True
    assert len(rec["image"]["sha256Png"]) == 64, rec["image"]
    assert rec["image"]["width"] == 1296, rec["image"]
    print("PASS evidence JSON:", rec["image"]["sha256Png"][:12], "...")

    # 1.6.2: while part of the picture is hidden the text can't be downloaded; undo brings it back
    # page text download is offered and carries the stored text
    assert p.locator("#txtBtn").is_visible(), "page text button should show when text was stored"
    assert p.locator("#txtBtn").is_disabled(), "page text must be blocked while something is blacked out"
    p.click("#undo"); p.wait_for_timeout(200)
    with p.expect_download() as dl2:
        p.click("#txtBtn")
    tpath = Path(tempfile.mkdtemp()) / "page.txt"
    dl2.value.save_as(str(tpath))
    assert "Secret name: Jane Doe" in tpath.read_text()
    print("PASS page text download")

    # popup mode toggle persists Quick to storage
    pop = ctx.new_page(); pop.goto(f"chrome-extension://{eid}/popup.html"); pop.wait_for_timeout(700)
    pop.click("#modeQuick"); pop.wait_for_timeout(300)
    mode = pop.evaluate("() => chrome.storage.local.get('lassolveCaptureMode').then(v => v.lassolveCaptureMode)")
    assert mode == "quick", mode
    assert pop.locator("#modeQuick").get_attribute("aria-pressed") == "true"
    print("PASS capture mode toggle")
    ctx.close()
print("All 1.6.0 tests passed.")
