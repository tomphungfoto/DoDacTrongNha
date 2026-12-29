/**
 * Đồ đạc trong nhà: phần máy chủ (Google Apps Script).
 * Dữ liệu nằm trong chính Google Sheet chứa script này, ảnh nằm trong một thư mục Google Drive riêng tư.
 * Lần đầu: chạy hàm setup(), rồi Triển khai > Ứng dụng web (Thực thi: Tôi, Truy cập: Bất kỳ ai).
 */
const TZ = 'Asia/Ho_Chi_Minh';
const S_ITEM = 'Đồ đạc', S_ROOM = 'Phòng', S_USER = 'Thành viên', S_TRASH = 'Đã xoá';
const HEAD_ITEM = ['id', 'Dữ liệu (không sửa)', 'Phòng', 'Chỗ cất', 'Hộp, túi', 'Tên đồ', 'Số lượng', 'Đơn vị', 'Hạn dùng', 'Cho mượn', 'Ghi chú', 'Cập nhật', 'Người sửa', 'Giá (chỉ người có quyền thấy)'];
const HEAD_ROOM = ['id', 'Dữ liệu (không sửa)', 'Tên phòng'];
const HEAD_USER = ['Tên', 'Mã PIN (6 số trở lên)', 'Email (để lấy lại PIN)', 'Xem giá (TRUE nếu được xem)'];
const CODE_MIN = 10, MAX_MAIL = 3;
const DAYS = 180, MAX_FAIL = 8, LOCK_MIN = 15, MAX_PHOTO = 6 * 1024 * 1024;

/* ===== Cài đặt lần đầu ===== */
function setup() {
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(TZ);
  [[S_ITEM, HEAD_ITEM], [S_ROOM, HEAD_ROOM], [S_USER, HEAD_USER], [S_TRASH, HEAD_ITEM]].forEach(([n, h]) => {
    if (ss.getSheetByName(n)) return;
    const s = ss.insertSheet(n);
    s.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold');
    s.getRange(1, 1, s.getMaxRows(), h.length).setNumberFormat('@');
    s.setFrozenRows(1);
    if (n === S_ITEM || n === S_ROOM || n === S_TRASH) s.hideColumns(1, 2);
    if (n === S_USER) s.getRange(2, 1, 2, 2).setValues([['Tom', pin_()], ['Người nhà', pin_()]]);
  });
  sh_(S_USER).getRange(1, 1, 1, HEAD_USER.length).setValues([HEAD_USER]).setFontWeight('bold');
  [S_ITEM, S_TRASH].forEach(n => sh_(n).getRange(1, 1, 1, HEAD_ITEM.length).setValues([HEAD_ITEM]).setFontWeight('bold'));
  // Lần đầu có cột quyền: chỉ người ở dòng đầu tiên được xem giá
  const us = users_();
  if (us.length && !us.some(u => u.raw)) us.forEach((u, i) => sh_(S_USER).getRange(u.row, 4).setNumberFormat('@').setValue(i ? 'FALSE' : 'TRUE'));
  folder_();
  Logger.log('Xong. Mở trang tính "%s" để xem tên và mã PIN.', S_USER);
}
function pin_() { return String(100000 + parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 900000); }
function folder_() {
  const p = PropertiesService.getScriptProperties(), id = p.getProperty('folder');
  if (id) return DriveApp.getFolderById(id);
  const f = DriveApp.createFolder('Ảnh - Đồ đạc trong nhà');
  p.setProperty('folder', f.getId());
  return f;
}

