/* Lassolve evidence bundle: a plain ZIP (no compression) plus manifest.json with the SHA-256 of every file. No network, no libraries. */
const LassolveBundle = (() => {
  const T = new TextEncoder(), D = new TextDecoder("utf-8", { fatal: true }), FORMAT = "lassolve-evidence-bundle@1", MAX = 500e6;
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = u => { let c = ~0; for (const b of u) c = table[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const sha = async u => [...new Uint8Array(await crypto.subtle.digest("SHA-256", u))].map(b => b.toString(16).padStart(2, "0")).join("");
  function zip(files) {
    const parts = [], dir = []; let at = 0, dirLen = 0;
    for (const [name, data] of files) {
      const n = T.encode(name), c = crc(data), head = (len, sig, skip) => { const v = new DataView(new ArrayBuffer(len)); v.setUint32(0, sig, true); let p = skip; v.setUint16(p, 20, true); v.setUint16(p + 2, 0x800, true); v.setUint16(p + 8, 0x21, true); v.setUint32(p + 10, c, true); v.setUint32(p + 14, data.length, true); v.setUint32(p + 18, data.length, true); v.setUint16(p + 22, n.length, true); return v; };
      const l = head(30, 0x04034b50, 4), d = head(46, 0x02014b50, 6); d.setUint16(4, 20, true); d.setUint32(42, at, true);
      parts.push(new Uint8Array(l.buffer), n, data); dir.push(new Uint8Array(d.buffer), n); at += 30 + n.length + data.length; dirLen += 46 + n.length;
    }
    const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, dirLen, true); e.setUint32(16, at, true);
    const all = [...parts, ...dir, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((s, p) => s + p.length, 0)); let p = 0; for (const a of all) { out.set(a, p); p += a.length; } return out;
  }
  function unzip(u) {
    const v = new DataView(u.buffer, u.byteOffset, u.length), bad = m => { throw new Error(m); };
    if (u.length > MAX) bad("This file is too large to check here."); let e = u.length - 22;
    while (e >= 0 && e > u.length - 65558 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0 || v.getUint32(e, true) !== 0x06054b50) bad("This is not a ZIP file.");
    const files = [], count = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true);
    for (let i = 0; i < count; i++) {
      if (p + 46 > u.length || v.getUint32(p, true) !== 0x02014b50) bad("The ZIP file is damaged.");
      const method = v.getUint16(p + 10, true), size = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true), name = D.decode(u.subarray(p + 46, p + 46 + nl));
      if (method !== 0) bad("This ZIP was packed again by another program. Check the original file from Lassolve.");
      if (at + 30 > u.length || v.getUint32(at, true) !== 0x04034b50) bad("The ZIP file is damaged.");
      const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true); if (start + size > u.length) bad("The ZIP file is damaged.");
      files.push([name, u.subarray(start, start + size)]); p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return files;
  }
  async function make(files, record) {
    const list = []; for (const [name, data] of files) list.push({ name, bytes: data.length, sha256: await sha(data) });
    const manifest = T.encode(JSON.stringify({ format: FORMAT, files: list, record }, null, 2));
    return { zip: zip([["manifest.json", manifest], ...files]), fingerprint: await sha(manifest) };
  }
  /* problems: changed, missing, extra or repeated files, and a fingerprint that does not match the one the checker was given */
  async function check(bytes, expected = "") {
    const files = unzip(bytes), problems = [], names = files.map(f => f[0]), get = n => files.find(f => f[0] === n)?.[1];
    names.filter((n, i) => names.indexOf(n) !== i).forEach(n => problems.push(`Repeated file: ${n}`));
    const raw = get("manifest.json"); if (!raw) return { ok: false, problems: ["The list of fingerprints, manifest.json, is missing."], fingerprint: null, manifest: null };
    let m; try { m = JSON.parse(D.decode(raw)); } catch { m = null; }
    if (m?.format !== FORMAT || !Array.isArray(m.files) || !m.files.length) return { ok: false, problems: ["The list of fingerprints can't be read."], fingerprint: await sha(raw), manifest: null };
    for (const f of m.files) { const d = get(f.name); if (!d) problems.push(`Missing file: ${f.name}`); else if (d.length !== f.bytes || (await sha(d)) !== f.sha256) problems.push(`Changed file: ${f.name}`); }
    names.filter(n => n !== "manifest.json" && !m.files.some(f => f.name === n)).forEach(n => problems.push(`Extra file: ${n}`));
    const fingerprint = await sha(raw), want = expected.toLowerCase().replace(/[^0-9a-f]/g, ""); let compared = null;
    if (expected.trim()) { compared = want === fingerprint; if (!compared) problems.push("The bundle fingerprint does not match the one you were given."); }
    return { ok: !problems.length, problems, fingerprint, compared, manifest: m };
  }
  return { make, check, zip, unzip };
})();
