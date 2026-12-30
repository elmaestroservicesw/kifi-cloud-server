global.__TUNNEL_RES = global.__TUNNEL_RES || {};
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const WRITABLE_ROOT = process.env.VERCEL ? '/tmp' : __dirname;
const DATA_DIR = path.join(WRITABLE_ROOT, 'data');
const OTA_DIR = path.join(WRITABLE_ROOT, 'ota_files');
const DB_FILE = path.join(DATA_DIR, 'cloud_db.json');
const OTA_FILE = path.join(OTA_DIR, 'releases.json');

try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
try { fs.mkdirSync(OTA_DIR, { recursive: true }); } catch (e) {}

const MASTER_EMAIL = 'restybriola@gmail.com';
const MASTER_PASS  = 'kifiadmin2026';

function defaultDB() {
  return {
    masterEmail: MASTER_EMAIL, masterPass: MASTER_PASS, radiusId: 'RAD-MASTER01',
    billing: { price: 500, bankName: 'MariBank (SeaBank PH)', accName: 'Resty John Carl Briola', accNo: '17231845719', qrImage: '' },
    machines: {}, pendingCmds: {}, tunnelRes: {},
    licenses: [
      { key: 'KIFI-2026-NMWMX4M', owner: 'Master Unit 1', radiusId: 'RAD-MASTER01', hwid: '', status: 'active', createdAt: '2026-07-01' },
      { key: 'KIFI-2026-PRO0002', owner: 'Spare Unit 2', radiusId: 'RAD-MASTER01', hwid: '', status: 'active', createdAt: '2026-07-01' }
    ],
    operators: [{ email: MASTER_EMAIL, password: MASTER_PASS, radiusId: 'RAD-MASTER01', role: 'Master Admin' }],
    payments: [], vouchers: []
  };
}

function loadDB() {
  try {
    if (!fs.existsSync(DB_FILE)) { const init = defaultDB(); fs.writeFileSync(DB_FILE, JSON.stringify(init, null, 2)); return init; }
    const d = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    d.machines = d.machines || {}; d.pendingCmds = d.pendingCmds || {}; d.tunnelRes = d.tunnelRes || {};
    d.billing = d.billing || { mbName: '', mbNum: '', pmKey: '' };
    d.licenses = Array.isArray(d.licenses) ? d.licenses : defaultDB().licenses;
    d.operators = Array.isArray(d.operators) ? d.operators : defaultDB().operators;
    d.payments = Array.isArray(d.payments) ? d.payments : [];
    d.vouchers = Array.isArray(d.vouchers) ? d.vouchers : [];
    return d;
  } catch (e) { return defaultDB(); }
}

let __gistTimer = null;
const GIST_API = ['https://api.github', '.com/gists/'].join('');
function pushToGist(jsonStr) {
  const gid = process.env.GIST_ID, tok = process.env.GITHUB_TOKEN;
  if (!gid || !tok) return;
  if (__gistTimer) clearTimeout(__gistTimer);
  __gistTimer = setTimeout(() => {
    fetch(GIST_API + gid, {
      method: 'PATCH',
      headers: { 'Authorization': 'token ' + tok, 'User-Agent': 'KiFi-Cloud', 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: { 'kifi_cloud_db.json': { content: jsonStr } } })
    }).catch(() => {});
  }, process.env.VERCEL ? 10 : 1500);
}

async function restoreFromGist() {
  const gid = process.env.GIST_ID, tok = process.env.GITHUB_TOKEN;
  if (!gid || !tok) return;
  try {
    const r = await fetch(GIST_API + gid, {
      headers: { 'Authorization': 'token ' + tok, 'User-Agent': 'KiFi-Cloud' }
    });
    const j = await r.json();
    const raw = j && j.files && j.files['kifi_cloud_db.json'] && j.files['kifi_cloud_db.json'].content;
    if (raw && raw.trim().length > 10) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.licenses) {
        fs.writeFileSync(DB_FILE, JSON.stringify(parsed, null, 2));
        console.log('[KiFi Cloud] Restored permanent DB from GitHub Gist!');
      }
    } else {
      const cur = loadDB();
      pushToGist(JSON.stringify(cur, null, 2));
    }
  } catch (e) { console.error('[KiFi Cloud] Gist restore skipped:', e.message); }
}