/* ===== Cổng vào ===== */
function doGet() { return out_({ ok: true, app: 'do-dac' }); }
function doPost(e) {
  try {
    const q = JSON.parse(e.postData.contents);
    if (q.a === 'login') return out_({ ok: true, r: login_(q) });
    if (q.a === 'forgot') return out_({ ok: true, r: forgot_(q) });
    if (q.a === 'reset') return out_({ ok: true, r: reset_(q) });
    const me = who_(q.t);
    const f = { pull: pull_, write: write_, photo: photo_, upload: upload_, delphoto: delPhoto_, pin: changePin_, email: setEmail_, me: (q, m) => ({ name: m.name, email: mask_(m.email) }), logout: logout_ }[q.a];
    if (!f) throw err_('bad', 'Yêu cầu không hợp lệ.');
    return out_({ ok: true, r: f(q, me) });
  } catch (x) {
    return out_({ ok: false, code: x.code || 'unavailable', message: x.code ? x.message : 'Máy chủ gặp lỗi.' + (x.message ? ' ' + x.message : '') });
  }
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function err_(code, m) { const e = new Error(m); e.code = code; return e; }
function lock_(fn) {
  const l = LockService.getScriptLock();
  if (!l.tryLock(20000)) throw err_('unavailable', 'Đang bận, thử lại sau vài giây.');
  try { return fn(); } finally { SpreadsheetApp.flush(); l.releaseLock(); }
}

/* ===== Đăng nhập ===== */
function users_() {
  const s = sh_(S_USER), n = s.getLastRow();
  return n < 2 ? [] : s.getRange(2, 1, n - 1, 4).getDisplayValues()
    .map((r, i) => ({ name: r[0].trim(), pin: r[1].trim(), email: r[2].trim(), raw: r[3].trim(), see: /^(true|có|co|x|1|yes)$/i.test(r[3].trim().normalize('NFC')), row: i + 2 })).filter(u => u.name && u.pin.length >= 6);
}
function hash_(s) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)).replace(/=+$/, ''); }
function same_(a, b) { return String(a).trim().normalize('NFC').toLowerCase() === String(b).trim().normalize('NFC').toLowerCase(); }
function findUser_(v) { return String(v || '').trim() ? users_().find(x => same_(x.name, v) || (x.email && same_(x.email, v))) : null; }
function login_(q) {
  return lock_(() => {
    const c = CacheService.getScriptCache(), u = findUser_(q.name);
    const k = 'fail_' + (u ? u.row : 'x'), n = Number(c.get(k)) || 0;
    if (n >= MAX_FAIL) throw err_('locked', 'Nhập sai quá nhiều lần. Thử lại sau ' + LOCK_MIN + ' phút.');
    if (!u || u.pin !== String(q.pin || '').trim()) { c.put(k, String(n + 1), LOCK_MIN * 60); throw err_('login', 'Sai tên hoặc mã PIN.'); }
    c.remove(k);
    const p = PropertiesService.getScriptProperties(), all = p.getProperties(), now = Date.now();
    Object.keys(all).forEach(x => { if (x.indexOf('t_') === 0 && !(JSON.parse(all[x]).e > now)) p.deleteProperty(x); });
    const t = Utilities.getUuid() + Utilities.getUuid();
    p.setProperty('t_' + hash_(t), JSON.stringify({ n: u.name, p: hash_(u.pin), e: now + DAYS * 864e5 }));
    return { t: t, name: u.name };
  });
}
function who_(t) {
  const v = t && PropertiesService.getScriptProperties().getProperty('t_' + hash_(t)), o = v && JSON.parse(v);
  const u = o && o.e > Date.now() && users_().find(x => x.name === o.n);
  if (!u || hash_(u.pin) !== o.p) throw err_('auth', 'Phiên đăng nhập đã hết hạn.');
  return u;
}
function changePin_(q, me) {
  return lock_(() => {
    if (String(q.old || '').trim() !== me.pin) throw err_('login', 'Mã PIN hiện tại không đúng.');
    const n = String(q.pin || '').trim();
    if (!/^\d{6,12}$/.test(n)) throw err_('login', 'PIN mới gồm 6 đến 12 chữ số.');
    sh_(S_USER).getRange(me.row, 2).setNumberFormat('@').setValue(n);
    const p = PropertiesService.getScriptProperties(), k = 't_' + hash_(q.t), o = JSON.parse(p.getProperty(k));
    o.p = hash_(n); p.setProperty(k, JSON.stringify(o));
    return true;
  });
}
function mask_(e) { return e ? e.replace(/^(.{1,2}).*(@.*)$/, '$1***$2') : ''; }
function setEmail_(q, me) {
  return lock_(() => {
    if (String(q.pin || '').trim() !== me.pin) throw err_('login', 'Mã PIN hiện tại không đúng.');
    const e = String(q.email || '').trim();
    if (!/^[^\s@=+]+(\+[^\s@]+)?@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 120) throw err_('login', 'Email chưa đúng.');
    if (users_().some(u => u.row !== me.row && same_(u.email, e))) throw err_('login', 'Email này đã dùng cho người khác.');
    sh_(S_USER).getRange(me.row, 3).setNumberFormat('@').setValue(e);
    return mask_(e);
  });
}

