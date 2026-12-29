"""1.6.2: a capture never holds another tab, hidden parts stay hidden, and evidence bundles catch changes.
Runs on made-up local pages, in a copy of Lassolve that already has page access. Run: python tests/test_capture_safety.py"""
import functools, http.server, io, json, shutil, tempfile, threading, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
tmp = Path(tempfile.mkdtemp()); ext = tmp / "lassolve"; site = tmp / "site"; site.mkdir()
shutil.copytree(ROOT, ext, ignore=shutil.ignore_patterns(".git*", "store", "tests", "*.md"))
m = json.loads((ext / "manifest.json").read_text()); m["host_permissions"] = ["<all_urls>"]; m.pop("optional_host_permissions"); (ext / "manifest.json").write_text(json.dumps(m))
HEAD = "<!doctype html><meta charset=utf-8><title>x</title><style>body{margin:0}</style>"
(site / "tall.html").write_text(HEAD + '<div style="height:3000px;background:#00f">Name: ALICE-SECRET</div>')
(site / "other.html").write_text(HEAD + '<div style="height:900px;background:#f00">PRIVATE</div>')
(site / "huge.html").write_text(HEAD + '<div style="height:60000px;background:#00f">A</div>')
(site / "grow.html").write_text(HEAD + "<p>" + "Start text here. " * 20 + "<div id=a style='height:3000px;font-size:30px'></div><script>let i=0;const k=setInterval(()=>{a.append('More text that arrives late. ');if(++i>25)clearInterval(k)},100)</script>")
handler = functools.partial(type("Quiet", (http.server.SimpleHTTPRequestHandler,), {"log_message": lambda *a: None}), directory=str(site))
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{srv.server_address[1]}"
SAVED = """async () => { const d = await db(), a = await new Promise(r => { const q = d.transaction('caps').objectStore('caps').getAll(); q.onsuccess = () => r(q.result); }), c = a[a.length - 1];
  const b = await createImageBitmap(c.blob), v = new OffscreenCanvas(b.width, b.height), x = v.getContext('2d'); x.drawImage(b, 0, 0);
  let red = 0; for (let y = 0; y < b.height; y += 20) { const p = x.getImageData(b.width >> 1, y, 1, 1).data; if (p[0] > 100) red++; }
  return { n: a.length, red, h: b.height, note: c.note || '', scale: c.meta.scale, sha: c.sha256, stopped: c.meta.stopped }; }"""

