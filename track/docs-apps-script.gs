/**
 * LIV Track — ตัวกลางเก็บเอกสารใน Google Drive (บัญชี kcorp)
 * Deploy: Web app · Execute as: Me · Who has access: Anyone
 * ไฟล์ทั้งหมดไม่แชร์สาธารณะ เปิดได้ผ่านสคริปต์นี้เท่านั้น
 * ทุกคำขอต้องมี Firebase ID token ของผู้ใช้ที่ล็อกอิน และสคริปต์จะถาม Firestore (ด้วย token ของผู้ใช้คนนั้น)
 * ว่าเขามีสิทธิ์เห็นงานนั้นจริงไหม — กฎสิทธิ์ใน Firestore จึงเป็นตัวตัดสินเหมือนในเว็บ
 */
const API_KEY = 'AIzaSyDHf66QZv__4XuCUchhSmwm3M3qG_KpSwg';
const PROJECT = 'livtrack-a4f30';
const ROOT_NAME = 'LIV Track เอกสาร';
const FIN_NAME = 'เอกสารการเงิน';
const MAX_BYTES = 10 * 1024 * 1024;
const MIME_OK = ['application/pdf', 'image/jpeg', 'image/png'];

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    return out_(Object.assign({ ok: true }, handle_(req)));
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  }
}
function doGet() { return out_({ ok: true, service: 'LIV Track docs' }); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function handle_(r) {
  if (!r.token) throw new Error('ไม่ได้ล็อกอิน');
  const uid = verify_(r.token);
  const user = doc_('users/' + uid, r.token);
  if (!user) throw new Error('บัญชีนี้ไม่มีสิทธิ์');
  const role = str_(user, 'role'), active = user.fields.active && user.fields.active.booleanValue;
  if (!active) throw new Error('บัญชีนี้ถูกปิดการใช้งาน');
  const admin = role === 'admin';
  if (!/^[a-z0-9]+$/.test(r.jobId || '')) throw new Error('รหัสงานไม่ถูกต้อง');
  if (!doc_('jobs/' + r.jobId, r.token)) throw new Error('ไม่มีสิทธิ์เข้าถึงงานนี้');
  if (r.fin && !admin) throw new Error('เอกสารการเงินเปิดได้เฉพาะแอดมิน');

  const jobFolder = jobFolder_(r.jobId);
  if (r.action === 'upload') {
    if (MIME_OK.indexOf(r.mime) < 0) throw new Error('รองรับเฉพาะ PDF, JPG, PNG');
    const bytes = Utilities.base64Decode(r.data || '');
    if (bytes.length > MAX_BYTES) throw new Error('ไฟล์ใหญ่เกิน 10 MB');
    const folder = r.fin ? sub_(jobFolder, FIN_NAME) : jobFolder;
    const name = String(r.name || 'file').replace(/[\\/:*?"<>|]/g, '_').slice(0, 150);
    const file = folder.createFile(Utilities.newBlob(bytes, r.mime, name));
    file.setDescription(JSON.stringify({ uid: uid, job: r.jobId, fin: !!r.fin }));
    return { id: file.getId(), size: bytes.length };
  }

  const file = DriveApp.getFileById(r.fileId);
  const meta = JSON.parse(file.getDescription() || '{}');
  if (meta.job !== r.jobId || !!meta.fin !== !!r.fin || file.isTrashed()) throw new Error('ไม่พบเอกสารนี้ในงาน');

  if (r.action === 'get') {
    return { mime: file.getMimeType(), name: file.getName(), data: Utilities.base64Encode(file.getBlob().getBytes()) };
  }
  if (r.action === 'delete') {
    if (!admin && meta.uid !== uid) throw new Error('ลบได้เฉพาะคนที่อัปโหลดหรือแอดมิน');
    file.setTrashed(true);
    return {};
  }
  throw new Error('คำสั่งไม่ถูกต้อง');
}

function verify_(token) {
  const res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: token }), muteHttpExceptions: true
  });
  const o = JSON.parse(res.getContentText());
  if (res.getResponseCode() !== 200 || !o.users || !o.users[0]) throw new Error('เซสชันหมดอายุ กรุณาล็อกอินใหม่');
  return o.users[0].localId;
}
function doc_(path, token) {
  const res = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/' + path, {
    headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true
  });
  return res.getResponseCode() === 200 ? JSON.parse(res.getContentText()) : null;
}
function str_(d, k) { return d.fields[k] && d.fields[k].stringValue; }

function root_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('ROOT_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = DriveApp.createFolder(ROOT_NAME);
  props.setProperty('ROOT_ID', f.getId());
  return f;
}
function sub_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function jobFolder_(jobId) { return sub_(root_(), jobId); }

/** กด Run ฟังก์ชันนี้ครั้งแรกเพื่ออนุญาตสิทธิ์ Drive และสร้างโฟลเดอร์หลัก */
function setup() { Logger.log('โฟลเดอร์เอกสาร: ' + root_().getUrl()); }