/* ===== Quên PIN: gửi mã 6 số về email đã đăng ký ===== */
/* Luôn trả lời giống nhau, để người lạ không dò được ai có tài khoản */
function forgot_(q) {
  return lock_(() => {
    const u = findUser_(q.name), c = CacheService.getScriptCache();
    if (!u || !u.email) return true;
    const k = 'mail_' + u.row, n = Number(c.get(k)) || 0;
    if (n >= MAX_MAIL) return true;
    c.put(k, String(n + 1), LOCK_MIN * 60);
    const code = pin_();
    MailApp.sendEmail({
      to: u.email, name: 'Đồ đạc trong nhà', subject: 'Mã đặt lại PIN - Đồ đạc trong nhà',
      body: 'Chào ' + u.name + ',\n\nMã đặt lại PIN của bạn là: ' + code + '\nMã có hiệu lực trong ' + CODE_MIN + ' phút.\n\nNếu bạn không yêu cầu, hãy bỏ qua email này. PIN cũ vẫn dùng được.'
    });
    c.put('code_' + u.row, JSON.stringify({ h: hash_(code), n: 0, e: Date.now() + CODE_MIN * 6e4 }), CODE_MIN * 60);
    return true;
  });
}
function reset_(q) {
  return lock_(() => {
    const u = findUser_(q.name), c = CacheService.getScriptCache(), k = u && 'code_' + u.row, o = u && JSON.parse(c.get(k) || 'null');
    const n = String(q.pin || '').trim();
    if (!/^\d{6,12}$/.test(n)) throw err_('login', 'PIN mới gồm 6 đến 12 chữ số.');
    if (!o || o.e < Date.now() || o.n >= 5) throw err_('login', 'Mã không đúng hoặc đã hết hạn. Hãy bấm gửi lại mã.');
    if (o.h !== hash_(String(q.code || '').trim())) { o.n++; c.put(k, JSON.stringify(o), CODE_MIN * 60); throw err_('login', 'Mã không đúng hoặc đã hết hạn. Hãy bấm gửi lại mã.'); }
    sh_(S_USER).getRange(u.row, 2).setNumberFormat('@').setValue(n);
    c.remove(k); c.remove('fail_' + u.row);
    return true;
  });
}
function logout_(q) { PropertiesService.getScriptProperties().deleteProperty('t_' + hash_(q.t)); return true; }

