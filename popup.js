/* Lassolve popup */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const PAGE_ONLY = ["area", "fullpage", "visible", "lasso", "element", "scrape", "pick", "media", "hidden", "inspect", "eyedropper", "palette"];
let tab;
/* 1.5.2: "Open in a tab" shows this panel in a full tab, for anyone who can't reach part of the small popup (browser zoom, large
   text, a small screen). The tab remembers which page it was opened for (?for=<tab id>), and tools act on that page. */
const FOR = Number(new URLSearchParams(location.search).get("for")) || 0;
if (FOR) document.documentElement.classList.add("tabmode");
(async () => {
  $("#ver").textContent = "v" + chrome.runtime.getManifest().version;
  if (/Mac|iPhone|iPad/.test(navigator.userAgentData?.platform || navigator.platform)) $("#heroKey").textContent = "⌥⇧A"; // Option+Shift+A on a Mac
  tab = FOR ? await chrome.tabs.get(FOR).catch(() => null) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  $("#openTab").onclick = e => { e.preventDefault(); chrome.tabs.create({ url: `popup.html?for=${tab?.id || ""}` }); window.close(); };
  fitCheck();
  const ok = /^(https?|file):/.test(tab?.url || "");
  if (!ok) { $("#blocked").hidden = false; $$("[data-tool], [data-fx]").forEach(b => { if (PAGE_ONLY.includes(b.dataset.tool) || b.dataset.fx) { b.disabled = true; b.title = "Not available on this page. Open a normal website."; } }); }
  else { try { const on = await chrome.tabs.sendMessage(tab.id, { type: "fxState" }); (on || []).forEach(n => $(`[data-fx="${n}"]`)?.setAttribute("aria-pressed", "true")); } catch {} }
  fxSummary();
  recent();
  /* 1.5.8: live progress with Stop. The popup closes when a tool starts, so the
     progress lives here for when it is reopened mid-capture (or open as a tab):
     it polls the background worker, which reports each stitched page. */
  pollCapture(); setInterval(pollCapture, 600);
})();
async function pollCapture() {
  try {
    const st = await chrome.runtime.sendMessage({ type: "captureState" });
    const card = $("#capProg");
    if (st?.running) { card.hidden = false; $("#capProgText").textContent = st.text || `Captured ${st.step || 0} of ${st.total || "?"} pages so far`; }
    else card.hidden = true;
  } catch {}
}
$("#stopCapture").addEventListener("click", async () => {
  $("#capProgText").textContent = "Stopping — stitching what was captured so far…";
  try { await chrome.runtime.sendMessage({ type: "stopCapture" }); } catch {}
});
/* 1.6.0: full-page capture mode. Careful waits for late-loading content and
   re-shoots blank parts; Quick skips the settle tail for speed. */
