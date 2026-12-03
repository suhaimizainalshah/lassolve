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
async function shot(windowId) {
  const gap = Date.now() - lastShot; if (gap < 560) await wait(560 - gap);
  const url = await chrome.tabs.captureVisibleTab(windowId, { format: "png" }); lastShot = Date.now();
  return createImageBitmap(await (await fetch(url)).blob());
}
async function captureRect(tab, rect, points, kind, title) {
  const send = m => chrome.tabs.sendMessage(tab.id, m), m = await send({ type: "prepare", rect }), dpr = m.dpr;
  const sc = m.scroller || null, note = m.note || null;
  /* 1.5.7: two scroll planes. The window plane (the old behaviour) scrolls the window and crops
     from the viewport. The scroller plane scrolls a NESTED container (a viewer overlay's
     scroller) and crops from that container's on-screen box instead: the window never moves,
     and the underlying page is never in the shot. Both planes share one step loop. */
  let capRect = { x: Math.max(0, rect.x), y: Math.max(0, rect.y), w: Math.min(rect.w, m.docW - Math.max(0, rect.x)), h: Math.min(rect.h, m.docH - Math.max(0, rect.y)) };
  let plane = {
    vpW: m.vw, vpH: m.vh, startX: m.sx, startY: m.sy,
    scroll: async (x, y) => send({ type: "scrollTo", x, y, wait: 200 }),
    screen: (pos, cx, cy) => ({ x: cx - pos.sx, y: cy - pos.sy }),
  };
  if (sc && sc.mode === "nested") {
    capRect = { x: sc.rect.x, y: sc.rect.y, w: sc.rect.w, h: sc.rect.h };
    plane = {
      vpW: sc.clientW, vpH: sc.clientH, startX: sc.startX, startY: sc.startY,
      scroll: async (x, y) => { const r = await send({ type: "scrollScroller", x, y, wait: 200 }); if (!r || r.ok === false) throw new Error(r?.error || "The scroll container disappeared during capture"); return { sx: r.sx, sy: r.sy, boxLeft: r.boxLeft, boxTop: r.boxTop }; },
      screen: (pos, cx, cy) => ({ x: (pos.boxLeft ?? sc.boxLeft) + cx - pos.sx, y: (pos.boxTop ?? sc.boxTop) + cy - pos.sy }),
    };
  } else if (sc && sc.mode === "overlay-visible") {
    capRect = { x: sc.rect.x + m.sx, y: sc.rect.y + m.sy, w: sc.rect.w, h: sc.rect.h }; // the overlay's visible box only; it fits the viewport, so no scrolling
  }
  if (capRect.w <= 0 || capRect.h <= 0) throw new Error("Nothing to capture there.");
  let W = capRect.w * dpr, H = capRect.h * dpr, scale = 1; if (H > 30000) scale = 30000 / H; if (W * H * scale * scale > 2.4e8) scale = Math.sqrt(2.4e8 / (W * H));
  const cv = new OffscreenCanvas(Math.max(1, Math.round(W * scale)), Math.max(1, Math.round(H * scale))), x = cv.getContext("2d");
  const orig = { x: m.sx, y: m.sy };
  try {
    await wait(60);
    const fits = capRect.x >= plane.startX && capRect.y >= plane.startY && capRect.x + capRect.w <= plane.startX + plane.vpW + 1 && capRect.y + capRect.h <= plane.startY + plane.vpH + 1;
    const steps = []; if (fits) steps.push([plane.startX, plane.startY]); else for (let y = capRect.y; y < capRect.y + capRect.h; y += plane.vpH) for (let xx = capRect.x; xx < capRect.x + capRect.w; xx += plane.vpW) steps.push([xx, y]);
    for (let i = 0; i < steps.length; i++) {
      let pos = { sx: plane.startX, sy: plane.startY, boxLeft: sc?.boxLeft, boxTop: sc?.boxTop };
      if (!fits) { const r = await plane.scroll(steps[i][0], steps[i][1]); pos = { sx: r.sx, sy: r.sy, boxLeft: r.boxLeft, boxTop: r.boxTop }; if (i > 0) await send({ type: "hideFixed" }); }
      if (steps.length > 1) chrome.action.setBadgeText({ tabId: tab.id, text: `${i + 1}/${steps.length}` });
      const bmp = await shot(tab.windowId);
      const vx0 = Math.max(capRect.x, pos.sx), vy0 = Math.max(capRect.y, pos.sy), vx1 = Math.min(capRect.x + capRect.w, pos.sx + plane.vpW), vy1 = Math.min(capRect.y + capRect.h, pos.sy + plane.vpH);
      if (vx1 > vx0 && vy1 > vy0) { const s0 = plane.screen(pos, vx0, vy0); x.drawImage(bmp, s0.x * dpr, s0.y * dpr, (vx1 - vx0) * dpr, (vy1 - vy0) * dpr, (vx0 - capRect.x) * dpr * scale, (vy0 - capRect.y) * dpr * scale, (vx1 - vx0) * dpr * scale, (vy1 - vy0) * dpr * scale); }
      bmp.close();
    }
  } finally { await send({ type: "restore", scroll: orig }).catch(() => {}); chrome.action.setBadgeText({ tabId: tab.id, text: "" }); }
  let out = cv;
  if (points?.length > 2) {
    out = new OffscreenCanvas(cv.width, cv.height); const o = out.getContext("2d"), k = dpr * scale;
    // lasso points arrive in document coordinates; in scroller mode convert them to content coordinates first
    const pts = sc?.mode === "nested" ? points.map(([qx, qy]) => [qx - sc.originX, qy - sc.originY]) : points;
    o.beginPath(); pts.forEach(([qx, qy], i) => o[i ? "lineTo" : "moveTo"]((qx - capRect.x) * k, (qy - capRect.y) * k)); o.closePath(); o.clip(); o.drawImage(cv, 0, 0);
  }
  const blob = await out.convertToBlob({ type: "image/png" }), id = Date.now();
  let host = ""; try { host = new URL(tab.url).hostname.replace(/^www\./, ""); } catch {}
  await saveCapture({ id, blob, w: out.width, h: out.height, title: title || tab.title || "", url: tab.url, host, kind, dpr, note: note || undefined, thumb: await thumbOf(out) });
  await chrome.tabs.create({ url: `editor.html?id=${id}`, index: tab.index + 1 });
  return { ok: true, id, note };
}

/* ---------- messages ---------- */
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m.type === "run") { (async () => { const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); reply(await runTool(tab, m.tool)); })(); return true; }
  if (m.type === "captureRect" && sender.tab) { captureRect(sender.tab, m.rect, m.points, m.kind, m.title).then(reply).catch(e => reply({ error: "Couldn’t capture this page: " + (e.message || e) })); return true; }
  if (m.type === "snap" && sender.tab) { (async () => { try { const url = await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: "jpeg", quality: 85 }); const b = await createImageBitmap(await (await fetch(url)).blob()); reply({ url, w: b.width, h: b.height }); } catch { reply(null); } })(); return true; }
  if (m.type === "download") { chrome.downloads.download({ url: m.url, filename: m.filename?.replace(/[\\:*?"<>|]+/g, "_"), conflictAction: "uniquify" }).then(id => reply({ id })).catch(e => reply({ error: String(e) })); return true; }
  if (m.type === "fx") { (async () => { const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); try { await inject(tab.id); reply(await chrome.tabs.sendMessage(tab.id, m)); } catch (e) { reply({ error: String(e) }); } })(); return true; }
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