/* ===== Dữ liệu ===== */
function sh_(n) { const s = SpreadsheetApp.getActive().getSheetByName(n); if (!s) throw err_('setup', 'Chưa cài đặt: chạy hàm setup() trong Apps Script.'); return s; }
function rows_(n) {
  const s = sh_(n), l = s.getLastRow();
  return l < 2 ? [] : s.getRange(2, 1, l - 1, 2).getDisplayValues().map((r, i) => ({ id: r[0], row: i + 2, json: r[1] }));
}
function docs_(n) { return rows_(n).filter(r => r.id).map(r => { try { return Object.assign(JSON.parse(r.json), { id: r.id }); } catch (e) { return null; } }).filter(Boolean); }
function rev_() { return Number(PropertiesService.getScriptProperties().getProperty('rev')) || 0; }
/* Người không có quyền xem giá thì máy chủ bỏ hẳn giá trước khi gửi */
function pull_(q, me) {
  const r = rev_();
  if (q.rev === r && q.see === me.see) return { rev: r, see: me.see };
  const items = docs_(S_ITEM);
  if (!me.see) items.forEach(i => delete i.price);
  return { rev: r, see: me.see, rooms: docs_(S_ROOM), items: items };
}
/* Chữ bắt đầu bằng = hoặc + có thể bị Sheet hiểu là công thức */
function cell_(v) { v = v === undefined || v === null ? '' : String(v); return /^[=+\-@']/.test(v) ? ' ' + v : v; }
function write_(q, me) {
  const ops = q.ops || [];
  if (!ops.length || ops.length > 500) throw err_('bad', 'Yêu cầu không hợp lệ.');
  return lock_(() => {
    const names = {}, cache = {};
    docs_(S_ROOM).forEach(r => names[r.id] = r.name);
    const load = n => cache[n] || (cache[n] = rows_(n));
    ops.forEach(o => {
      const m = /^(rooms|items)\/([\w-]{1,60})$/.exec(o.path || '');
      if (!m) throw err_('bad', 'Yêu cầu không hợp lệ.');
      if (o.op !== 'delete' && (!o.data || typeof o.data !== 'object')) throw err_('bad', 'Yêu cầu không hợp lệ.');
      o.room = m[1] === 'rooms'; o.id = m[2];
    });
    ops.forEach(o => {
      const n = o.room ? S_ROOM : S_ITEM, s = sh_(n), L = load(n), i = L.findIndex(r => r.id === o.id);
      if (o.op === 'delete') {
        if (i < 0) return;
        if (!o.room) { const h = HEAD_ITEM.length; sh_(S_TRASH).appendRow(s.getRange(L[i].row, 1, 1, h).getDisplayValues()[0].map(cell_)); delete cache[S_TRASH]; }
        s.deleteRow(L[i].row);
        const cut = L[i].row; L.splice(i, 1); L.forEach(r => { if (r.row > cut) r.row--; });
        return;
      }
      if (o.op === 'update' && i < 0) throw err_('gone', 'Món này đã bị xoá ở máy khác.');
      const d = Object.assign(o.op === 'update' ? JSON.parse(L[i].json) : {}, o.data);
      delete d.id;
      if (!o.room && !me.see) {
        // Không có quyền thì không sửa được giá: giữ giá cũ, kể cả khi hoàn tác món vừa xoá
        const old = i >= 0 ? L[i] : load(S_TRASH).filter(r => r.id === o.id).pop();
        const v = old && JSON.parse(old.json).price;
        if (v) d.price = v; else delete d.price;
      }
      const json = JSON.stringify(d);
      if (json.length > 45000) throw err_('bad', 'Nội dung quá dài.');
      if (o.room) names[o.id] = d.name;
      const vals = o.room ? [o.id, json, cell_(d.name)]
        : [o.id, json, cell_(names[d.room]), cell_(d.spot), cell_(d.box), cell_(d.name), cell_(d.qty), cell_(d.unit), cell_(d.exp), cell_(d.lent), cell_(d.note), Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm'), cell_(me.name), cell_(d.price)];
      let row = i >= 0 ? L[i].row : s.getLastRow() + 1;
      if (row > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), 200);
      s.getRange(row, 1, 1, vals.length).setNumberFormat('@').setValues([vals]);
      if (i >= 0) L[i].json = json; else L.push({ id: o.id, row: row, json: json });
    });
    const r = rev_() + 1;
    PropertiesService.getScriptProperties().setProperty('rev', String(r));
    return { rev: r };
  });
}

/* ===== Ảnh (không chia sẻ công khai, chỉ lấy được khi đã đăng nhập) ===== */
function myFile_(id) {
  if (!/^[\w-]{10,80}$/.test(id || '')) throw err_('bad', 'Ảnh không hợp lệ.');
  let f; try { f = DriveApp.getFileById(id); } catch (e) { throw err_('gone', 'Không tìm thấy ảnh.'); }
  const ps = f.getParents(), dir = folder_().getId();
  while (ps.hasNext()) if (ps.next().getId() === dir) return f;
  throw err_('gone', 'Không tìm thấy ảnh.');
}
function upload_(q) {
  const b = Utilities.base64Decode(q.b64 || '');
  if (!b.length || b.length > MAX_PHOTO) throw err_('bad', 'Ảnh quá lớn.');
  return { id: folder_().createFile(Utilities.newBlob(b, 'image/jpeg', 'do-' + Date.now() + '.jpg')).getId() };
}
function photo_(q) { return { b64: Utilities.base64Encode(myFile_(q.id).getBlob().getBytes()) }; }
function delPhoto_(q) { myFile_(q.id).setTrashed(true); return true; }
