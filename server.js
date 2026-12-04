const http = require('http');
const fs = require('fs');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DB_FILE = './cloud_db.json';

let db = {
  adminUser: 'admin',
  adminPass: 'admin123',
  licenses: {
    'KIFI-2026-UNLI001': { key: 'KIFI-2026-UNLI001', status: 'active', boundHw: null, machineName: 'Available (Unused)', created: Date.now() },
    'KIFI-2026-NMWMX4M': { key: 'KIFI-2026-NMWMX4M', status: 'active', boundHw: null, machineName: 'Available (Unused)', created: Date.now() }
  },
  machines: {},
  fleetVouchers: {},
  cmdQueue: {},
  cmdResults: {},
  httpQueue: {},
  httpResults: {}
};

if (fs.existsSync(DB_FILE)) {
  try {
    const saved = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    db = Object.assign(db, saved);
  } catch (e) {}
}
function saveDb() {
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); } catch (e) {}
}

const activeTokens = new Set();

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const [k, v] = p.trim().split('=');
    if (k) out[k] = v;
  });
  return out;
}

function isAuthed(req) {
  const hdr = req.headers['x-cloud-token'] || '';
  const ck = parseCookies(req).kifi_cloud_tok || '';
  return (hdr && activeTokens.has(hdr)) || (ck && activeTokens.has(ck));
}

function readBody(req) {
  return new Promise(resolve => {
    let raw = '';
    req.on('data', c => raw += c);
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (e) { resolve({}); } });
  });
}

