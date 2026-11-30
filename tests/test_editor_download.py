"""The editor's Download button stays in the same top-right spot at every window width, and Enter downloads (but not while typing).
Loads Lassolve as a real extension with a test capture. Run: pip install playwright && python -m playwright install chromium && python tests/test_editor_download.py"""
import shutil, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent
ext = Path(tempfile.mkdtemp()) / "lassolve"; shutil.copytree(ROOT, ext, ignore=shutil.ignore_patterns("store", "tests", "dist", "*.md"))
with sync_playwright() as pw:
    ctx = pw.chromium.launch_persistent_context(tempfile.mkdtemp(), headless=False, viewport={"width": 1440, "height": 860},
        args=["--headless=new", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); eid = sw.url.split("/")[2]
    p = ctx.new_page(); p.goto(f"chrome-extension://{eid}/editor.html"); p.wait_for_timeout(600)
    # a test capture, stored the way Lassolve stores captures
    p.evaluate("""() => new Promise(done => { const c = new OffscreenCanvas(1200, 800), x = c.getContext('2d'); x.fillStyle = '#5b4cf0'; x.fillRect(0, 0, 1200, 800);
      c.convertToBlob().then(blob => { const r = indexedDB.open('lassoft', 1); r.onsuccess = () => { const tx = r.result.transaction('caps', 'readwrite');
      tx.objectStore('caps').put({ id: 42, blob, w: 1200, h: 800, title: 'Test capture', url: 'https://example.com', host: 'example.com', kind: 'visible', dpr: 1 }); tx.oncomplete = done; }; }); })""")
    p.goto(f"chrome-extension://{eid}/editor.html?id=42"); p.wait_for_timeout(800)
    spots = {}
    for w in (1440, 1100, 980, 800, 600, 420):
        p.set_viewport_size({"width": w, "height": 860}); p.wait_for_timeout(200)
        b = p.locator("#save").bounding_box()
        spots[w] = (round(w - (b["x"] + b["width"])), round(b["y"]))
        assert b["x"] + b["width"] <= w, f"Download is cut off at {w}px"
    print("Download's distance from the right edge, and its top, by window width:", spots)
    gaps = {v[0] for v in spots.values()}; tops = {v[1] for v in spots.values()}
    assert max(gaps) - min(gaps) <= 2 and max(tops) - min(tops) <= 2, "Download moved"
    # Enter downloads; while typing a label, Enter finishes the label instead
    p.set_viewport_size({"width": 1440, "height": 860}); p.wait_for_timeout(200)
    p.evaluate("window.__saves = 0; document.querySelector('#save').addEventListener('click', () => window.__saves++, true)")
    p.locator("#cv").click(position={"x": 30, "y": 30}); p.keyboard.press("Enter"); p.wait_for_timeout(300)
    print("Enter after a capture downloads:", p.evaluate("window.__saves") == 1)
    assert p.evaluate("window.__saves") == 1
    p.keyboard.press("t"); p.locator("#cv").click(position={"x": 200, "y": 200}); p.wait_for_timeout(200)
    typing = p.evaluate("document.activeElement.tagName")
    p.keyboard.type("Label"); p.keyboard.press("Enter"); p.wait_for_timeout(300)
    print("while typing a label (" + typing + "), Enter does not download:", p.evaluate("window.__saves") == 1)
    assert typing == "TEXTAREA" and p.evaluate("window.__saves") == 1
    p.screenshot(path=str(Path(tempfile.gettempdir()) / "editor-1440.png"))
    p.set_viewport_size({"width": 600, "height": 500}); p.wait_for_timeout(200); p.screenshot(path=str(Path(tempfile.gettempdir()) / "editor-600.png"))
    ctx.close()
print("passed")
