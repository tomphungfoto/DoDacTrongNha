/* Cầu nối giữa giao diện và Google Apps Script: đăng nhập, đồng bộ, ảnh, lưu tạm để xem khi mất mạng. */
(() => {
  const get = k => { try { return localStorage.getItem("dodac." + k); } catch (e) { return null; } };
  const put = (k, v) => { try { v === null ? localStorage.removeItem("dodac." + k) : localStorage.setItem("dodac." + k, v); } catch (e) {} };
  const $ = i => document.getElementById(i);
  let tok = get("tok"), st = { rev: -1, rooms: [], items: [] }, live = false, subs = [], openGate, lastSync = 0, pulling = null;
  try { st = JSON.parse(get("data")) || st; } catch (e) {}
  const gate = new Promise(r => openGate = r);

  async function api(a, d) {
    let j;
    try { const r = await fetch(API_URL, { method: "POST", body: JSON.stringify({ a, t: tok, ...d }), signal: AbortSignal.timeout?.(60000) }); j = await r.json(); }
    catch (e) { throw { code: "unavailable", message: "Không kết nối được. Kiểm tra mạng rồi thử lại." }; }
    if (j.ok) return j.r;
    if (j.code === "auth") lockOut(j.message);
    throw { code: j.code, message: j.message };
  }

  /* Dữ liệu */
  const fire = () => subs.forEach(([c, f]) => f(snap(c)));
  const snap = c => ({ docs: st[c].map(({ id, ...d }) => ({ id, exists: true, data: () => d })), metadata: { fromCache: !live } });
  const keep = () => put("data", JSON.stringify(st));
  const badge = () => { const b = $("offline"); if (b) b.hidden = live; };
  function pull() {
    if (pulling || !tok) return pulling;
    return pulling = (async () => {
      try {
        const r = await api("pull", { rev: st.rev, see: !!st.see }), was = live; live = true; lastSync = Date.now();
        if (r.items) { if (r.see !== st.see) st.rev = -2; if (r.rev >= st.rev) { st = r; keep(); } fire(); } else if (!was) fire();
      } catch (e) { live = false; }
      badge(); pulling = null;
    })();
  }
  async function write(ops) {
    if (pulling) await pulling;
    const r = await api("write", { ops });
    for (const o of ops) {
      const [c, id] = o.path.split("/"), i = st[c].findIndex(x => x.id === id);
      if (o.op === "delete") { if (i >= 0) st[c] = st[c].filter(x => x.id !== id); }
      else if (i < 0) st[c] = [...st[c], { ...o.data, id }];
      else st[c] = st[c].map(x => x.id === id ? { ...(o.op === "update" ? x : {}), ...o.data, id } : x);
    }
    /* Máy khác vừa sửa xen vào: lần kéo sau sẽ lấy lại toàn bộ */
    if (r.rev === st.rev + 1) st.rev = r.rev; else { st.rev = -1; setTimeout(pull, 50); }
    keep(); fire();
  }
  window.SEE = () => st.see === true;
  const db = {
    bulk: write,
    doc: path => ({ set: data => write([{ op: "set", path, data }]), update: data => write([{ op: "update", path, data }]), delete: () => write([{ op: "delete", path }]) }),
    collection: c => ({ onSnapshot: f => { subs.push([c, f]); if (live || st.rev >= 0) setTimeout(() => f(snap(c))); } })
  };
  setInterval(() => { if (document.visibilityState === "visible") pull(); }, 30000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - lastSync > 5000) pull(); });
  addEventListener("online", () => pull());

  /* Ảnh: tải một lần rồi giữ trong máy */
  const PC = "dodac-anh", mem = new Map(), wait = []; let run = 0;
  const key = id => new URL("anh/" + id, location.href).href;
  const store = async (id, blob) => { mem.set(id, URL.createObjectURL(blob)); try { await (await caches.open(PC)).put(key(id), new Response(blob)); } catch (e) {} };
  const b64blob = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Blob([u], { type: "image/jpeg" }); };
  const blob64 = b => new Promise((r, x) => { const f = new FileReader; f.onload = () => r(f.result.split(",")[1]); f.onerror = x; f.readAsDataURL(b); });
  async function fetchPic(id) {
    if (mem.has(id)) return;
    try { const h = await (await caches.open(PC)).match(key(id)); if (h) { mem.set(id, URL.createObjectURL(await h.blob())); return; } } catch (e) {}
    await store(id, b64blob((await api("photo", { id })).b64));
  }
  function next() {
    if (run >= 3 || !wait.length) return;
    const id = wait.shift(); run++;
    fetchPic(id).then(() => document.querySelectorAll("img[data-p]").forEach(i => { if (i.dataset.p === id) i.src = mem.get(id); })).catch(() => {}).finally(() => { asked.delete(id); run--; next(); });
    next();
  }
  const asked = new Set;
  window.PIC = id => { if (mem.has(id)) return mem.get(id); if (!asked.has(id)) { asked.add(id); wait.push(id); setTimeout(next); } return ""; };
  window.PICDATA = async id => { await fetchPic(id); return (await fetch(mem.get(id))).blob(); };
  const assets = {
    upload: async blob => { const { id } = await api("upload", { b64: await blob64(blob) }); await store(id, blob); return { id }; },
    delete: async id => { await api("delphoto", { id }); mem.delete(id); try { await (await caches.open(PC)).delete(key(id)); } catch (e) {} }
  };

  /* Lưu tệp về máy */
  window.SHAREFILE = async f => {
    if (/iPhone|iPad/.test(navigator.userAgent) && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === "AbortError") return; } }
    const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  const downloads = { save: ({ filename, data }) => window.SHAREFILE(new File([data], filename, { type: /json$/.test(filename) ? "application/json" : "text/csv" })) };

  window.claude = { use: async n => { await gate; return { db, assets, downloads }[n] || null; } };

  /* Nhập từ bản sao lưu */
  async function restore(file, say) {
    let b; try { b = JSON.parse(await file.text()); } catch (e) { throw { message: "Tệp này không phải bản sao lưu." }; }
    if (b?.app !== "do-dac" || !Array.isArray(b.items) || !Array.isArray(b.rooms)) throw { message: "Tệp này không phải bản sao lưu." };
    await pull(); if (!live) throw { message: "Không kết nối được. Kiểm tra mạng rồi thử lại." };
    const map = {}, rooms = [];
    for (const { id, ...d } of b.rooms) { const same = st.rooms.find(r => r.id === id || r.name === d.name); if (same) { map[id] = same.id; const t = Object.fromEntries(Object.entries(d).filter(([k, v]) => k.startsWith("q_") && v && !same[k])); if (Object.keys(t).length) rooms.push({ op: "update", path: "rooms/" + same.id, data: t }); } else { map[id] = id; rooms.push({ op: "set", path: "rooms/" + id, data: d }); } }
    if (rooms.length) await write(rooms);
    const add = b.items.filter(i => !st.items.some(x => x.id === i.id)), pics = {}; let n = 0;
    for (const { id, ...d } of add) {
      say(`Đang nhập ${++n}/${add.length} món…`);
      const p = d.photo; d.room = map[d.room] || d.room;
      if (p && b.photos?.[p]) d.photo = pics[p] ||= (await assets.upload(b64blob(b.photos[p]))).id; else d.photo = "";
      await write([{ op: "set", path: "items/" + id, data: d }]);
    }
    return [add.length, b.items.length - add.length];
  }

  /* Màn hình đăng nhập và tài khoản */
  function lockOut(m) { tok = null; put("tok", null); live = false; $("lm").textContent = m || ""; if (!$("login").open) $("login").showModal(); }
  function start() {
    const L = $("login");
    L.addEventListener("cancel", e => e.preventDefault());
    $("ln").value = get("name") || "";
    if (!API_URL) { L.showModal(); $("lm").textContent = "App chưa nối với Google Sheet. Cần điền link Apps Script vào tệp config.js."; $("lb").disabled = true; return; }
    if (tok) { openGate(); pull(); } else L.showModal();
    $("lf").onsubmit = async e => {
      e.preventDefault(); $("lb").disabled = true; $("lb").textContent = "Đang log in…"; $("lm").textContent = "";
      try {
        const r = await api("login", { name: $("ln").value, pin: $("lp").value });
        tok = r.t; put("tok", tok); put("name", r.name); $("lp").value = ""; L.close(); openGate(); pull();
      } catch (x) { $("lm").textContent = x.message; }
      $("lb").disabled = false; $("lb").textContent = "Log in";
    };
    /* Quên PIN */
    const step = n => { $("lf").hidden = n > 0; $("ff").hidden = n !== 1; $("rf").hidden = n !== 2; $("lm").textContent = $("fm").textContent = $("rm").textContent = ""; };
    const run = async (b, m, fn) => { b.disabled = true; m.textContent = ""; try { await fn(); } catch (x) { m.textContent = x.message; } b.disabled = false; };
    $("lq").onclick = () => { step(1); $("fn").value = $("ln").value; $("fn").focus(); };
    $("fb").onclick = $("rb").onclick = () => step(0);
    const send = () => api("forgot", { name: $("fn").value });
    $("ff").onsubmit = e => { e.preventDefault(); run($("fs"), $("fm"), async () => { await send(); step(2); $("rc").focus(); }); };
    $("rs").onclick = () => run($("rs"), $("rm"), async () => { await send(); $("rm").textContent = "Đã gửi lại. Dùng mã trong email mới nhất."; });
    $("rf").onsubmit = e => { e.preventDefault(); run($("rok"), $("rm"), async () => {
      if ($("rp").value !== $("rp2").value) throw { message: "Hai lần nhập PIN chưa giống nhau." };
      await api("reset", { name: $("fn").value, code: $("rc").value, pin: $("rp").value });
      $("ln").value = $("fn").value; $("rc").value = $("rp").value = $("rp2").value = ""; step(0); $("lm").textContent = "Đã đổi PIN. Mời log in bằng PIN mới."; $("lp").focus();
    }); };
    const A = $("acc"), msg = m => $("am").textContent = m;
    $("me").onclick = () => { $("an").textContent = "Đang dùng: " + (get("name") || ""); msg(""); A.showModal(); const n = window.PRICES?.() || 0; $("apr").hidden = !n; $("apr").textContent = `Tách giá khỏi ghi chú (${n} món)`; $("ae").textContent = ""; api("me").then(r => $("ae").textContent = r.email ? "Email lấy lại PIN: " + r.email : "Chưa có email để lấy lại PIN khi quên. Hãy thêm bên dưới.").catch(() => {}); };
    $("aef").onsubmit = async e => { e.preventDefault(); try { const m = await api("email", { pin: $("aep").value, email: $("aem").value }); $("aep").value = $("aem").value = ""; $("ae").textContent = "Email lấy lại PIN: " + m; msg("Đã lưu email."); } catch (x) { msg(x.message); } };
    $("apr").onclick = async () => { $("apr").disabled = true; msg("Đang tách…"); try { msg(`Đã chuyển giá của ${await window.PRICES(true)} món sang ô Giá.`); $("apr").hidden = true; } catch (e) { msg(e.message || "Chưa làm được."); } $("apr").disabled = false; };
    $("ax").onclick = () => A.close();
    $("ab").onclick = async () => { msg("Đang gom ảnh…"); try { await window.BACKUP(); msg("Đã tạo bản sao lưu."); } catch (e) { msg(e.message || "Chưa tạo được bản sao lưu."); } };
    $("ai").onchange = async e => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; try { const [n, s] = await restore(f, msg); msg(`Đã nhập ${n} món${s ? `, bỏ qua ${s} món đã có sẵn` : ""}.`); } catch (x) { msg((x.message || "Chưa nhập được.") + " Có thể chọn lại tệp để nhập tiếp, không bị trùng."); } };
    $("apf").onsubmit = async e => { e.preventDefault(); try { await api("pin", { old: $("ao").value, pin: $("ap").value }); $("ao").value = $("ap").value = ""; msg("Đã đổi mã PIN."); } catch (x) { msg(x.message); } };
    $("al").onclick = async () => { api("logout").catch(() => {}); ["tok", "data"].forEach(k => put(k, null)); try { await caches.delete(PC); } catch (e) {} location.reload(); };
  }
  document.addEventListener("DOMContentLoaded", start);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
