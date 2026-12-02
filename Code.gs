// StealthKeep backend v2.8.0 – วางใน Google Apps Script แล้ว Deploy เป็น Web app (Execute as: Me, Access: Anyone)
// บัญชีที่ Deploy สคริปต์นี้ ต้องเปิดโฟลเดอร์รูปได้ (เป็นเจ้าของ หรือถูกแชร์ให้)
// Token ไม่อยู่ในโค้ด: ตั้งที่ Project Settings (⚙️) → Script properties → Add script property → ชื่อ TOKEN ค่า = รหัสลับของคุณ
const tok = () => PropertiesService.getScriptProperties().getProperty('TOKEN') || '';
const BK_FOLDER = 'StealthKeep Backups'; // โฟลเดอร์ใน Google Drive ที่เก็บไฟล์สำรอง (สร้างให้อัตโนมัติ)
const sh = () => { const s = SpreadsheetApp.getActiveSpreadsheet(); return s.getSheetByName('Vault') || s.insertSheet('Vault'); };
const out = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
// ขอรูปขนาด ~1280px ผ่านสิทธิ์ของบัญชีเจ้าของสคริปต์ (เร็วกว่าไฟล์เต็ม)
// ถ้าไม่ได้: ไฟล์ต้นฉบับ <= 4MB ส่งทั้งไฟล์, ใหญ่กว่านั้นส่งภาพย่อของ Drive แทน (กันค้าง/ช้าจากไฟล์ใหญ่)
const BIG = 4 * 1024 * 1024;
function img(id) {
  try {
    const r = UrlFetchApp.fetch('https://drive.google.com/thumbnail?id=' + id + '&sz=w1280',
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    const b = r.getBlob();
    if (r.getResponseCode() === 200 && String(b.getContentType()).indexOf('image/') === 0) return uri(b); // กันหน้า HTML/login หลุดมาเป็นรูป
  } catch (x) {}
  const f = DriveApp.getFileById(id);
  if (f.getSize() > BIG) { const t = f.getThumbnail(); if (t) return uri(t); }
  return uri(f.getBlob());
}
// รูปหลายใบในคำขอเดียว: ดึงภาพย่อพร้อมกันฝั่งเซิร์ฟเวอร์ (fetchAll) — เร็วกว่าขอทีละรูปหลายเท่า
function imgs(ids) {
  const tk = ScriptApp.getOAuthToken();
  let rs = [];
  try {
    rs = UrlFetchApp.fetchAll(ids.map(id => ({ url: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1280', headers: { Authorization: 'Bearer ' + tk }, muteHttpExceptions: true })));
  } catch (x) {}
  return ids.map((id, i) => {
    try {
      const r = rs[i];
      if (r && r.getResponseCode() === 200) { const b = r.getBlob(); if (String(b.getContentType()).indexOf('image/') === 0) return { id: id, d: uri(b) }; }
      return { id: id, d: img(id) }; // สำรอง: วิธีเดิมทีละรูป
    } catch (x) { return { id: id, e: String(x) }; }
  });
}
const uri = b => 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes());
// รายชื่อรูปในโฟลเดอร์: ค้นเฉพาะรูปในครั้งเดียว (เร็วกว่าไล่เช็ค MIME ทีละไฟล์) และอ่านชื่อครั้งเดียวก่อนเรียง
function list(id) {
  const fo = DriveApp.getFolderById(id), out = [];
  try {
    const it = fo.searchFiles("mimeType contains 'image/'");
    while (it.hasNext()) { const f = it.next(); out.push({ id: f.getId(), name: f.getName() }); }
  } catch (x) { out.length = 0; }
  if (!out.length) { // สำรอง: วิธีเดิม
    const it = fo.getFiles();
    while (it.hasNext()) { const f = it.next(); if (f.getMimeType().indexOf('image/') === 0) out.push({ id: f.getId(), name: f.getName() }); }
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

// ---- เพลง (MP3 ฯลฯ) ใน Drive: ส่งไฟล์เป็น base64 (จำกัด 25MB) และรายชื่อไฟล์เสียงในโฟลเดอร์ ----
const AUD = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac' };
const extOf = n => String(n).split('.').pop().toLowerCase();
// ส่งไฟล์เพลงเป็นชิ้น (o = ตำแหน่งไบต์, l = ขนาดชิ้น) เพื่อให้แอปแสดง % การโหลดได้ — ถ้าไม่ส่ง l จะส่งทั้งไฟล์
function audio(id, o, l) {
  const f = DriveApp.getFileById(id), size = f.getSize();
  if (size > 25 * 1024 * 1024) throw new Error('ไฟล์เพลงใหญ่เกิน 25MB');
  const name = f.getName();
  let y = String(f.getMimeType());
  if (y.indexOf('audio/') !== 0) y = AUD[extOf(name)] || 'audio/mpeg';
  o = Number(o) || 0; l = Number(l) || size;
  if (o >= size) return { y: y, n: name, t: size, o: o, d: '' };
  const e = Math.min(size, o + l) - 1;
  try {
    const r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media', { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), Range: 'bytes=' + o + '-' + e }, muteHttpExceptions: true });
    if (r.getResponseCode() === 206 || (r.getResponseCode() === 200 && o === 0 && e === size - 1)) return { y: y, n: name, t: size, o: o, d: Utilities.base64Encode(r.getContent()) };
  } catch (x) {}
  return { y: y, n: name, t: size, o: 0, all: 1, d: Utilities.base64Encode(f.getBlob().getBytes()) }; // สำรอง: ส่งทั้งไฟล์
}
function audioList(id) {
  const fo = DriveApp.getFolderById(id), res = [];
  try {
    const it = fo.searchFiles("mimeType contains 'audio/'");
    while (it.hasNext()) { const f = it.next(); res.push({ id: f.getId(), name: f.getName() }); }
  } catch (x) { res.length = 0; }
  if (!res.length) { // สำรอง: ดูจากนามสกุลไฟล์
    const it = fo.getFiles();
    while (it.hasNext()) { const f = it.next(); if (AUD[extOf(f.getName())]) res.push({ id: f.getId(), name: f.getName() }); }
  }
  res.sort((a, b) => a.name.localeCompare(b.name));
  return res;
}

// เซลล์ใน Google Sheets เก็บได้ไม่เกิน 50,000 ตัวอักษร → แบ่งเป็นท่อนละ 45,000 ตัวอักษรลงคอลัมน์ A หลายแถว
const CHUNK = 45000;
function writeBlob(t) {
  const s = sh(), parts = [];
  for (let i = 0; i < t.length; i += CHUNK) parts.push([t.substring(i, i + CHUNK)]);
  if (!parts.length) parts.push(['']);
  s.clear();
  s.getRange(1, 1, parts.length, 1).setNumberFormat('@').setValues(parts);
}
function readBlob() { // อ่านได้ทั้งรูปแบบใหม่ (หลายแถว) และเก่า (เซลล์ A1 เดียว)
  const s = sh(), n = s.getLastRow();
  return n < 1 ? '' : s.getRange(1, 1, n, 1).getValues().map(r => String(r[0])).join('');
}

// บันทึกไฟล์สำรอง (เข้ารหัสแล้วจากแอป) ลงโฟลเดอร์ใน Google Drive ของเจ้าของสคริปต์ — ไม่ทับไฟล์เดิม
function driveBackup(b) {
  const content = String(b.content || '');
  let ok = false;
  try { ok = JSON.parse(content).app === 'StealthKeep'; } catch (x) {}
  if (!ok) return { ok: false, error: 'not a StealthKeep backup' };
  let name = String(b.name || '');
  if (!/^stealthkeep-backup-[\w.\-]+\.json$/.test(name)) name = 'stealthkeep-backup-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd-HHmmss') + '.json';
  const it = DriveApp.getFoldersByName(BK_FOLDER);
  const fo = it.hasNext() ? it.next() : DriveApp.createFolder(BK_FOLDER);
  const f = fo.createFile(name, content, 'application/json');
  return { ok: true, name: f.getName(), url: f.getUrl(), folder: BK_FOLDER };
}

// ---- กู้คืนจาก Drive: รายการไฟล์สำรอง (ใหม่สุดก่อน สูงสุด 30) และอ่านเนื้อไฟล์ — จำกัดเฉพาะไฟล์ในโฟลเดอร์สำรองเท่านั้น ----
const BK_RE = /^stealthkeep-backup-[\w.\-]+\.json$/;
function bkFolderOrNull() { const it = DriveApp.getFoldersByName(BK_FOLDER); return it.hasNext() ? it.next() : null; }
function bkList() {
  const fo = bkFolderOrNull(), res = [];
  if (!fo) return res;
  const it = fo.getFiles();
  while (it.hasNext()) { const f = it.next(); if (BK_RE.test(f.getName())) res.push({ id: f.getId(), name: f.getName(), size: f.getSize(), at: f.getDateCreated().getTime() }); }
  res.sort((a, b) => b.at - a.at);
  return res.slice(0, 30);
}
function bkGet(id) {
  const fo = bkFolderOrNull();
  if (!fo) throw new Error('no backup folder');
  const f = DriveApp.getFileById(id);
  let inside = false;
  const ps = f.getParents();
  while (ps.hasNext()) { if (ps.next().getId() === fo.getId()) inside = true; }
  if (!inside || !BK_RE.test(f.getName())) throw new Error('not a backup file');
  return f.getBlob().getDataAsString();
}

// ---- ขอสิทธิ์ใช้งาน Drive (รันครั้งเดียว) ----
// ถ้าเจอ "คุณไม่ได้รับอนุญาตให้เรียกใช้ DriveApp.Folder.createFile":
// เปิด Apps Script → เลือกฟังก์ชัน authorize ที่แถบด้านบน → กด ▶ Run → Review permissions → เลือกบัญชี → Advanced → Go to ... (unsafe) → Allow
// แล้ว Deploy → Manage deployments → ✏️ → Version: New version → Deploy
function authorize() {
  const fo = bkFolderOrNull() || DriveApp.createFolder(BK_FOLDER); // ขอสิทธิ์ Drive (อ่าน/เขียน/สร้างโฟลเดอร์)
  const f = fo.createFile('authorize-test.txt', 'ok');            // ทดสอบสร้างไฟล์ (ขอสิทธิ์เขียนไฟล์)
  f.setTrashed(true);                                              // ลบไฟล์ทดสอบทิ้ง
  SpreadsheetApp.getActiveSpreadsheet().getName();                 // ขอสิทธิ์ Sheets
  UrlFetchApp.fetch('https://www.googleapis.com/generate_204', { muteHttpExceptions: true }); // ขอสิทธิ์เชื่อมต่อภายนอก
  Logger.log('✅ อนุญาตสิทธิ์สำเร็จ — ตอนนี้ Deploy เป็น New version ได้เลย');
}

// ---- ลิงค์ฮับ: ตรวจสถานะออนไลน์ของลิงก์ (ครั้งละไม่เกิน 12 ลิงก์) — ใช้เฉพาะ http/https ----
function lhStatus(urls) {
  const us = (Array.isArray(urls) ? urls : []).map(String).filter(u => /^https?:\/\/\S+$/i.test(u)).slice(0, 12);
  let rs = null;
  try { rs = UrlFetchApp.fetchAll(us.map(u => ({ url: u, muteHttpExceptions: true, followRedirects: true }))); } catch (x) { rs = null; }
  return us.map((u, i) => {
    try {
      const r = rs ? rs[i] : UrlFetchApp.fetch(u, { muteHttpExceptions: true, followRedirects: true });
      const c = r.getResponseCode();
      return { u: u, online: c < 400, code: c };
    } catch (x) { return { u: u, online: false }; }
  });
}

// ---- ลูกหนี้: สำรองรายการที่ชำระครบเกิน 1 เดือน ลงชีต Debts (id, ชื่อ, ประเภท L/P, วันที่, ยอด, หมายเหตุ, สำรองเมื่อ) — ไม่บันทึกซ้ำ id เดิม ----
const dsh = () => { const s = SpreadsheetApp.getActiveSpreadsheet(); let t = s.getSheetByName('Debts'); if (!t) { t = s.insertSheet('Debts'); t.appendRow(['id', 'ชื่อลูกหนี้', 'ประเภท', 'วันที่', 'ยอดเงิน', 'หมายเหตุ', 'สำรองเมื่อ']); t.setFrozenRows(1); } return t; };
function debtArchive(rows) {
  rows = (Array.isArray(rows) ? rows : []).slice(0, 3000);
  const t = dsh(), last = t.getLastRow(), have = {};
  if (last > 1) t.getRange(2, 1, last - 1, 1).getValues().forEach(r => { have[String(r[0])] = 1; });
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  const add = rows.filter(r => !have[String(r[0])]).map(r => [String(r[0]), String(r[1]), String(r[2]), String(r[3]), Number(r[4]), String(r[5] || ''), now]);
  if (add.length) {
    const at = t.getLastRow() + 1;
    t.getRange(at, 1, add.length, 1).setNumberFormat('@');
    t.getRange(at, 4, add.length, 1).setNumberFormat('@');
    t.getRange(at, 1, add.length, 7).setValues(add);
  }
  return rows.length; // จำนวนรายการที่อยู่บนชีตแล้ว (ใหม่ + เคยสำรองไว้) — แอปลบจากเครื่องเมื่อเท่ากับที่ส่งมาเท่านั้น
}
function debtGet(name) {
  const t = dsh(), last = t.getLastRow(), q = String(name || '').trim().toLowerCase();
  if (last < 2 || !q) return [];
  const z = Session.getScriptTimeZone();
  return t.getRange(2, 1, last - 1, 6).getValues().filter(r => String(r[1]).toLowerCase() === q)
    .map(r => [String(r[0]), String(r[1]), String(r[2]), r[3] instanceof Date ? Utilities.formatDate(r[3], z, 'yyyy-MM-dd') : String(r[3]), Number(r[4]), String(r[5])]).reverse().slice(0, 300);
}

// ---- เช็คลิสต์ในคลัง: สำรองลงชีต CheckArchive (id, ภารกิจ, ระดับ N/C, เพิ่มเมื่อ, เสร็จเมื่อ, กำหนด, สำรองเมื่อ) — ไม่บันทึกซ้ำ id เดิม ----
function checkArchive(rows) {
  rows = (Array.isArray(rows) ? rows : []).slice(0, 3000);
  const s = SpreadsheetApp.getActiveSpreadsheet();
  let t = s.getSheetByName('CheckArchive');
  if (!t) { t = s.insertSheet('CheckArchive'); t.appendRow(['id', 'ภารกิจ', 'ระดับ', 'เพิ่มเมื่อ', 'เสร็จเมื่อ', 'กำหนด', 'สำรองเมื่อ']); t.setFrozenRows(1); }
  const last = t.getLastRow(), have = {};
  if (last > 1) t.getRange(2, 1, last - 1, 1).getValues().forEach(r => { have[String(r[0])] = 1; });
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  const add = rows.filter(r => !have[String(r[0])]).map(r => [String(r[0]), String(r[1]), String(r[2]), String(r[3]), String(r[4]), String(r[5]), now]);
  if (add.length) {
    const at = t.getLastRow() + 1;
    t.getRange(at, 1, add.length, 7).setNumberFormat('@').setValues(add);
  }
  return rows.length; // แอปลบจากคลังเมื่อเท่ากับที่ส่งมาเท่านั้น
}

// ---- กลุ่มงาน (เช็คลิสต์): สำรองกลุ่มงานที่เก็บในคลังเกิน 1 เดือน ลงชีต GroupArchive — ไม่บันทึกซ้ำ id เดิม ----
function jobArchive(rows) {
  rows = (Array.isArray(rows) ? rows : []).slice(0, 3000);
  const s = SpreadsheetApp.getActiveSpreadsheet();
  let t = s.getSheetByName('GroupArchive');
  if (!t) { t = s.insertSheet('GroupArchive'); t.appendRow(['id', 'กลุ่มงาน', 'เช็คลิสต์', 'ภารกิจ', 'ระดับ', 'เพิ่มเมื่อ', 'เสร็จเมื่อ', 'กำหนด', 'เก็บเข้าคลังเมื่อ', 'สำรองเมื่อ']); t.setFrozenRows(1); }
  const last = t.getLastRow(), have = {};
  if (last > 1) t.getRange(2, 1, last - 1, 1).getValues().forEach(r => { have[String(r[0])] = 1; });
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  const add = rows.filter(r => !have[String(r[0])]).map(r => r.slice(0, 9).map(String).concat([now]));
  if (add.length) t.getRange(t.getLastRow() + 1, 1, add.length, 10).setNumberFormat('@').setValues(add);
  return rows.length;
}

function doGet(e) {
  const p = e.parameter;
  try {
    if (!tok() || p.token !== tok()) return out({ ok: false, error: 'bad token' });
    if (p.action === 'bklist') return out({ ok: true, files: bkList() });
    if (p.action === 'bkget') return out({ ok: true, content: bkGet(String(p.id || '')) });
    if (p.action === 'ver') return out({ ok: true, ver: '2.8.0', drive: 1, lh: 1, debt: 1, ck: 1 }); // แอปใช้เช็คว่า Deploy โค้ดใหม่แล้ว ก่อนส่งไฟล์สำรองขึ้น Drive
    if (p.action === 'folder') { // รายชื่อรูป + (ถ้าไม่ส่ง noimg=1) รูปแรกที่ต้องแสดงมาในรอบเดียว
      const files = list(p.id);
      if (!files.length) return out({ ok: true, files: files });
      if (p.noimg === '1') return out({ ok: true, files: files });
      const sid = files.some(f => f.id === p.show) ? p.show : files[0].id;
      return out({ ok: true, files: files, sid: sid, d: img(sid) });
    }
    if (p.action === 'debtget') return out({ ok: true, rows: debtGet(p.name) });
    if (p.action === 'img') return out({ ok: true, d: img(p.id) });
    if (p.action === 'audio') { return out(Object.assign({ ok: true }, audio(p.id, p.o, p.l))); }
    if (p.action === 'audiolist') return out({ ok: true, files: audioList(p.id) });
    if (p.action === 'imgs') return out({ ok: true, items: imgs(String(p.ids || '').split(',').filter(String).slice(0, 4)) });
    return out({ ok: true, blob: readBlob() });
  } catch (err) { return out({ ok: false, error: String(err) }); }
}
function doPost(e) {
  try {
    const b = JSON.parse(e.postData.contents);
    if (!tok() || b.token !== tok()) return out({ ok: false, error: 'bad token' });
    if (b.action === 'drivebackup') return out(driveBackup(b));
    if (b.action === 'debtarchive') return out({ ok: true, n: debtArchive(b.rows) });
    if (b.action === 'checkarchive') return out({ ok: true, n: checkArchive(b.rows) });
    if (b.action === 'jobarchive') return out({ ok: true, n: jobArchive(b.rows) });
    if (b.action === 'lhstatus') return out({ ok: true, res: lhStatus(b.urls) });
    if (b.action) return out({ ok: false, error: 'unknown action' }); // กันคำสั่งที่ไม่รู้จักไปเขียนทับข้อมูลบนชีต
    writeBlob(String(b.blob || '')); // เก็บเฉพาะข้อมูลที่เข้ารหัสแล้ว
    return out({ ok: true });
  } catch (err) { return out({ ok: false, error: String(err) }); }
}
