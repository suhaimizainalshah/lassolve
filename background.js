/* Lassolve service worker: runs tools, captures and stitches screenshots, stores captures,
   and handles downloads. Nothing is uploaded anywhere. */
const TOOLS_NEED_PAGE = ["area", "lasso", "element", "visible", "fullpage", "scrape", "pick", "media", "hidden", "inspect", "eyedropper", "palette"];
async function inject(tabId) { await chrome.scripting.executeScript({ target: { tabId }, files: ["toolkit.js"] }); }
async function runTool(tab, tool) {
  if (tool === "record") return chrome.tabs.create({ url: "recorder.html" });
  if (tool === "gif") return chrome.tabs.create({ url: "recorder.html#gif" });
  if (tool === "library") return chrome.tabs.create({ url: "editor.html" });
  if (!tab?.id || (tab.url && !/^(https?|file):/.test(tab.url))) return { error: "Chrome doesn’t allow extensions on this page. Try it on a normal website." }; // the address can be hidden from activeTab: try unless it's known
  try { await inject(tab.id); await chrome.tabs.sendMessage(tab.id, { type: "tool", tool }); return { ok: true }; } catch (e) { return { error: String(e.message || e) }; }
}

/* ---------- storage of captures (IndexedDB) ---------- */
const db = () => new Promise((res, rej) => { const r = indexedDB.open("lassoft", 1) /* internal name kept, so captures saved before the rename to Lassolve stay */; r.onupgradeneeded = () => r.result.createObjectStore("caps", { keyPath: "id" }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function saveCapture(rec) {
  const d = await db(); await new Promise((res, rej) => { const tx = d.transaction("caps", "readwrite"); tx.objectStore("caps").put(rec); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  const all = await new Promise(res => { const q = d.transaction("caps").objectStore("caps").getAllKeys(); q.onsuccess = () => res(q.result); });
  if (all.length > 30) { const tx = d.transaction("caps", "readwrite"); all.sort().slice(0, all.length - 30).forEach(k => tx.objectStore("caps").delete(k)); }
}
async function thumbOf(canvas) { const k = Math.min(1, 240 / canvas.width), t = new OffscreenCanvas(Math.max(1, Math.round(canvas.width * k)), Math.max(1, Math.round(canvas.height * k))); t.getContext("2d").drawImage(canvas, 0, 0, t.width, t.height); const b = await t.convertToBlob({ type: "image/jpeg", quality: .7 }); return await blobToDataUrl(b); }
function blobToDataUrl(b) { return new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); }

/* ---------- screenshots ---------- */
let lastShot = 0; const wait = ms => new Promise(r => setTimeout(r, ms));
/* 1.5.8: user-controlled Stop. A capture can run for many steps on a long or
   growing page; the user decides when enough is enough. The popup (reopened
   mid-capture, or open as a tab) and the on-page progress bar both send
   {type:"stopCapture"}; the stitch loop checks the flag after every step and then
   stitches and saves only what was captured so far, instead of continuing to the
   bottom or to the canvas limits. captureState is what the popup polls for live
   progress ("Captured 3 of 8 pages so far"). */
let stopCapture = { requested: false };
let captureState = { running: false, step: 0, total: 0, kind: "", tabId: null, text: "" };
/* 1.6.2: Chrome captures whichever tab is showing in a window, not a chosen tab. So a tab switch mid-capture used to put the
   other tab's page into the picture. safeShot captures only while the wanted tab is showing, counts every tab switch and move
   while the shot is taken, and throws the shot away if anything changed. */
let tabMoves = 0;
chrome.tabs.onActivated.addListener(() => tabMoves++); chrome.tabs.onAttached.addListener(() => tabMoves++); chrome.tabs.onDetached.addListener(() => tabMoves++);
const PAUSE_LIMIT = 240000; // four minutes away from the tab, then save what there is
/* returns { bmp, moved }, or null when the user pressed Stop, closed the tab or stayed away too long */
async function safeShot(tabId, onPause) {
  let moved = false, pausedAt = 0, windowId = null;
  for (;;) {
    const t = await chrome.tabs.get(tabId).catch(() => null); if (!t) return null;
    if (windowId !== null && t.windowId !== windowId) moved = true;
    windowId = t.windowId;
    if (!t.active) {
      moved = true; pausedAt ||= Date.now(); await onPause?.(true);
      if (stopCapture.requested || Date.now() - pausedAt > PAUSE_LIMIT) return null;
      await wait(300); continue;
    }
    if (pausedAt) { pausedAt = 0; await wait(250); await onPause?.(false); } // let the page paint again after the user comes back
    const gap = Date.now() - lastShot; if (gap < 560) await wait(560 - gap);
    const before = tabMoves; let url = null, err = null;
    if (!(await chrome.tabs.get(tabId).catch(() => null))?.active) continue;
    try { url = await chrome.tabs.captureVisibleTab(windowId, { format: "png" }); } catch (e) { err = e; }
    lastShot = Date.now(); await wait(30);
    const after = await chrome.tabs.get(tabId).catch(() => null); if (!after) return null;
    if (!after.active || after.windowId !== windowId || tabMoves !== before) { moved = true; if (stopCapture.requested) return null; continue; }
    if (err) throw err;
    return { bmp: await createImageBitmap(await (await fetch(url)).blob()), moved };
  }
}
const sha256Hex = async buf => [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map(b => b.toString(16).padStart(2, "0")).join("");
async function captureRect(tab, rect, points, kind, title) {
  if (captureState.running) throw new Error("Another capture is still running. Wait for it to finish, or press Stop in the Lassolve popup.");
  const startedAt = new Date().toISOString();
  /* 1.6.0: two capture modes (Cap's Instant/Studio split, adapted).
     Careful (default): full settle tail, growth extension and late-render
     re-shoots. Quick: shorter scroll waits, no tail, no re-shoots — faster,
     but a page still loading may be captured mid-render; the capture note
     says so when that happens. */
  const capMode = (await chrome.storage.local.get("lassolveCaptureMode").catch(() => ({})))?.lassolveCaptureMode === "quick" ? "quick" : "careful";
  const scrollWait = capMode === "quick" ? 80 : 200;
  const stopBeforeStart = stopCapture.requested; // 1.5.8: a Stop pressed while the capture was being set up still counts — it must not be silently discarded when the stitch starts. The flag is cleared by the "captureStarting" message at the action's start, and in the finally below, never here.
  captureState = { running: true, step: 0, total: 0, kind, tabId: tab.id, text: "Starting capture…" };
  const report = (step, total, text) => { totalSteps = Math.max(totalSteps, total || 0);
    captureState = { running: true, step, total, kind, tabId: tab.id, text };
    chrome.tabs.sendMessage(tab.id, { type: "progress", text }).catch(() => {});
    chrome.action.setBadgeText({ tabId: tab.id, text: total > 1 ? `${step}/${total}` : "" }); chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: "#4f46e5" }); chrome.action.setBadgeTextColor?.({ tabId: tab.id, color: "#ffffff" }); /* 1.6.1: explicit badge colours, white on indigo at 6.29:1 instead of browser defaults */
  };
  const send = m => chrome.tabs.sendMessage(tab.id, m), keepHtml = (await chrome.storage.local.get("lassolveKeepHtml").catch(() => ({})))?.lassolveKeepHtml === true, m = await send({ type: "prepare", rect, keepHtml }).catch(e => { captureState = { running: false, step: 0, total: 0, kind, tabId: tab.id, text: "" }; throw e; }), dpr = m.dpr;
  const sc = m.scroller || null, note0 = m.note || null;
  let note = note0;
  /* 1.5.9: a page can be tall from the start yet still empty — lists render
     into a tall layout seconds later, so every step shoots blank background
     and the stitch is a long empty page. Height alone cannot detect that;
     text can. Track the page's text length from prepare through the tail:
     if it grows while capturing, the content was still arriving, and the
     steps shot early must be re-shot once it settles. */
  let text0 = m.textLen ?? null, prevText = text0, textGrew = false, textChanged = false, pageText = m.pageText || null;
  let stopped = false, capturedSteps = 0, capturedH = 0, totalSteps = 0; // capturedH: document px below capRect.y actually drawn
  /* 1.5.7: two scroll planes. The window plane (the old behaviour) scrolls the window and crops
     from the viewport. The scroller plane scrolls a NESTED container (a viewer overlay's
     scroller) and crops from that container's on-screen box instead: the window never moves,
     and the underlying page is never in the shot. Both planes share one step loop. */
  let capRect = { x: Math.max(0, rect.x), y: Math.max(0, rect.y), w: Math.min(rect.w, m.docW - Math.max(0, rect.x)), h: Math.min(rect.h, m.docH - Math.max(0, rect.y)) };
  let plane = {
    vpW: m.vw, vpH: m.vh, startX: m.sx, startY: m.sy,
    scroll: async (x, y) => send({ type: "scrollTo", x, y, wait: scrollWait }),
    screen: (pos, cx, cy) => ({ x: cx - pos.sx, y: cy - pos.sy }),
  };
  if (sc && sc.mode === "nested") {
    capRect = { x: sc.rect.x, y: sc.rect.y, w: sc.rect.w, h: sc.rect.h };
    plane = {
      vpW: sc.clientW, vpH: sc.clientH, startX: sc.startX, startY: sc.startY,
      scroll: async (x, y) => { const r = await send({ type: "scrollScroller", x, y, wait: scrollWait }); if (!r || r.ok === false) throw new Error(r?.error || "The scroll container disappeared during capture"); return { sx: r.sx, sy: r.sy, boxLeft: r.boxLeft, boxTop: r.boxTop }; },
      screen: (pos, cx, cy) => ({ x: (pos.boxLeft ?? sc.boxLeft) + cx - pos.sx, y: (pos.boxTop ?? sc.boxTop) + cy - pos.sy }),
    };
  } else if (sc && sc.mode === "overlay-visible") {
    capRect = { x: sc.rect.x + m.sx, y: sc.rect.y + m.sy, w: sc.rect.w, h: sc.rect.h }; // the overlay's visible box only; it fits the viewport, so no scrolling
  }
  if (capRect.w <= 0 || capRect.h <= 0) { captureState = { running: false, step: 0, total: 0, kind, tabId: tab.id, text: "" }; throw new Error("Nothing to capture there."); }
  let W = capRect.w * dpr, H = capRect.h * dpr, scale = 1; if (H > 30000) scale = 30000 / H; if (W * H * scale * scale > 2.4e8) scale = Math.sqrt(2.4e8 / (W * H));
  let cv = new OffscreenCanvas(Math.max(1, Math.round(W * scale)), Math.max(1, Math.round(H * scale))), x = cv.getContext("2d"); // 1.5.8: let, so the canvas can grow when the page grows mid-capture
  if (scale < 1) note = (note ? note + " " : "") + `This page is too large to save at full size, so the picture was saved at ${Math.round(scale * 100)}% scale.`; // 1.6.2: never shrink without saying so
  const orig = { x: m.sx, y: m.sy }; let halted = "";
  try {
    await wait(60);
    let fits = capRect.x >= plane.startX && capRect.y >= plane.startY && capRect.x + capRect.w <= plane.startX + plane.vpW + 1 && capRect.y + capRect.h <= plane.startY + plane.vpH + 1;
    const steps = []; totalSteps = 0; if (fits) steps.push([plane.startX, plane.startY]); else for (let y = capRect.y; y < capRect.y + capRect.h; y += plane.vpH) for (let xx = capRect.x; xx < capRect.x + capRect.w; xx += plane.vpW) steps.push([xx, y]);
    /* 1.5.8 (extend): the total height was measured once at prepare, so a page
       that keeps loading only captured what had loaded by then. After each step,
       re-measure the document (or the nested scroller) and, if it grew, extend
       the canvas and keep going to capture the newly loaded content. Extension
       stops when the height is stable for 3 re-checks at the bottom, or when the
       canvas caps are reached — a truly endless page must not loop forever. Stop
       still halts immediately at any point. */
    const extendable = kind === "fullpage";
    let capReached = false;
    const measureAndExtend = async () => {
      if (!extendable || capReached || stopCapture.requested) return false;
      const nm = await send({ type: "metrics" }).catch(() => null);
      if (!nm) return false;
      if (nm.pageText) pageText = nm.pageText; // 1.6.0: keep the freshest page text, so late-loading content is in the saved text too
      if (nm.textLen != null) { // 1.5.9: content still arriving?
        textChanged = prevText != null && nm.textLen !== prevText;
        if (text0 != null && nm.textLen > text0 + 50) textGrew = true;
        prevText = nm.textLen;
      }
      // window plane: document height; nested plane: the scroller's scrollHeight (metrics carries scH while a scroller is active)
      const fullH = sc?.mode === "nested" && nm.scH != null ? nm.scH : nm.docH;
      const newH = Math.max(0, fullH - capRect.y);
      if (newH <= capRect.h + 1) return false; // no growth since the last check
      if (newH * dpr * scale > 30000 || W * newH * scale * scale > 2.4e8) { // the canvas caps still apply: stop extending, keep what fits
        capReached = true;
        note = (note ? note + " " : "") + "The page kept growing while capturing, so this capture stops at the size limit (30,000 px tall) — scroll the page to load what you want first, then capture, or press Stop earlier to keep less.";
        return false;
      }
      const oldH = capRect.h;
      const nc = new OffscreenCanvas(cv.width, Math.max(1, Math.round(newH * dpr * scale)));
      nc.getContext("2d").drawImage(cv, 0, 0); cv = nc; x = nc.getContext("2d"); // grow the canvas without losing what is already stitched
      capRect.h = newH; fits = false; // the new steps need scrolling, even if the page first fit in one viewport
      // New steps start exactly at the old bottom (not the next grid line):
      // the last old step's draw was clamped to the old bottom, so starting a
      // grid line later would leave an un-captured band in the stitch.
      for (let y = capRect.y + oldH; y < capRect.y + capRect.h; y += plane.vpH) for (let xx = capRect.x; xx < capRect.x + capRect.w; xx += plane.vpW) steps.push([xx, y]);
      // 1.5.8: re-shoot the first step too. Content may have landed in a region
      // already captured while it was still empty — a page that renders its
      // content after load can fill in above the old bottom — and without this
      // the stitch keeps the empty shell there. The re-shoot sits at an index
      // above 0, so Stop still halts before it if pressed.
      if (steps.length) steps.push([steps[0][0], steps[0][1]]);
      report(capturedSteps, steps.length, `The page grew while capturing — now ${Math.round(capRect.h)}px tall, ${steps.length} pages — press Stop in the popup to keep what you have`);
      return true;
    };
    const runStep = async (i, reshoot = false) => {
      if (i > 0 && stopCapture.requested) { if (!reshoot) stopped = true; return "stop"; } // Stop halts after the step already captured, never mid-shot
      let pos = { sx: plane.startX, sy: plane.startY, boxLeft: sc?.boxLeft, boxTop: sc?.boxTop };
      if (!fits) { const r = await plane.scroll(steps[i][0], steps[i][1]); pos = { sx: r.sx, sy: r.sy, boxLeft: r.boxLeft, boxTop: r.boxTop }; if (i > 0) await send({ type: "hideFixed" }); }
      report(i + 1, steps.length, reshoot ? `The page finished loading while capturing — re-shooting page ${i + 1} of ${steps.length} so nothing is blank` : `Captured ${i + 1} of ${steps.length} pages so far — press Stop in the Lassolve popup to keep what you have`);
      const got = await safeShot(tab.id, async away => {
        captureState = { ...captureState, text: away ? "Paused: go back to the page to carry on, or press Stop to keep what you have" : `Captured ${capturedSteps} of ${steps.length} pages so far` };
        if (away) return chrome.action.setBadgeText({ tabId: tab.id, text: "wait" }).catch(() => {});
        await plane.scroll(fits ? plane.startX : steps[i][0], fits ? plane.startY : steps[i][1]); // the user may have scrolled on the way back
      });
      if (!got) { if (!reshoot) stopped = true; else halted = " The last check for late content was cut short."; if (!stopCapture.requested) halted = " The capture ended because its tab was closed or left for too long."; return "stop"; }
      const bmp = got.bmp;
      if (got.moved) { // back after a switch or a window move: the page must still be the same size, or the pieces won't line up
        const now = await send({ type: "metrics" }).catch(() => null);
        if (!now || now.vw !== m.vw || now.vh !== m.vh || now.dpr !== dpr) { bmp.close(); stopped = true; halted = " The window changed size during the capture."; return "stop"; }
      }
      const vx0 = Math.max(capRect.x, pos.sx), vy0 = Math.max(capRect.y, pos.sy), vx1 = Math.min(capRect.x + capRect.w, pos.sx + plane.vpW), vy1 = Math.min(capRect.y + capRect.h, pos.sy + plane.vpH);
      if (vx1 > vx0 && vy1 > vy0) { const s0 = plane.screen(pos, vx0, vy0); x.drawImage(bmp, s0.x * dpr, s0.y * dpr, (vx1 - vx0) * dpr, (vy1 - vy0) * dpr, (vx0 - capRect.x) * dpr * scale, (vy0 - capRect.y) * dpr * scale, (vx1 - vx0) * dpr * scale, (vy1 - vy0) * dpr * scale); capturedH = Math.max(capturedH, vy1 - capRect.y); }
      bmp.close();
      if (!reshoot) capturedSteps++;
      if (stopCapture.requested || (i === 0 && stopBeforeStart)) { if (!reshoot) stopped = true; return "stop"; } // one step is always finished cleanly, so the stitch stays valid — and a Stop pressed before the stitch started still halts after the first page, so there is something to save
      return "ok";
    };
    for (let i = 0; i < steps.length; i++) {
      if ((await runStep(i)) === "stop") break;
      await measureAndExtend(); // the page may have grown while this step loaded
    }
    /* 1.5.8 tail: at the known bottom, a slow page may still be loading. Re-check
       after a pause; extend and keep capturing while it grows, and finish
       only after 3 consecutive checks with no growth. The tail runs even
       when the page first fit in one viewport: a page that renders its content
       after load can grow after first fitting — at capture time it can be a
       short empty shell that grows seconds later, and a single step shot in
       ~100 ms would otherwise save that blank shell. */
    if (extendable && capMode === "careful" && !stopped && !capReached) {
      let stable = 0;
      while (stable < 3) {
        await wait(600);
        if (stopCapture.requested) { stopped = true; break; }
        const before = steps.length;
        if (await measureAndExtend()) {
          stable = 0;
          for (let i = before; i < steps.length; i++) { if ((await runStep(i)) === "stop") break; await measureAndExtend(); }
          if (stopped) break;
        } else if (textChanged) stable = 0; // 1.5.9: height settled but text still arriving — not stable yet
        else stable++;
      }
    }
    /* 1.5.9: the page's text grew while capturing, so early steps may hold
       blank background where content has since landed. Re-shoot every step
       once, now that height and text have settled. Bounded to 20 steps so a
       huge capture does not double its runtime; Stop during the re-shoot
       keeps the original stitch. Fixed/sticky elements are shown again for
       the first step, as they were when it was first shot. */
    if (extendable && capMode === "careful" && textGrew && !stopped && steps.length <= 20) {
      await send({ type: "showFixed" }).catch(() => {});
      for (let i = 0; i < steps.length; i++) if ((await runStep(i, true)) === "stop") break;
    }
    if (capMode === "quick" && textGrew) note = (note ? note + " " : "") + "Quick mode: this page was still loading while capturing, so parts may be blank or unfinished. Re-capture in Careful mode for an evidence-grade copy.";
    if (stopped) note = (note ? note + " " : "") + `Stopped early by you — this is the first ${capturedSteps} page${capturedSteps === 1 ? "" : "s"} only, not the full page.${halted}`;
    else if (halted) note = (note ? note + " " : "") + halted.trim();
  } finally { await send({ type: "restore", scroll: orig }).catch(() => {}); chrome.action.setBadgeText({ tabId: tab.id, text: "" }); stopCapture.requested = false; // belt and braces: a Stop from this capture must not leak into the next one (the "captureStarting" reset at the next action's start is the main guard)
    captureState = { running: false, step: capturedSteps, total: 0, kind, tabId: tab.id, text: "" }; chrome.tabs.sendMessage(tab.id, { type: "progress", text: null }).catch(() => {}); }
  if (!capturedSteps) throw new Error("Nothing was captured. Keep the page in front while Lassolve captures it.");
  let out = cv;
  if (stopped && capturedH > 0) { // crop the canvas to what was actually drawn; the rest would be blank
    const ch = Math.max(1, Math.round(capturedH * dpr * scale));
    if (ch < cv.height) { const cropped = new OffscreenCanvas(cv.width, ch); cropped.getContext("2d").drawImage(cv, 0, 0); out = cropped; }
  }
  if (points?.length > 2) {
    const src = out; out = new OffscreenCanvas(src.width, src.height); const o = out.getContext("2d"), k = dpr * scale;
    // lasso points arrive in document coordinates; in scroller mode convert them to content coordinates first
    const pts = sc?.mode === "nested" ? points.map(([qx, qy]) => [qx - sc.originX, qy - sc.originY]) : points;
    o.beginPath(); pts.forEach(([qx, qy], i) => o[i ? "lineTo" : "moveTo"]((qx - capRect.x) * k, (qy - capRect.y) * k)); o.closePath(); o.clip(); o.drawImage(src, 0, 0);
  }
  const blob = await out.convertToBlob({ type: "image/png" }), id = Date.now();
  let host = ""; try { host = new URL(tab.url).hostname.replace(/^www\./, ""); } catch {}
  await saveCapture({ id, blob, w: out.width, h: out.height, title: title || tab.title || "", url: tab.url, host, kind, dpr, note: note || undefined, thumb: await thumbOf(out), text: pageText || undefined, html: m.html || undefined, sha256: await sha256Hex(await blob.arrayBuffer()), meta: { startedAt, finishedAt: new Date().toISOString(), scale: +scale.toFixed(4), browser: navigator.userAgent, lassolve: chrome.runtime.getManifest().version, htmlCut: m.htmlCut || undefined, mode: capMode, steps: capturedSteps, totalSteps, textGrew, reshot: capMode === "careful" && textGrew && !stopped && steps.length <= 20, stopped } });
  await chrome.tabs.create({ url: `editor.html?id=${id}`, index: tab.index + 1 });
  return { ok: true, id, note, stopped };
}

/* 1.6.2: a popup opened in its own tab names the page it is for. Before, that was ignored and the tool ran on the popup's own tab. */
async function toolTab(id, show) {
  if (!id) return (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  const t = await chrome.tabs.get(id).catch(() => null); if (t && show && !t.active) { await chrome.tabs.update(id, { active: true }); await wait(150); } return t;
}

/* ---------- messages ---------- */
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m.type === "stopCapture") { stopCapture.requested = true; reply({ ok: true, stopped: true }); return false; } // 1.5.8: from the popup or the on-page bar; the stitch loop checks after each step
  if (m.type === "captureStarting") { stopCapture.requested = false; reply({ ok: true }); return false; } // 1.5.8: the content script sends this at a capture action's true start (before any setup), so a Stop left over from a previous capture never cuts the next one short
  if (m.type === "captureState") { reply(captureState); return false; } // 1.5.8: what the popup polls for live progress
  if (m.type === "run") { (async () => { const tab = await toolTab(m.tabId, true); reply(await runTool(tab, m.tool)); })(); return true; }
  if (m.type === "captureRect" && sender.tab) { captureRect(sender.tab, m.rect, m.points, m.kind, m.title).then(reply).catch(e => reply({ error: "Couldn’t capture this page: " + (e.message || e) })); return true; }
  if (m.type === "snap" && sender.tab) { (async () => { try { if (!(await chrome.tabs.get(sender.tab.id)).active) return reply(null); const before = tabMoves, url = await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: "jpeg", quality: 85 }); await wait(30); if (tabMoves !== before) return reply(null); const b = await createImageBitmap(await (await fetch(url)).blob()); reply({ url, w: b.width, h: b.height }); } catch { reply(null); } })(); return true; }
  if (m.type === "download") { chrome.downloads.download({ url: m.url, filename: m.filename?.replace(/[\\:*?"<>|]+/g, "_"), conflictAction: "uniquify" }).then(id => reply({ id })).catch(e => reply({ error: String(e) })); return true; }
  if (m.type === "fx") { (async () => { const tab = await toolTab(m.tabId); try { await inject(tab.id); reply(await chrome.tabs.sendMessage(tab.id, m)); } catch (e) { reply({ error: String(e) }); } })(); return true; }
});

/* ---------- menus and shortcuts ---------- */
chrome.runtime.onInstalled.addListener(({ reason }) => {
  const add = (id, title, contexts = ["page", "selection", "image", "link", "video", "audio"]) => chrome.contextMenus.create({ id, title, contexts });
  chrome.contextMenus.create({ id: "lassolve", title: "Lassolve", contexts: ["page", "selection", "image", "link", "video", "audio"] });
  [["area", "Capture an area"], ["fullpage", "Capture the full page"], ["element", "Capture an element"], ["scrape", "Scrape data from this page"], ["media", "Find media and files"], ["hidden", "Show hidden items"]].forEach(([id, t]) => chrome.contextMenus.create({ id, parentId: "lassolve", title: t, contexts: ["page", "selection", "image", "link", "video", "audio"] }));
  void add; if (reason === "install") chrome.tabs.create({ url: "welcome.html" });
});
chrome.contextMenus.onClicked.addListener((info, tab) => runTool(tab, info.menuItemId));
chrome.commands.onCommand.addListener(async cmd => { const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); runTool(tab, { "capture-area": "area", "capture-full": "fullpage", "scrape-page": "scrape" }[cmd] || cmd); });

/* ---------- the address bar ---------- */
const xesc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const activeTab = async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
function omni(keyword, def, items, enter) { // items: [word, description]
  chrome.omnibox.setDefaultSuggestion({ description: def });
  chrome.omnibox.onInputChanged.addListener((text, suggest) => { const t = text.trim().toLowerCase();
    suggest(items.filter(([w]) => !t || w.startsWith(t.split(" ")[0])).slice(0, 6).map(([w, d]) => ({ content: w, description: `<match>${xesc(keyword + " " + w)}</match>  <dim>${xesc(d)}</dim>` }))); });
  chrome.omnibox.onInputEntered.addListener(text => enter(text.trim()));
}
// lasso shot, full, area, element, scrape, media, colours, eyedropper, inspect, hidden, record, library
const LASSO = [["shot", "visible", "Capture what’s on screen"], ["full", "fullpage", "Capture the whole page"], ["area", "area", "Drag to capture an area"], ["element", "element", "Capture one part of the page"], ["scrape", "scrape", "Extract tables and lists"], ["media", "media", "Find images, video and audio"], ["colours", "palette", "See the page’s colours"], ["eyedropper", "eyedropper", "Pick a colour from the screen"], ["inspect", "inspect", "Inspect fonts, sizes and spacing"], ["hidden", "hidden", "Show hidden page details"], ["record", "record", "Record your screen"], ["library", "library", "Open your saved captures"]];
omni("lasso", "Lassolve: type <match>shot</match>, <match>full</match>, <match>area</match>, <match>record</match> and more, or press Enter to capture an area",
  LASSO.map(([w, , d]) => [w, d]), async t => { const w = t.toLowerCase().split(/\s+/)[0] || "area", hit = LASSO.find(([k, tool]) => k === w || tool === w || k.startsWith(w)); runTool(await activeTab(), hit ? hit[1] : "area"); });