const HTML = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>KiFi System</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 64 64%27%3E%3Crect width=%2764%27 height=%2764%27 rx=%2716%27 fill=%27%2312131a%27/%3E%3Cpath d=%27M14 26a26 26 0 0 1 36 0M21 34a16 16 0 0 1 22 0M28 42a6 6 0 0 1 8 0%27 stroke=%27%23facc15%27 stroke-width=%275%27 stroke-linecap=%27round%27 fill=%27none%27/%3E%3Ccircle cx=%2732%27 cy=%2749%27 r=%274%27 fill=%27%23ea580c%27/%3E%3C/svg%3E">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{background:#09090b;color:#f4f4f5;font-family:'Segoe UI',system-ui,sans-serif;display:flex;min-height:100vh}
.side{width:235px;background:#111217;border-right:1px solid rgba(255,255,255,.08);padding:18px 14px;display:flex;flex-direction:column;gap:6px}
.logo{font-size:19px;font-weight:900;color:#fff;margin-bottom:16px;display:flex;align-items:center;gap:8px}
.logo span{background:#ea580c;padding:3px 8px;border-radius:6px;font-size:14px}
.nav{background:transparent;color:#a1a1aa;border:none;text-align:left;padding:11px 12px;border-radius:9px;font-weight:700;font-size:13px;cursor:pointer}
.nav.act,.nav:hover{background:rgba(234,88,12,.16);color:#fb923c}
.main{flex:1;padding:24px;max-width:1150px}
.grid3{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;margin:16px 0}
.card{background:#12131a;border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:18px;margin-bottom:14px}
.lbl{font-size:12px;color:#9ca3af}
.val{font-size:26px;font-weight:900;margin-top:6px}
.btn{background:#ea580c;color:#fff;border:none;padding:8px 14px;border-radius:8px;font-weight:700;font-size:12px;cursor:pointer;display:inline-block}
.btn-grn{background:#16a34a}.btn-red{background:#dc2626}.btn-blu{background:#0284c7}
.badge{padding:4px 10px;border-radius:99px;font-size:11px;font-weight:800;display:inline-block}
.on{background:rgba(34,197,94,.2);color:#4ade80}.off{background:rgba(239,68,68,.2);color:#f87171}.avail{background:rgba(56,189,248,.2);color:#38bdf8}
table{width:100%;border-collapse:collapse;font-size:13px;margin-top:10px}
th,td{padding:11px 8px;border-bottom:1px solid rgba(255,255,255,.07);text-align:left}
input,select{background:#09090b;color:#fff;border:1px solid #27272a;padding:9px 11px;border-radius:8px;font-size:13px}
.sec{display:none}.sec.act{display:block}
.login-gate{position:fixed;inset:0;z-index:9999;background:radial-gradient(circle at top,#27150c,#09090b 80%);display:flex;justify-content:center;align-items:center;padding:18px}
.login-box{background:#12131a;border:2px solid #ea580c;border-radius:20px;padding:28px;width:100%;max-width:370px;text-align:center;box-shadow:0 0 35px rgba(234,88,12,.25)}
</style></head><body>

<!-- LOGIN GATE -->
<div class="login-gate" id="cloudLoginGate">
  <div class="login-box">
    <div style="font-size:22px;font-weight:900;color:#fff;margin-bottom:6px;"><span style="background:#ea580c;padding:3px 8px;border-radius:6px;font-size:16px;">KiFi</span> Cloud 2.0</div>
    <p style="font-size:12px;color:#9ca3af;margin-bottom:18px;">Authorized Administrator Access Only</p>
    <input type="text" id="cUser" style="width:100%;margin-bottom:10px;" placeholder="Username" value="admin">
    <input type="password" id="cPass" style="width:100%;margin-bottom:14px;" placeholder="Password">
    <button type="button" class="btn" id="btnCloudLogin" style="width:100%;padding:12px;font-size:14px;">SIGN IN TO CLOUD</button>
    <div id="cLoginErr" style="color:#f87171;font-size:12px;margin-top:10px;display:none;">Invalid username or password!</div>
  </div>
</div>

<aside class="side">
  <div class="logo"><span>KiFi</span> System</div>
  <button type="button" class="nav act" data-tab="dash">📊 Dashboard</button>
  <button type="button" class="nav" data-tab="machines">🖥️ Machines</button>
  <button type="button" class="nav" data-tab="licenses">🔑 Licenses (1:1 Lock)</button>
  <button type="button" class="nav" data-tab="vouchers">🎟️ Fleet Vouchers</button>
  <button type="button" class="nav" data-tab="account">⚙️ Account &amp; Security</button>
  <div style="margin-top:auto;padding-top:14px;border-top:1px solid rgba(255,255,255,.08);">
    <button type="button" class="btn btn-red" id="btnCloudLogout" style="width:100%;">🚪 Logout</button>
  </div>
</aside>

<main class="main">
  <div id="dash" class="sec act">
    <h1 style="margin-bottom:14px;">Dashboard</h1>
    <div class="grid3">
      <div class="card"><div class="lbl">Bound Machines</div><div class="val" id="mTot">0</div><div class="lbl" id="mSub" style="margin-top:4px;">0 Online • 0 Offline</div></div>
      <div class="card"><div class="lbl">Active / Available Licenses</div><div class="val" style="color:#4ade80;" id="lTot">0</div></div>
      <div class="card"><div class="lbl">Centralized Today Sales</div><div class="val" style="color:#facc15;" id="sTot">₱0.00</div></div>
    </div>
    <div class="card">
      <h3 style="margin-bottom:10px;">Live Bound Machine Fleet</h3>
      <table><thead><tr><th>Unit / Hardware MAC</th><th>Status</th><th>Users</th><th>Today Sales</th><th>Total Sales</th><th>Ping</th></tr></thead>
      <tbody id="dashRows"><tr><td colspan="6" style="text-align:center;color:#9ca3af;">No bound machines active</td></tr></tbody></table>
    </div>
  </div>

  <div id="machines" class="sec">
    <h1 style="margin-bottom:14px;">Machines &amp; Remote Access</h1>
    <div class="card">
      <table><thead><tr><th>Machine / MAC</th><th>License Key</th><th>Status</th><th>Last Heartbeat</th><th>Remote Actions</th></tr></thead>
      <tbody id="machRows"><tr><td colspan="5" style="text-align:center;color:#9ca3af;">No machines bound yet</td></tr></tbody></table>
    </div>
    <div class="card" id="termBox" style="display:none;">
      <h3 id="termTitle" style="margin-bottom:8px;">Remote Shell</h3>
      <div style="display:flex;gap:8px;"><input id="cmdInp" style="flex:1;" placeholder="e.g. uptime or systemctl status kifi.service"><button type="button" class="btn" id="btnSendCmd">Run Command</button></div>
      <pre id="cmdOut" style="background:#09090b;padding:12px;border-radius:8px;margin-top:10px;font-size:12px;color:#4ade80;min-height:60px;"></pre>
    </div>
  </div>

  <div id="licenses" class="sec">
    <h1 style="margin-bottom:14px;">WiFi Licenses (Strict 1-to-1 Machine Lock)</h1>
    <div class="card" style="display:flex;gap:8px;flex-wrap:wrap;">
      <input id="newLicName" placeholder="Label (e.g. Vendo Unit 3)">
      <input id="newLicKey" placeholder="Custom Key (Optional)">
      <button type="button" class="btn btn-grn" id="btnAddLic">+ Generate License</button>
    </div>
    <div class="card">
      <table><thead><tr><th>License Key</th><th>Assigned Unit</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody id="licRows"></tbody></table>
    </div>
  </div>

  <div id="vouchers" class="sec">
    <h1 style="margin-bottom:14px;">Centralized Fleet Vouchers</h1>
    <div class="card" style="display:flex;gap:8px;flex-wrap:wrap;">
      <select id="fvPeso"><option value="1">₱1 (15m)</option><option value="5" selected>₱5 (5h)</option><option value="10">₱10 (12h)</option><option value="50">₱50 (3d)</option></select>
      <input id="fvQty" type="number" value="5" min="1" max="50" style="width:75px;">
      <button type="button" class="btn" id="btnGenV">Create Fleet Vouchers</button>
    </div>
    <div class="card" id="fvList" style="font-family:monospace;color:#facc15;font-size:13px;"></div>
  </div>

  <div id="account" class="sec">
    <h1 style="margin-bottom:14px;">Cloud Account &amp; Password</h1>
    <div class="card" style="max-width:440px;">
      <div style="margin-bottom:12px;"><label class="lbl" style="display:block;margin-bottom:5px;">New Admin Username</label><input id="updUser" style="width:100%;" placeholder="admin"></div>
      <div style="margin-bottom:14px;"><label class="lbl" style="display:block;margin-bottom:5px;">New Admin Password</label><input type="password" id="updPass" style="width:100%;" placeholder="Enter new password"></div>
      <button type="button" class="btn btn-grn" id="btnSaveAcct">Update Cloud Credentials</button>
    </div>
  </div>
</main>

<script>
let activeLic = '';
let cloudToken = sessionStorage.getItem('kifi_cloud_token') || '';

function apiPost(url, data) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cloud-token': cloudToken },
    body: JSON.stringify(data || {})
  }).then(r => {
    if (r.status === 401) { doLogoutUI(); throw new Error('Unauthorized'); }
    return r.json();
  });
}

function doLogoutUI() {
  cloudToken = '';
  sessionStorage.removeItem('kifi_cloud_token');
  document.cookie = 'kifi_cloud_tok=; path=/; max-age=0';
  document.getElementById('cPass').value = '';
  document.getElementById('cloudLoginGate').style.display = 'flex';
}

function submitCloudLogin() {
  const username = document.getElementById('cUser').value.trim();
  const password = document.getElementById('cPass').value;
  fetch('/api/cloud/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  }).then(r => r.json()).then(d => {
    if (d.ok && d.token) {
      cloudToken = d.token;
      sessionStorage.setItem('kifi_cloud_token', cloudToken);
      document.cookie = 'kifi_cloud_tok=' + cloudToken + '; path=/; SameSite=Lax';
      document.getElementById('cloudLoginGate').style.display = 'none';
      document.getElementById('cLoginErr').style.display = 'none';
      load();
    } else {
      document.getElementById('cLoginErr').style.display = 'block';
    }
  });
}

document.getElementById('btnCloudLogin').onclick = submitCloudLogin;
document.getElementById('cPass').onkeydown = function(e) { if (e.key === 'Enter') submitCloudLogin(); };
document.getElementById('btnCloudLogout').onclick = function() {
  apiPost('/api/cloud/logout', {}).catch(() => {});
  doLogoutUI();
};

document.getElementById('btnSaveAcct').onclick = function() {
  const newUser = document.getElementById('updUser').value.trim();
  const newPass = document.getElementById('updPass').value;
  if (!newPass) return alert('Enter a new password!');
  apiPost('/api/cloud/account', { newUser, newPass }).then(() => {
    document.getElementById('updPass').value = '';
    alert('Cloud Username & Password Updated!');
  });
};

document.addEventListener('click', function(e) {
  const nav = e.target.closest('.nav[data-tab]');
  if (nav) {
    document.querySelectorAll('.sec').forEach(s => s.classList.remove('act'));
    document.querySelectorAll('.nav').forEach(b => b.classList.remove('act'));
    document.getElementById(nav.dataset.tab).classList.add('act');
    nav.classList.add('act');
    return;
  }

  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  const key = btn.dataset.k;

  if (act === 'revoke') {
    apiPost('/api/cloud/license', {action:'status', key:key, status:'revoked'}).then(load);
  } else if (act === 'reissue') {
    apiPost('/api/cloud/license', {action:'status', key:key, status:'active'}).then(load);
  } else if (act === 'delete') {
    if (confirm('Delete this license key?')) {
      apiPost('/api/cloud/license', {action:'delete', key:key}).then(load);
    }
  } else if (act === 'copy') {
    navigator.clipboard.writeText(key);
    alert('Copied License Key: ' + key);
  } else if (act === 'term') {
    activeLic = key;
    document.getElementById('termBox').style.display = 'block';
    document.getElementById('termTitle').innerText = 'Remote Shell: ' + key;
  }
});

document.getElementById('btnAddLic').onclick = function() {
  apiPost('/api/cloud/license', {action:'create', name:document.getElementById('newLicName').value, key:document.getElementById('newLicKey').value}).then(() => {
    document.getElementById('newLicName').value = '';
    document.getElementById('newLicKey').value = '';
    load();
  });
};

document.getElementById('btnSendCmd').onclick = function() {
  const cmd = document.getElementById('cmdInp').value;
  document.getElementById('cmdOut').innerText = 'Sending command...';
  apiPost('/api/cloud/cmd', {licenseKey:activeLic, cmd:cmd});
};

document.getElementById('btnGenV').onclick = function() {
  apiPost('/api/cloud/vouchers', {peso:+document.getElementById('fvPeso').value, qty:+document.getElementById('fvQty').value}).then(load);
};

function load(){
  if (!cloudToken) return;
  fetch('/api/cloud/state', { headers: { 'x-cloud-token': cloudToken } }).then(r => {
    if (r.status === 401) { doLogoutUI(); throw new Error('Unauthorized'); }
    return r.json();
  }).then(d => {
    document.getElementById('cloudLoginGate').style.display = 'none';
    const now = Date.now();
    const lics = Object.values(d.licenses || {});
    let onCnt = 0, offCnt = 0, salesSum = 0;
    const dRows = [], mRows = [];

    lics.filter(l => l.status === 'active' && d.machines[l.key]).forEach(l => {
      const m = d.machines[l.key];
      const isOnline = m.lastSeen && (now - m.lastSeen < 15000);
      if (isOnline) { onCnt++; salesSum += (m.dailySales || 0); } else { offCnt++; }
      const stBadge = isOnline ? '<span class="badge on">ONLINE</span>' : '<span class="badge off">OFFLINE</span>';
      dRows.push('<tr><td><b>' + l.machineName + '</b><br><small style="color:#9ca3af">' + l.key + '</small></td><td>' + stBadge + '</td><td>' + (m.activeUsers || 0) + '</td><td style="color:#4ade80;font-weight:700">₱' + (m.dailySales || 0).toFixed(2) + '</td><td>₱' + (m.totalSales || 0).toFixed(2) + '</td><td>' + (m.pingMs || 0) + ' ms</td></tr>');
      mRows.push('<tr><td><b>' + l.machineName + '</b></td><td>' + l.key + '</td><td>' + stBadge + '</td><td>' + (m.lastSeen ? Math.round((now - m.lastSeen) / 1000) + 's ago' : 'Never') + '</td><td><button type="button" class="btn btn-blu" data-act="term" data-k="' + l.key + '">Terminal</button> <a class="btn" href="/tunnel/' + l.key + '/admin" target="_blank" style="text-decoration:none">Remote Admin</a></td></tr>');
    });

    document.getElementById('mTot').innerText = (onCnt + offCnt);
    document.getElementById('mSub').innerText = onCnt + ' Online • ' + offCnt + ' Offline';
    document.getElementById('lTot').innerText = lics.filter(x => x.status === 'active').length;
    document.getElementById('sTot').innerText = '₱' + salesSum.toFixed(2);
    document.getElementById('dashRows').innerHTML = dRows.length ? dRows.join('') : '<tr><td colspan="6" style="text-align:center;color:#9ca3af;">No bound machines active</td></tr>';
    document.getElementById('machRows').innerHTML = mRows.length ? mRows.join('') : '<tr><td colspan="5" style="text-align:center;color:#9ca3af;">No machines bound yet</td></tr>';

    document.getElementById('licRows').innerHTML = lics.map(l => {
      const isRev = l.status !== 'active';
      const isUsed = !isRev && !!l.boundHw;
      const stHtml = isRev
        ? '<span class="badge off">REVOKED (UNBOUND)</span>'
        : (isUsed
            ? '<span class="badge on">USED • ' + l.boundHw + '</span>'
            : '<span class="badge avail">AVAILABLE</span>');

      let actHtml = '';
      if (isRev) {
        actHtml = '<button type="button" class="btn btn-grn" data-act="reissue" data-k="' + l.key + '">Re-Issue</button> <button type="button" class="btn btn-red" data-act="delete" data-k="' + l.key + '">Del</button>';
      } else if (isUsed) {
        actHtml = '<button type="button" class="btn btn-red" data-act="revoke" data-k="' + l.key + '">Revoke</button>';
      } else {
        actHtml = '<button type="button" class="btn btn-blu" data-act="copy" data-k="' + l.key + '">Copy</button> <button type="button" class="btn btn-red" data-act="delete" data-k="' + l.key + '">Del</button>';
      }
      return '<tr><td><b>' + l.key + '</b></td><td>' + l.machineName + '</td><td>' + stHtml + '</td><td>' + actHtml + '</td></tr>';
    }).join('');

    if (activeLic && d.cmdResults[activeLic]) document.getElementById('cmdOut').innerText = d.cmdResults[activeLic];
    document.getElementById('fvList').innerText = Object.entries(d.fleetVouchers || {}).filter(v => !v[1].used).map(v => v[0] + ' (₱' + v[1].peso + ')').join(', ') || 'No active fleet vouchers';
  }).catch(() => {});
}

if (cloudToken) {
  document.cookie = 'kifi_cloud_tok=' + cloudToken + '; path=/; SameSite=Lax';
  load();
}
setInterval(load, 2500);
</script></body></html>`;

http.createServer(async (req, res) => {
  const [url] = req.url.split('?');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-cloud-token');
  res.setHeader('Cache-Control', 'no-store, must-revalidate');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };

  // 1. Public Heartbeat for Orange Pi One units
  if (url === '/api/v1/heartbeat' && req.method === 'POST') {
    const b = await readBody(req);
    const key = (b.licenseKey || '').trim().toUpperCase();
    const hwId = (b.deviceId || 'UNKNOWN-HW').trim().toUpperCase();
    if (!key || !db.licenses[key]) {
      return json({ valid: false, status: 'invalid', error: 'License is invalid' });
    }
    const lic = db.licenses[key];
    if (lic.status !== 'active') {
      delete db.machines[key];
      saveDb();
      return json({ valid: false, status: 'revoked', error: 'License is revoked' });
    }
    if (!lic.boundHw) {
      lic.boundHw = hwId;
      if (!lic.machineName || lic.machineName === 'Unbound (Revoked)' || lic.machineName === 'Available (Unused)') {
        lic.machineName = hwId;
      }
    } else if (lic.boundHw !== hwId) {
      return json({ valid: false, status: 'invalid', error: 'License is invalid (already used by another machine)' });
    }

    db.machines[key] = {
      licenseKey: key,
      deviceId: hwId,
      dailySales: Number(b.dailySales || 0),
      totalSales: Number(b.totalSales || 0),
      activeUsers: Number(b.activeUsers || 0),
      pingMs: Number(b.pingMs || 0),
      version: b.version || 'v3.0.0-PRO',
      lastSeen: Date.now()
    };

    if (b.cmdOutput) db.cmdResults[key] = b.cmdOutput;
    if (Array.isArray(b.httpResponses)) {
      b.httpResponses.forEach(hr => { db.httpResults[hr.reqId] = hr; });
    }

    const pendingCmd = db.cmdQueue[key] || null;
    delete db.cmdQueue[key];

    const pendingHttp = db.httpQueue[key] || [];
    db.httpQueue[key] = [];

    saveDb();
    return json({
      valid: true,
      status: 'active',
      fleetVouchers: db.fleetVouchers,
      cmd: pendingCmd,
      httpReqs: pendingHttp
    });
  }

  // 2. Cloud Login / Logout
  if (url === '/api/cloud/login' && req.method === 'POST') {
    const b = await readBody(req);
    if (b.username === (db.adminUser || 'admin') && b.password === (db.adminPass || 'admin123')) {
      const tok = crypto.randomBytes(16).toString('hex');
      activeTokens.add(tok);
      return json({ ok: true, token: tok });
    }
    return json({ ok: false }, 401);
  }

  if (url === '/api/cloud/logout' && req.method === 'POST') {
    const hdr = req.headers['x-cloud-token'] || '';
    if (hdr) activeTokens.delete(hdr);
    return json({ ok: true });
  }

  // 3. Protected Cloud APIs
  if (url.startsWith('/api/cloud/')) {
    if (!isAuthed(req)) return json({ ok: false, error: 'Unauthorized' }, 401);

    if (url === '/api/cloud/state') {
      const safeCopy = Object.assign({}, db);
      delete safeCopy.adminPass;
      return json(safeCopy);
    }

    if (url === '/api/cloud/account' && req.method === 'POST') {
      const b = await readBody(req);
      if (b.newUser) db.adminUser = b.newUser;
      if (b.newPass) db.adminPass = b.newPass;
      saveDb();
      return json({ ok: true });
    }

    if (url === '/api/cloud/license' && req.method === 'POST') {
      const b = await readBody(req);
      if (b.action === 'status' && db.licenses[b.key]) {
        db.licenses[b.key].status = b.status;
        delete db.machines[b.key];
        db.licenses[b.key].boundHw = null;
        db.licenses[b.key].machineName = (b.status === 'revoked') ? 'Unbound (Revoked)' : 'Available (Unused)';
        saveDb();
      } else if (b.action === 'delete' && db.licenses[b.key]) {
        delete db.licenses[b.key];
        delete db.machines[b.key];
        saveDb();
      } else if (b.action === 'create') {
        const k = (b.key || ('KIFI-2026-' + crypto.randomBytes(3).toString('hex').toUpperCase())).toUpperCase();
        db.licenses[k] = { key: k, status: 'active', boundHw: null, machineName: b.name || 'Available (Unused)', created: Date.now() };
        saveDb();
      }
      return json({ ok: true });
    }

    if (url === '/api/cloud/cmd' && req.method === 'POST') {
      const b = await readBody(req);
      if (b.licenseKey && b.cmd) db.cmdQueue[b.licenseKey] = b.cmd;
      return json({ ok: true });
    }

    if (url === '/api/cloud/vouchers' && req.method === 'POST') {
      const b = await readBody(req);
      const peso = Number(b.peso || 5), qty = Math.min(50, Number(b.qty || 1));
      const secMap = { 1: 900, 5: 18000, 10: 43200, 50: 259200 };
      for (let i = 0; i < qty; i++) {
        const code = 'KIFI-' + crypto.randomBytes(3).toString('hex').toUpperCase();
        db.fleetVouchers[code] = { peso, seconds: secMap[peso] || (peso * 900), used: false };
      }
      saveDb();
      return json({ ok: true });
    }
  }

  // 4. Protected Remote Tunnel (/tunnel/:licenseKey/admin)
  if (url.startsWith('/tunnel/')) {
    if (!isAuthed(req)) {
      res.writeHead(302, { Location: '/' });
      return res.end();
    }
    const parts = url.split('/');
    const licKey = (parts[2] || '').toUpperCase();
    const targetPath = '/' + parts.slice(3).join('/');
    const reqId = crypto.randomBytes(6).toString('hex');
    let rawBody = '';
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      rawBody = await new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => r(d)); });
    }
    if (!db.httpQueue[licKey]) db.httpQueue[licKey] = [];
    db.httpQueue[licKey].push({ reqId, method: req.method, path: targetPath || '/admin', body: rawBody });

    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 300));
      if (db.httpResults[reqId]) {
        const resp = db.httpResults[reqId];
        delete db.httpResults[reqId];
        res.writeHead(resp.status || 200, { 'Content-Type': resp.ct || 'text/html' });
        return res.end(resp.body || '');
      }
    }
    res.writeHead(504, { 'Content-Type': 'text/plain' });
    return res.end('Tunnel timeout: Make sure KiFi machine is ONLINE.');
  }

  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(HTML);
}).listen(PORT, '0.0.0.0', () => console.log('KiFi System Protected Server running on port', PORT));