function setModeUi(mode) {
  const careful = mode !== "quick";
  $("#modeCareful").setAttribute("aria-pressed", careful);
  $("#modeQuick").setAttribute("aria-pressed", !careful);
  $("#modeCareful").style.background = careful ? "var(--card)" : "";
  $("#modeQuick").style.background = careful ? "" : "var(--card)";
  $("#modeNote").textContent = careful ? "Waits for late-loading content and re-shoots blank parts." : "Faster. A page still loading may be captured mid-render.";
}
try { chrome.storage.local.get("lassolveCaptureMode").then(v => setModeUi(v?.lassolveCaptureMode)).catch(() => setModeUi("careful")); } catch { setModeUi("careful"); }
$("#modeCareful").addEventListener("click", async () => { try { await chrome.storage.local.set({ lassolveCaptureMode: "careful" }); } catch {} setModeUi("careful"); });
$("#modeQuick").addEventListener("click", async () => { try { await chrome.storage.local.set({ lassolveCaptureMode: "quick" }); } catch {} setModeUi("quick"); });
/* 1.6.2: page source is kept only if asked for, because it can hold private details that are not visible on the page */
try { chrome.storage.local.get("lassolveKeepHtml").then(v => ($("#keepHtml").checked = v?.lassolveKeepHtml === true)).catch(() => {}); } catch {}
$("#keepHtml").addEventListener("change", e => chrome.storage.local.set({ lassolveKeepHtml: e.target.checked }));
$$("[data-tool]").forEach(b => b.addEventListener("click", async () => {
  /* In a full tab, Chrome's one-time permission from clicking the toolbar icon doesn't apply, so tools that read or capture the page
     need page access. Ask for it once, with Chrome's own prompt; it can be removed any time in the extension's settings. */
  if (FOR && PAGE_ONLY.includes(b.dataset.tool) && !(await pageAccess())) {
    $("#blocked").hidden = false;
    $("#blockedText").textContent = "Lassolve needs your permission to work on the page from a separate tab. Or go to the page and press Alt+Shift+L (Option+Shift+L on a Mac) to open Lassolve there.";
    return;
  }
  const r = await chrome.runtime.sendMessage({ type: "run", tool: b.dataset.tool, tabId: FOR || undefined });
  if (r?.error) { $("#blocked").hidden = false; $("#blockedText").textContent = r.error; return; }
  if (!FOR) window.close();
}));
$$("[data-fx]").forEach(b => b.addEventListener("click", async () => {
  const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on);
  const r = await chrome.runtime.sendMessage({ type: "fx", name: b.dataset.fx, on, tabId: FOR || undefined });
  if (Array.isArray(r)) $$("[data-fx]").forEach(x => x.setAttribute("aria-pressed", r.includes(x.dataset.fx)));
  fxSummary();
}));
/* how many page effects are on, with a quick way to turn them all off */
function fxSummary() { const n = $$('[data-fx][aria-pressed="true"]').length, c = $("#fxCount"); c.hidden = !n; c.textContent = `${n} on`; $("#fxOff").hidden = !n; }
$("#fxOff").addEventListener("click", async () => {
  for (const b of $$('[data-fx][aria-pressed="true"]')) { b.setAttribute("aria-pressed", "false"); await chrome.runtime.sendMessage({ type: "fx", name: b.dataset.fx, on: false, tabId: FOR || undefined }).catch(() => {}); }
  fxSummary(); $("#fx button")?.focus();
});
function recent() {
  const q = indexedDB.open("lassoft", 1) /* internal name kept, so captures saved before the rename to Lassolve stay */; q.onupgradeneeded = () => q.result.createObjectStore("caps", { keyPath: "id" });
  q.onsuccess = () => { const all = q.result.transaction("caps").objectStore("caps").getAll(); all.onsuccess = () => {
    const list = all.result.sort((a, b) => b.id - a.id).slice(0, 6); if (!list.length) return; $("#recentSec").hidden = false;
    $("#recent").innerHTML = list.map(c => `<button data-id="${c.id}" title="${(c.title || "").replace(/"/g, "&quot;")}"><img src="${c.thumb}" alt=""><span>${(c.host || "Capture").replace(/</g, "")}</span></button>`).join("");
    $("#recent").onclick = e => { const b = e.target.closest("button"); if (b) { chrome.tabs.create({ url: `editor.html?id=${b.dataset.id}` }); window.close(); } };
  }; };
}

/* 1.5.2: if anything is still wider than the window (for example with browser zoom or very large text), switch to the compact,
   two-column layout, so nothing sits out of reach on the right. The style rules already shrink to fit; this is the safety net. */
/* 1.5.5: Chrome sizes a popup window to fit its content, so the popup must keep its natural 380-pixel width: limiting it to the
   window's width (as 1.5.2 did) made window and content wait for each other, and the popup shrank to a sliver.
   Only if Chrome then gives a narrower window (as with heavy browser zoom) does the popup shrink to fit it, never below 150 pixels. */
function fitCheck() {
  const w = window.innerWidth, h = document.documentElement, b = document.body;
  if (FOR || w < 150) return;                                  // a full tab, or a window still opening
  if (w < 372) { b.style.width = w + "px"; h.classList.add("compact"); if (w < 300) h.classList.add("tight"); }
  else { b.style.width = ""; h.classList.remove("compact", "tight"); }
}
setTimeout(fitCheck, 150);
window.addEventListener("resize", fitCheck);

async function pageAccess() {
  const want = { origins: ["<all_urls>"] };
  try { return (await chrome.permissions.contains(want)) || (await chrome.permissions.request(want)); } catch { return false; }
}
