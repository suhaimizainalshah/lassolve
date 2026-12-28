/* Lassolve: check an evidence bundle offline. Everything from the bundle is shown as plain text. */
const $ = s => document.querySelector(s);
async function run() {
  const f = $("#file").files[0]; if (!f) return; $("#out").hidden = false; $("#list").replaceChildren(); $("#facts").replaceChildren();
  let r; try { r = await LassolveBundle.check(new Uint8Array(await f.arrayBuffer()), $("#want").value); } catch (e) { r = { ok: false, problems: [e.message], fingerprint: null, manifest: null }; }
  $("#head").className = r.ok ? "ok" : "bad";
  $("#head").textContent = !r.ok ? "This bundle does not pass" : r.compared ? "Every file matches, and so does the fingerprint" : "Every file matches the list in this bundle";
  for (const p of r.problems) { const li = document.createElement("li"); li.textContent = p; $("#list").append(li); }
  const rec = r.manifest?.record || {}, rows = [["Page", rec.page?.title], ["Address", rec.page?.url], ["Captured", rec.capturedAt], ["Files", r.manifest?.files.map(x => x.name).join(", ")], ["Left out", (rec.withheld || []).map(w => w.reason).join(" ")], ["Fingerprint", r.fingerprint]];
  for (const [k, v] of rows) if (v) { const a = document.createElement("dt"), b = document.createElement("dd"); a.textContent = k; b.textContent = String(v); $("#facts").append(a, b); }
}
$("#file").onchange = run; $("#want").oninput = run;