with sync_playwright() as pw:
    ctx = pw.chromium.launch_persistent_context(str(tmp / "profile"), headless=False, viewport={"width": 1200, "height": 800}, accept_downloads=True,
        args=["--headless=new", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); eid = sw.url.split("/")[2]
    tid = lambda u: sw.evaluate("u => chrome.tabs.query({}).then(t => Math.max(...t.filter(x => x.url === u).map(x => x.id)))", u)
    show = lambda t: sw.evaluate("t => chrome.tabs.update(t, { active: true })", t)
    page = ctx.new_page(); page.goto(URL + "/tall.html"); other = ctx.new_page(); other.goto(URL + "/other.html")
    T, O = tid(page.url), tid(other.url)
    start = lambda t=T: sw.evaluate("t => { chrome.tabs.get(t).then(x => runTool(x, 'fullpage')); }", t)
    def editor(limit=240):
        for _ in range(limit):
            other.wait_for_timeout(250); e = next((p for p in ctx.pages if "editor.html" in p.url), None)
            if e: e.wait_for_timeout(700); return e
        raise AssertionError("the editor never opened")

    # 1.6.3: a page whose text grows during the capture is saved and re-shot
    g = ctx.new_page(); g.goto(URL + "/grow.html"); G = tid(g.url); show(G); g.wait_for_timeout(150)
    r = sw.evaluate("t => inject(t).then(() => chrome.tabs.get(t)).then(x => captureRect(x, { x: 0, y: 0, w: 1200, h: 3300 }, null, 'fullpage'))", G); assert r["ok"], r
    m = sw.evaluate("async () => { const d = await db(); return new Promise(r => { const q = d.transaction('caps').objectStore('caps').getAll(); q.onsuccess = () => r(q.result.pop().meta); }); }"); assert m["textGrew"] and m["reshot"], m
    e = editor(); e.close(); g.close(); print("PASS a page that grows during the capture")

    # leave during the capture, wait, scroll nothing, come back: the full page is saved and holds no other tab
    for delay in (300, 700, 1000, 1500):
        show(T); page.wait_for_timeout(200); start(); page.wait_for_timeout(delay); show(O); other.wait_for_timeout(1500)
        assert "Paused" in sw.evaluate("captureState.text"), sw.evaluate("captureState")
        show(T); e = editor(); r = sw.evaluate(SAVED); assert r["red"] == 0 and r["h"] >= 3000 and not r["stopped"], (delay, r); e.close()
    print("PASS leaving at four moments and coming back: full page, no other tab")

    # quick flicks away and back
    show(T); page.wait_for_timeout(200); start()
    for _ in range(6): page.wait_for_timeout(230); show(O); page.wait_for_timeout(60); show(T)
    e = editor(); r = sw.evaluate(SAVED); assert r["red"] == 0 and r["h"] >= 3000, r; e.close()
    print("PASS quick flicks between tabs")

    # leave, then press Stop: only what was captured is saved, and the note says so
    show(T); page.wait_for_timeout(200); start(); page.wait_for_timeout(1300); show(O); other.wait_for_timeout(700)
    sw.evaluate("stopCapture.requested = true"); e = editor(); r = sw.evaluate(SAVED)
    assert r["red"] == 0 and r["stopped"] and 0 < r["h"] < 3000 and "Stopped early" in r["note"], r; e.close()
    print("PASS Stop while away keeps only the right tab")

    # move the tab to a window of another size: stop, never misalign
    show(T); page.wait_for_timeout(200); start(); page.wait_for_timeout(1300)
    sw.evaluate("t => chrome.windows.create({ tabId: t, width: 700, height: 500 })", T); e = editor(); r = sw.evaluate(SAVED)
    assert r["red"] == 0, r; print("PASS moving the tab to another window:", r["note"][:140]); e.close()

    # a second capture is refused while one runs
    show(T); page.wait_for_timeout(300); start(); page.wait_for_timeout(500)
    err = sw.evaluate("t => chrome.tabs.get(t).then(x => captureRect(x, { x: 0, y: 0, w: 10, h: 10 }, null, 'area')).then(() => '', e => e.message)", O)
    assert "still running" in err, err; print("PASS second capture refused")
    e = editor(); r = sw.evaluate(SAVED); assert len(r["sha"]) == 64 and r["scale"] == 1

    def save(sel, pg):
        with pg.expect_download() as d: pg.click(sel)
        p = tmp / f"dl{len(list(tmp.glob('dl*')))}"; d.value.save_as(str(p)); return p.read_bytes()
    clean = save("#bunBtn", e); z = zipfile.ZipFile(io.BytesIO(clean)); assert z.testzip() is None
    assert set(z.namelist()) == {"manifest.json", "exported.png", "original.png", "page-text.txt"}, z.namelist()
    man = json.loads(z.read("manifest.json")); assert man["record"]["capture"]["originalSha256AtCapture"] == next(f["sha256"] for f in man["files"] if f["name"] == "original.png")
    fp = e.text_content("#bunNote").split("fingerprint: ")[1][:64]
    print("PASS bundle opens in another ZIP reader and holds the original")

    # verify page: pass, wrong fingerprint, changed, missing, extra
    v = ctx.new_page(); v.goto(f"chrome-extension://{eid}/verify.html")
    def check(data, want=""):
        v.fill("#want", want); v.set_input_files("#file", {"name": "b.zip", "mimeType": "application/zip", "buffer": data}); v.wait_for_timeout(300)
        return v.text_content("#head"), v.text_content("#list")
    def rebuild(change):
        b = io.BytesIO(); src = {n: z.read(n) for n in z.namelist()}; change(src)
        with zipfile.ZipFile(b, "w") as w: [w.writestr(n, d) for n, d in src.items()]
        return b.getvalue()
    assert check(clean)[0].startswith("Every file matches the list"); assert "so does the fingerprint" in check(clean, fp)[0]
    assert "does not match" in check(clean, "0" * 64)[1]
    assert "Changed file: page-text.txt" in check(rebuild(lambda s: s.update({"page-text.txt": s["page-text.txt"] + b"x"})))[1]
    assert "Missing file: original.png" in check(rebuild(lambda s: s.pop("original.png")))[1]
    assert "Extra file: new.txt" in check(rebuild(lambda s: s.update({"new.txt": b"x"})))[1]
    assert "not a ZIP" in check(b"hello world, not a zip at all")[1]
    print("PASS verify page: changed, missing, extra and wrong fingerprint are all caught")
    v.screenshot(path=str(tmp / "verify.png")); v.close()

    # black out: no route gives the hidden text
    e.bring_to_front(); e.keyboard.press("x"); b = e.locator("#cv").bounding_box(); e.mouse.move(b["x"] + 2, b["y"] + 2); e.mouse.down(); e.mouse.move(b["x"] + b["width"] - 2, b["y"] + 60, steps=4); e.mouse.up(); e.wait_for_timeout(300)
    assert e.is_disabled("#txtBtn") and e.is_visible("#flatBtn")
    hid = zipfile.ZipFile(io.BytesIO(save("#bunBtn", e))); assert set(hid.namelist()) == {"manifest.json", "exported.png"}, hid.namelist()
    assert not any(b"ALICE-SECRET" in hid.read(n) for n in hid.namelist())
    # a blur over the black box must not bring the picture back
    px = "() => { const c = exportCanvas(), d = c.getContext('2d').getImageData(c.width >> 1, 20, 1, 1).data; return [d[0], d[1], d[2]]; }"
    assert e.evaluate(px) == [11, 13, 16]
    e.keyboard.press("b"); e.mouse.move(b["x"] + 2, b["y"] + 2); e.mouse.down(); e.mouse.move(b["x"] + b["width"] - 2, b["y"] + 80, steps=4); e.mouse.up(); e.wait_for_timeout(300)
    assert e.evaluate("() => objs.map(o => o.t)") == ["blackout", "blur"] and e.evaluate(px) == [11, 13, 16]
    e.screenshot(path=str(tmp / "editor-hidden.png"))
    e.once("dialog", lambda d: d.accept()); e.click("#flatBtn"); e.wait_for_timeout(900)
    left = e.evaluate("() => get(cap.id).then(async c => ({ text: c.text, html: c.html, objs: c.edits.objs.length, px: await createImageBitmap(c.blob).then(b => { const v = new OffscreenCanvas(b.width, b.height), x = v.getContext('2d'); x.drawImage(b, 0, 0); return [...x.getImageData(b.width >> 1, 20, 1, 1).data].slice(0, 3); }) }))")
    assert left["px"] == [11, 13, 16] and not left.get("text") and not left.get("html") and left["objs"] == 0, left
    e.keyboard.press("Control+z"); assert e.is_hidden("#txtBtn")
    e.close(); print("PASS hidden parts: text blocked, bundle leaves out the original, delete removes it")

    # page source is kept only when asked for; a shrunken page says so
    huge = ctx.new_page(); huge.goto(URL + "/huge.html"); sw.evaluate("chrome.storage.local.set({ lassolveCaptureMode: 'quick', lassolveKeepHtml: true })")
    start(tid(huge.url)); e = editor(480); r = sw.evaluate(SAVED); assert r["scale"] < 1 and "scale" in r["note"], r
    assert "page.html.txt" in zipfile.ZipFile(io.BytesIO(save("#bunBtn", e))).namelist(); print("PASS reduced scale is stated:", r["note"][:110])

    # the popup opened in its own tab works on the page it was opened for
    e.close(); pop = ctx.new_page(); pop.goto(f"chrome-extension://{eid}/popup.html?for={tid(huge.url)}"); pop.wait_for_timeout(600)
    assert pop.locator('[data-tool="slides"]').count() == 0; pop.evaluate("document.querySelector('[data-tool=visible]').click()"); e = editor()
    assert "huge.html" in e.evaluate("() => cap.url"); print("PASS the popup in a tab captures the right page")
    ctx.close()
print("All 1.6.2 tests passed. Screens in", tmp)