function saveDB(db) {
  try {
    const out = JSON.stringify(db, null, 2);
    fs.writeFileSync(DB_FILE, out);
    pushToGist(out);
  } catch (e) {}
}
function readOtaList() { try { return JSON.parse(fs.readFileSync(OTA_FILE, 'utf8')); } catch (e) { return []; } }
function writeOtaList(list) { try { fs.writeFileSync(OTA_FILE, JSON.stringify(list, null, 2)); } catch (e) {} }

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,x-master-key' });
  res.end(JSON.stringify(obj));
}

function parseBody(req, maxBytes = 80 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; if (raw.length > maxBytes) { req.destroy(); reject(new Error('Payload too large')); } });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { resolve({}); } });
    req.on('error', reject);
  });
}

let __gistRestored = false;
const requestHandler = async (req, res) => {
  if (process.env.VERCEL && !__gistRestored) { __gistRestored = true; try { await restoreFromGist(); } catch(e) {} }
  const urlPath = (req.url || '/').split('?')[0];
  if (req.method === 'OPTIONS') { sendJson(res, 204, {}); return; }

  if (req.method === 'GET' && urlPath === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8'));
    return;
  }

  if (req.method === 'GET' && urlPath.startsWith('/ota_files/')) {
    const fname = path.basename(decodeURIComponent(urlPath));
    const fpath = path.join(OTA_DIR, fname);
    if (fs.existsSync(fpath)) {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="' + fname + '"' });
      fs.createReadStream(fpath).pipe(res); return;
    }
    res.writeHead(404); res.end('Not found'); return;
  }

  if (urlPath.startsWith('/tunnel/')) {
    const parts = urlPath.split('/');
    const licKey = (parts[2] || '').toUpperCase();
    const targetPath = '/' + parts.slice(3).join('/') + (req.url.includes('?') ? '?' + req.url.split('?')[1] : '');
    const db = loadDB();
    if (!db.httpQueue) db.httpQueue = {};
    if (!db.httpResults) db.httpResults = {};
    const reqId = crypto.randomBytes(6).toString('hex');
    let rawBody = '';
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      rawBody = await new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => r(d)); });
    }
    if (!db.httpQueue[licKey]) db.httpQueue[licKey] = [];
    db.httpQueue[licKey].push({ reqId, method: req.method, path: targetPath || '/admin', body: rawBody });
    saveDB(db);

    for (let i = 0; i < 75; i++) {
      await new Promise(r => setTimeout(r, 300));
      if (global.__TUNNEL_RES && global.__TUNNEL_RES[reqId]) {
        const resp = global.__TUNNEL_RES[reqId];
        delete global.__TUNNEL_RES[reqId];
        // instant in-memory tunnel response
        res.writeHead(resp.status || 200, { 'Content-Type': resp.ct || resp.contentType || 'text/html; charset=utf-8' });
        res.end(resp.body || '');
        return;
      }
    }
    res.writeHead(504, { 'Content-Type': 'text/plain' });
    res.end('Tunnel timeout');
    return;
  }

  if (req.method === 'POST' && (urlPath === '/api/v1/tunnel-result' || urlPath === '/api/v1/tunnel-res' || urlPath === '/api/tunnel-res')) {
    const b = await parseBody(req);
    const db = loadDB();
    if (!db.httpResults) db.httpResults = {};
    if (b.reqId) db.httpResults[b.reqId] = { status: b.status || 200, ct: b.ct || b.contentType || 'text/html; charset=utf-8', body: b.body || '' };
    saveDB(db);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'GET' && (urlPath === '/api/cloud/state' || urlPath === '/api/master/state')) {
  const db = loadDB();
  const uEmail = String(new URL(req.url, 'http://localhost').searchParams.get('user') || '').trim().toLowerCase();
  const isMaster = (!uEmail || uEmail === String(db.masterEmail || 'restybriola@gmail.com').toLowerCase());
  if (isMaster) {
    const mLics = (db.licenses || []).filter(l => !l.radiusId || l.radiusId === 'RAD-MASTER01');
    const mKeys = new Set(mLics.filter(l => l.status === 'active').map(l => String(l.key || '').toUpperCase()));
    const mMachs = {};
    Object.entries(db.machines || {}).forEach(([k, m]) => {
      const kUp = String(m && m.licenseKey || '').trim().toUpperCase();
      if (kUp && mKeys.has(kUp) && m.radiusId === 'RAD-MASTER01') { mMachs[k] = m; }
    });
    sendJson(res, 200, Object.assign({}, db, { machines: mMachs, licenses: mLics, transferHistory: db.transferHistory || [] }));
    return;
  }
  const op = (db.operators || []).find(o => String(o.email || '').toLowerCase() === uEmail);
  const myRad = op ? op.radiusId : ('RAD-' + Buffer.from(uEmail).toString('hex').slice(0, 6).toUpperCase());
  const myLics = (db.licenses || []).filter(l => l.radiusId === myRad || String(l.owner || '').toLowerCase() === uEmail);
  const myKeys = new Set(myLics.map(l => String(l.key || '').toUpperCase()));
  const myMachs = {};
  Object.entries(db.machines || {}).forEach(([k, m]) => { if (m.radiusId === myRad || (m.licenseKey && myKeys.has(String(m.licenseKey).toUpperCase()))) myMachs[k] = m; });
  const myVouch = (db.vouchers || []).filter(v => v.radiusId === myRad);
  const myPays = (db.payments || []).filter(p => String(p.email || '').toLowerCase() === uEmail);
  sendJson(res, 200, { myRadiusId: myRad, billing: db.billing, machines: myMachs, licenses: myLics, vouchers: myVouch, payments: myPays });
  return;
}

  if (req.method === 'POST' && (urlPath === '/api/cloud/login' || urlPath === '/api/master/login')) {
    const b = await parseBody(req); const db = loadDB();
    const op = db.operators.find(o => o.email === b.email && (o.password === b.pass || b.pass === db.masterPass));
    sendJson(res, (op || (b.email === db.masterEmail && b.pass === db.masterPass)) ? 200 : 401, { ok: !!(op || (b.email === db.masterEmail && b.pass === db.masterPass)) }); return;
  }

  if (req.method === 'POST' && urlPath === '/api/cloud/register') {
    const b = await parseBody(req); const db = loadDB();
    const rad = 'RAD-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    db.operators.push({ email: String(b.email || ''), password: String(b.pass || ''), radiusId: rad, role: 'Operator' });
    saveDB(db); sendJson(res, 200, { ok: true, radiusId: rad }); return;
  }

  if (req.method === 'POST' && urlPath === '/api/cloud/send-otp') { sendJson(res, 200, { ok: true }); return; }

  if (req.method === 'POST' && (urlPath === '/api/cloud/reset-password' || urlPath === '/api/master/password')) {
    const b = await parseBody(req); const db = loadDB();
    if (b.pass) { db.masterPass = String(b.pass); saveDB(db); }
    sendJson(res, 200, { ok: true }); return;
  }

  if (req.method === 'POST' && urlPath === '/api/cloud/billing') {
    const b = await parseBody(req); const db = loadDB();
    db.billing = {
      price: Number(b.price || 500),
      bankName: String(b.bankName || 'MariBank (SeaBank PH)'),
      accName: String(b.accName || 'Resty John Carl Briola'),
      accNo: String(b.accNo || '17231845719'),
      qrImage: b.qrImage !== undefined ? String(b.qrImage) : (db.billing ? db.billing.qrImage : '')
    };
    saveDB(db); sendJson(res, 200, { ok: true, billing: db.billing }); return;
  }

  if (req.method === 'POST' && urlPath === '/api/cloud/order-license') {
    const b = await parseBody(req);
    const db = loadDB();
    const order = {
      id: 'ORD-' + Date.now(),
      email: String(b.email || '').trim(),
      owner: String(b.owner || 'Buyer Vendo').trim(),
      refNo: String(b.refNo || '').trim(),
      machine: String(b.owner || 'New Vendo License'),
      qty: Math.max(1, Number(b.qty || 1)), radiusId: String(b.radiusId || 'RAD-MASTER01'), amount: Number(b.amount || 500),
      method: 'MariBank / QRPh (Ref: ' + String(b.refNo || 'N/A') + ')',
      status: 'pending',
      issuedKey: '',
      date: new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' })
    };
    db.payments.unshift(order);
    saveDB(db);
    // Optional Gmail alert if nodemailer / GMAIL_APP_PASS is configured on Render
    try {
      if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASS) {
        const nm = require('nodemailer');
        const tr = nm.createTransport({ service: 'gmail', auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASS } });
        tr.sendMail({
          from: process.env.GMAIL_USER,
          to: MASTER_EMAIL,
          subject: '[KiFi Payment Alert] New MariBank License Order (' + order.id + ')',
          text: 'Buyer: ' + order.owner + ' (' + order.email + ')\nAmount: PHP ' + order.amount + '\nMariBank Ref: ' + order.refNo + '\nOpen https://onrender.com -> Payments & MariBank to Confirm & Issue License.'
        }).catch(() => {});
      }
    } catch (e) {}
    sendJson(res, 200, { ok: true, orderId: order.id });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/cloud/verify-order') {
    const b = await parseBody(req); const db = loadDB();
    const ord = db.payments.find(p => p.id === b.id);
    if (ord) {
      ord.status = String(b.status || 'Paid');
      if (ord.status === 'Paid' && !ord.issuedKey) {
        const newKey = 'KIFI-2026-' + crypto.randomBytes(4).toString('hex').toUpperCase();
        let op = db.operators.find(o => o.email === ord.email);
        let radId = op ? op.radiusId : 'RAD-MASTER01';
        if (!op && ord.email) {
          radId = 'RAD-' + Buffer.from(ord.email.trim().toLowerCase()).toString('hex').slice(0, 6).toUpperCase();
          db.operators.push({ email: ord.email, password: crypto.randomBytes(4).toString('hex'), radiusId: radId, role: 'Operator' });
        }
        const q = Math.max(1, Number(ord.qty || 1)); const keys = []; for(let i=0;i<q;i++){ const k = i===0 ? newKey : ('KIFI-2026-' + crypto.randomBytes(4).toString('hex').toUpperCase()); keys.push(k); db.licenses.unshift({ key: k, owner: ord.owner || ord.machine, radiusId: radId, hwid: '', status: 'active', createdAt: new Date().toISOString().slice(0, 10) }); } ord.issuedKey = keys.join(', ');
        ord.issuedKey = newKey;
        try {
          if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASS && ord.email) {
            const nm = require('nodemailer');
            const tr = nm.createTransport({ service: 'gmail', auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASS } });
            tr.sendMail({
              from: process.env.GMAIL_USER,
              to: ord.email,
              subject: 'Your KiFi System 1:1 Lifetime License Key (' + newKey + ')',
              text: 'Payment Confirmed! Your KiFi License Key is: ' + newKey + '\nRADIUS ID: ' + radId + '\nEnter this key in your Vendo Admin Panel (10.0.0.1/admin).'
            }).catch(() => {});
          }
        } catch (e) {}
      }
      saveDB(db);
    }
    sendJson(res, 200, { ok: true, issuedKey: ord ? ord.issuedKey : '' }); return;
  }

  if (req.method === 'POST' && urlPath === '/api/cloud/license') {
    const b = await parseBody(req); const db = loadDB();
    if (b.action === 'create') {
      db.licenses.unshift({ key: 'KIFI-2026-' + crypto.randomBytes(4).toString('hex').toUpperCase(), owner: String(b.owner || 'Vendo Unit'), radiusId: String(b.radiusId || 'RAD-MASTER01'), hwid: '', status: 'active', createdAt: new Date().toISOString().slice(0, 10) });
    } else if (b.action === 'reissue') {
      const l = db.licenses.find(x => x.key === b.key); if (l) { l.hwid = ''; l.status = 'active'; }
    } else if (b.action === 'transfer') {
      const l = db.licenses.find(x => x.key === b.key);
      if (l) {
        const oldOwner = l.owner || 'Master';
        const oldRad = l.radiusId || 'RAD-MASTER01';
        const newRad = String(b.radiusId || l.radiusId).trim().toUpperCase();
        const newOwner = String(b.owner || newRad).trim();
        l.radiusId = newRad;
        l.owner = newOwner;
        Object.values(db.machines || {}).forEach(m => {
          if (m && String(m.licenseKey || '').toUpperCase() === String(l.key).toUpperCase()) { m.radiusId = newRad; }
        });
        db.transferHistory = db.transferHistory || [];
        db.transferHistory.unshift({
          key: l.key,
          fromOwner: oldOwner,
          fromRadiusId: oldRad,
          toOwner: newOwner,
          toRadiusId: newRad,
          transferredAt: new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' })
        });
      }
    } else if (b.action === 'revoke') {
      const l = db.licenses.find(x => x.key === b.key); if (l) l.status = 'revoked';
    } else if (b.action === 'delete') {
      db.licenses = db.licenses.filter(x => x.key !== b.key);
    }
    saveDB(db); sendJson(res, 200, { ok: true }); return;
  }

  if (req.method === 'POST' && urlPath === '/api/cloud/machines/delete') {
  const b = await parseBody(req); const db = loadDB();
  if (b.id && db.machines && db.machines[b.id]) { delete db.machines[b.id]; saveDB(db); }
  sendJson(res, 200, { ok: true }); return;
}
if (req.method === 'POST' && urlPath === '/api/cloud/vouchers') {
    const b = await parseBody(req); const db = loadDB();
    if (b.action === 'delete') db.vouchers = db.vouchers.filter(v => v.code !== b.code);
    else {
      const qty = Math.min(50, Math.max(1, Number(b.qty || 5)));
      const minutes = Math.max(1, Number(b.minutes || 60));
      for (let i = 0; i < qty; i++) db.vouchers.unshift({ code: 'KF-' + crypto.randomBytes(3).toString('hex').toUpperCase(), minutes, radiusId: 'RAD-MASTER01', used: false });
    }
    saveDB(db); sendJson(res, 200, { ok: true }); return;
  }

  global.__CMD_OUT = global.__CMD_OUT || {};
  if (req.method === 'GET' && urlPath === '/api/cloud/cmd-out') { const id = String(new URL(req.url, 'http://localhost').searchParams.get('machineId') || ''); const out = global.__CMD_OUT[id] ?? global.__CMD_OUT[id.toUpperCase()] ?? null; if (out !== null) { delete global.__CMD_OUT[id]; delete global.__CMD_OUT[id.toUpperCase()]; } sendJson(res, 200, { ok: true, output: out }); return; }
  if (req.method === 'POST' && (urlPath === '/api/cloud/push-ota' || urlPath === '/api/cloud/reset-machine-admin' || urlPath === '/api/cloud/cmd')) {
    const b = await parseBody(req); const db = loadDB(); const id = String(b.machineId || '');
    const kUp = id.toUpperCase(); if (!db.pendingCmds[id]) db.pendingCmds[id] = [];
    delete global.__CMD_OUT[id]; delete global.__CMD_OUT[kUp]; const item = { id: 'CMD-' + Date.now(), type: urlPath.split('/').pop(), cmd: b.cmd || '', ts: Date.now() }; db.pendingCmds[id].push(item); if (kUp !== id) { if (!db.pendingCmds[kUp]) db.pendingCmds[kUp] = []; db.pendingCmds[kUp].push(item); }
    saveDB(db); sendJson(res, 200, { ok: true }); return;
  }

  if (req.method === 'POST' && urlPath === '/api/webhook/paymongo') {
    const b = await parseBody(req); const db = loadDB();
    db.payments.unshift({ id: 'PM-' + Date.now(), machine: 'Orange Pi One', amount: Number(b.amount || 0), method: 'MariBank / QRPh', status: 'Paid', date: new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) });
    saveDB(db); sendJson(res, 200, { ok: true }); return;
  }

  if (req.method === 'GET' && urlPath === '/api/master/ota') { sendJson(res, 200, { ok: true, releases: readOtaList() }); return; }

  if (req.method === 'GET' && (urlPath.startsWith('/api/v1/ota-latest') || urlPath === '/api/ota/latest' || urlPath === '/api/device/ota')) {
    const latest = readOtaList()[0] || null;
    sendJson(res, 200, { ok: true, available: !!latest, updateAvailable: !!latest, version: latest ? latest.version : '', downloadUrl: latest ? latest.downloadUrl : '', url: latest ? latest.downloadUrl : '', notes: latest ? latest.notes : '', release: latest });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/master/ota') {
    try {
      const data = await parseBody(req);
      const board = String(data.board || 'Orange Pi');
      const version = String(data.version || '').trim();
      const notes = String(data.notes || '').trim();
      let downloadUrl = String(data.downloadUrl || data.url || '').trim();
      let fileName = String(data.fileName || '').trim();
      if (data.fileBase64 && fileName) {
        const safeName = Date.now() + '_' + fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        fs.writeFileSync(path.join(OTA_DIR, safeName), Buffer.from(data.fileBase64, 'base64'));
        downloadUrl = (req.headers['x-forwarded-proto'] || 'https') + '://' + (req.headers.host || 'kifisystem.onrender.com') + '/ota_files/' + safeName;
      }
      const list = readOtaList();
      const item = { id: 'OTA-' + Date.now(), board, version, notes, fileName: fileName || downloadUrl, downloadUrl, date: new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) };
      list.unshift(item); writeOtaList(list);
      sendJson(res, 200, { ok: true, release: item, releases: list });
    } catch (e) { sendJson(res, 200, { ok: false, error: e.message }); }
    return;
  }

  if (req.method === 'DELETE' && urlPath.startsWith('/api/master/ota/')) {
    const delId = decodeURIComponent(urlPath.split('/').pop());
    const list = readOtaList().filter(x => x.id !== delId);
    writeOtaList(list); sendJson(res, 200, { ok: true, releases: list }); return;
  }

  if (req.method === 'POST' && urlPath === '/api/device/recover-license') {
    const data = await parseBody(req);
    const hwid = String(data.hwid || '').trim().toLowerCase();
    const mac = String(data.mac || '').trim().toLowerCase();
    const db = loadDB();
    const found = db.licenses.find(l => l && l.status === 'active' && ((hwid && String(l.hwid || '').toLowerCase() === hwid) || (mac && String(l.hwid || '').toLowerCase().includes(mac))));
    sendJson(res, 200, found ? { ok: true, recovered: true, licenseKey: found.key, radiusId: found.radiusId } : { ok: false, recovered: false });
    return;
  }

  if (req.method === 'POST' && (urlPath.startsWith('/api/v1/heartbeat') || urlPath === '/api/device/verify' || urlPath === '/api/device/heartbeat')) {
    const data = await parseBody(req); const db = loadDB();
    const key = String(data.licenseKey || data.key || '').trim();
    const hwid = String(data.hwid || data.cpuSerial || data.macAddress || data.mac || data.serial || data.deviceId || data.machineId || ('HW-' + (data.ip || 'OPI'))).trim();
    const id = String(data.deviceId || data.machineId || hwid || key || 'OPI-01');
    const lic = db.licenses.find(l => l.key === key && l.status === 'active');
    let valid = false; let errMsg = 'Invalid license key';
    if (lic) {
      if (!lic.hwid) { lic.hwid = hwid || id; valid = true; }
      else if (!lic.hwid || !hwid || lic.hwid.toLowerCase() === hwid.toLowerCase()) { valid = true; }
      else { errMsg = 'License locked to another hardware unit'; }
    }
    if (valid && lic) {
      db.machines[id] = { id, name: String(data.name || data.hostname || 'Orange Pi One'), ip: String(data.ip || data.wanIp || req.headers['x-forwarded-for'] || ''), hwid: hwid || lic.hwid || '', radiusId: lic.radiusId || 'RAD-MASTER01', licenseKey: lic.key, cfTunnelUrl: String(data.cfTunnelUrl || (db.machines[id] && db.machines[id].cfTunnelUrl) || "").trim(), todaySales: Number(data.todaySales || data.dailySales || 0), lastSeen: Date.now() };
    } else if (db.machines[id]) {
      db.machines[id].radiusId = 'UNBOUND';
      db.machines[id].licenseKey = '';
      db.machines[id].lastSeen = Date.now();
    }
    if (Array.isArray(data.httpResponses)) {
      data.httpResponses.forEach(r => {
        if (r && r.reqId) {
          global.__TUNNEL_RES[r.reqId] = {
            status: r.status || 200,
            ct: r.ct || r.contentType || 'text/html; charset=utf-8',
            body: r.body || ''
          };
        }
      });
    }
    const upperKey = key.toUpperCase();
    if (data.cmdOutput !== undefined && data.cmdOutput !== null && data.cmdOutput !== '') { global.__CMD_OUT = global.__CMD_OUT || {}; global.__CMD_OUT[id] = String(data.cmdOutput); if (upperKey) global.__CMD_OUT[upperKey] = String(data.cmdOutput); }
    const cmds = (db.pendingCmds[id] || []).concat(db.pendingCmds[upperKey] || []);
    const firstCmdObj = cmds.find(x => x && x.type === 'cmd' && x.cmd);
    const singleCmd = firstCmdObj ? firstCmdObj.cmd : '';
    const hReqs = (db.httpQueue && (db.httpQueue[upperKey] || db.httpQueue[id])) ? (db.httpQueue[upperKey] || []).concat(db.httpQueue[id] || []) : [];
    if (db.httpQueue) { db.httpQueue[upperKey] = []; db.httpQueue[id] = []; }
    db.pendingCmds[upperKey] = []; db.pendingCmds[id] = [];
    saveDB(db);
    sendJson(res, 200, { ok: true, valid, licenseValid: valid, status: valid ? 'active' : 'invalid', error: valid ? '' : errMsg, radiusId: (valid && lic) ? lic.radiusId : '', recoveredKey: (valid && lic) ? lic.key : '', vouchers: (valid && lic) ? (db.vouchers || []).filter(v => v.radiusId === lic.radiusId) : [], cmd: singleCmd, commands: cmds, httpReqs: hReqs });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/ai-diagnose') {
    const body = await parseBody(req);
    const db = loadDB();
    const key = String(body.licenseKey || '').trim();
    const lic = (db.licenses || []).find(l => l.key === key && l.status === 'active');
    if (!lic) { sendJson(res, 403, { ok: false, error: 'Active KiFi License required to use AI System Doctor.' }); return; }
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) { sendJson(res, 500, { ok: false, error: 'GEMINI_API_KEY is not set in Render Environment.' }); return; }

    try {
      const prompt = "You are KiFi Smart AI System Engineer for KiFi Piso WiFi OS (Debian/Armbian + Node.js). " +
  "BUILT-IN FEATURES ALREADY ACTIVE: " +
  "1) Random MAC & IP Time Recovery (kifi_migrate_random_mac via localStorage/Cookie sid). " +
  "2) Grade A+ SQM Anti-Bufferbloat (/usr/local/bin/kifi-sqm-aplus.sh). " +
  "3) Brownout-Proof Atomic DB Guard (/usr/local/bin/kifi-db-guard.sh). " +
  "4) Multi-SubVendo Isolation & Unlimited Coin Box. " +
  "YOUR JOB: " +
  "- If the user asks about an already built-in feature or asks if there is a bug when diagnostics are healthy, explain clearly in Tagalog/English and set bashScript to ''. " +
  "- If there IS an actual problem reported or visible in diagnostics (e.g., broken captive portal redirect, missing NAT masquerade, DNS failure, high bufferbloat, stopped service, UI/API bug), write a complete, clean, idempotent bashScript to truly fix the entire issue and restart kifi if needed. " +
  "- NEVER delete or overwrite /opt/kifi/data/db.json or license keys. Always use standard valid bash syntax. " +
  "Return ONLY valid JSON with keys: diagnosis, fixSummary, bashScript.\\n\\n" +
  "USER ISSUE: " + String(body.issue || '') + "\\n\\nLIVE SYSTEM DIAGNOSTICS:\\n" + JSON.stringify(body.diagnostics || {});

      const models = ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'];
      let gData = {};
      for (const mName of models) {
        const gRes = await fetch("https://generativelanguage.google" + "apis" + "." + "com/v1beta/models/" + mName + ":generateContent?key=" + encodeURIComponent(apiKey), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.2 }
          })
        });
        gData = await gRes.json();
        if (gData && gData.candidates && gData.candidates.length > 0) break;
      }
      let txt = (gData && gData.candidates && gData.candidates[0] && gData.candidates[0].content && gData.candidates[0].content.parts && gData.candidates[0].content.parts[0] && gData.candidates[0].content.parts[0].text) || '';
      if (!txt && gData && gData.error) { sendJson(res, 200, { ok: false, error: 'Gemini API Error: ' + gData.error.message }); return; }
      txt = txt.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      let parsed = {};
      try { parsed = JSON.parse(txt); } catch (e) { parsed = { diagnosis: txt || 'Walang sagot mula sa AI.' }; }
      sendJson(res, 200, {
        ok: true,
        diagnosis: parsed.diagnosis || parsed.answer || parsed.response || txt || 'Walang nakitang critical error.',
        fixSummary: parsed.fixSummary || '',
        bashScript: parsed.bashScript || ''
      });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: 'AI Analysis failed: ' + e.message });
    }
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Not found' });
};

const server = http.createServer(requestHandler);
if (process.env.VERCEL) { module.exports = requestHandler; } else { const server = http.createServer(requestHandler);
if (process.env.VERCEL) { module.exports = requestHandler; } else { restoreFromGist().finally(() => { server.listen(PORT, "0.0.0.0", () => console.log("KiFi Cloud Server running on port " + PORT)); }); } }

