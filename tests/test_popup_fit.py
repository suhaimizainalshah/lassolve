"""The popup must fit its window at every zoom level: browser zoom gives it fewer CSS pixels. Run: python tests/test_popup_fit.py"""
from pathlib import Path
from playwright.sync_api import sync_playwright
POPUP = (Path(__file__).resolve().parent.parent / "popup.html").as_uri()
with sync_playwright() as pw:
    b = pw.chromium.launch()
    # Chrome opens a popup small and grows it to the content's width, so the popup must ask for its full 380 pixels.
    # (1.5.2 to 1.5.4 limited the popup to the window's width, and it opened as a sliver.)
    p = b.new_page(viewport={"width": 30, "height": 600}); p.goto(POPUP); p.wait_for_timeout(400)
    asks = p.evaluate("Math.round(document.body.getBoundingClientRect().width)")
    assert asks == 380, f"the popup asks Chrome for {asks} px, not 380"
    print(f"opening: asks Chrome for {asks} px"); p.close()
    for zoom in (100, 125, 150, 175, 200, 250):
        p = b.new_page(viewport={"width": round(380 * 100 / zoom), "height": round(600 * 100 / zoom)}); p.goto(POPUP); p.wait_for_timeout(400)
        r = p.evaluate("({w: innerWidth, page: document.documentElement.scrollWidth, past: [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).length})")
        assert r["page"] <= r["w"] and r["past"] == 0, (zoom, r)
        print(f"{zoom}% zoom: fits ({r['w']} px wide)"); p.close()
    b.close()
