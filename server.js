const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const OTA_DIR = path.join(__dirname, 'ota_files');
const DB_FILE = path.join(DATA_DIR, 'cloud_db.json');
const OTA_FILE = path.join(OTA_DIR, 'releases.json');

try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
try { fs.mkdirSync(OTA_DIR, { recursive: true }); } catch (e) {}

const MASTER_EMAIL = 'restybriola@gmail.com';
const MASTER_PASS  = 'kifiadmin2026';

function defaultDB() {
  return {
    masterEmail: MASTER_EMAIL,
    masterPass: MASTER_PASS,
    radiusId: 'RAD-MASTER01',
    machines: {},
    licenses: [
      { key: 'KIFI-2026-NMWMX4M', owner: 'Master Unit 1', radiusId: 'RAD-MASTER01', hwid: '', status: 'active', createdAt: '2026-07-01' },
      { key: 'KIFI-2026-PRO0002', owner: 'Spare Unit 2', radiusId: 'RAD-MASTER01', hwid: '', status: 'active', createdAt: '2026-07-01' }
    ],
    operators: [
      { email: MASTER_EMAIL, radiusId: 'RAD-MASTER01', role: 'Master Admin' }
    ],
    payments: [],
    vouchers: []
  };
}

function loadDB() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      const init = defaultDB();
      fs.writeFileSync(DB_FILE, JSON.stringify(init, null, 2));
      return init;
    }
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    if (!parsed.machines) parsed.machines = {};
    if (!Array.isArray(parsed.licenses)) parsed.licenses = defaultDB().licenses;
    if (!Array.isArray(parsed.operators)) parsed.operators = defaultDB().operators;
    if (!Array.isArray(parsed.payments)) parsed.payments = [];
    if (!Array.isArray(parsed.vouchers)) parsed.vouchers = [];
    return parsed;
  } catch (e) {
    return defaultDB();
  }
}

function saveDB(db) {
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); } catch (e) {}
}

function readOtaList() {
  try { return JSON.parse(fs.readFileSync(OTA_FILE, 'utf8')); } catch (e) { return []; }
}

function writeOtaList(list) {
  try { fs.writeFileSync(OTA_FILE, JSON.stringify(list, null, 2)); } catch (e) {}
}

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,x-master-key'
  });
  res.end(JSON.stringify(obj));
}

function parseBody(req, maxBytes = 80 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > maxBytes) {
        req.destroy();
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (e) { resolve({}); }
    });
    req.on('error', reject);
  });
}

const HTML_APP = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>KiFi System - Master Cloud Fleet & License Server</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;font-family:'Segoe UI',system-ui,sans-serif}
  body{background:#0b0f17;color:#f8fafc;display:flex;min-height:100vh}
  .sidebar{width:255px;background:#111827;border-right:1px solid #1f2937;display:flex;flex-direction:column;justify-content:space-between;padding:18px 14px;flex-shrink:0}
  .brand{display:flex;align-items:center;gap:10px;font-size:20px;font-weight:800;margin-bottom:16px}
  .brand-badge{background:#ea580c;color:#fff;padding:3px 8px;border-radius:6px;font-size:15px}
  .rad-box{background:#1e293b;border:1px solid #334155;border-radius:10px;padding:10px 12px;display:flex;align-items:center;justify-content:space-between;margin-bottom:18px}
  .rad-label{font-size:10px;color:#94a3b8;text-transform:uppercase;letter-spacing:.5px}
  .rad-val{font-size:13px;font-weight:700;color:#facc15;margin-top:2px}
  .btn-copy{background:#eab308;color:#000;border:none;border-radius:6px;padding:5px 10px;font-size:11px;font-weight:700;cursor:pointer}
  .nav-list{display:flex;flex-direction:column;gap:6px}
  .nav-btn{width:100%;text-align:left;background:transparent;border:none;color:#cbd5e1;padding:11px 12px;border-radius:8px;font-size:13.5px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:10px;transition:.15s}
  .nav-btn:hover{background:#1e293b;color:#fff}
  .nav-btn.active{background:rgba(234,179,8,.16);color:#facc15;border:1px solid rgba(234,179,8,.35)}
  .side-foot{border-top:1px solid #1f2937;padding-top:12px}
  .user-tag{font-size:11.5px;color:#94a3b8;margin-bottom:10px;text-align:center}
  .btn-logout{width:100%;background:#dc2626;color:#fff;border:none;border-radius:8px;padding:9px;font-weight:700;cursor:pointer}
  .main{flex:1;padding:28px 32px;overflow-y:auto}
  .page-title{font-size:26px;font-weight:800;margin-bottom:20px}
  .kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin-bottom:22px}
  .card{background:#111827;border:1px solid #1f2937;border-radius:14px;padding:20px;margin-bottom:20px}
  .kpi-label{font-size:12.5px;color:#94a3b8;margin-bottom:8px}
  .kpi-val{font-size:28px;font-weight:800}
  .kpi-sub{font-size:12px;color:#64748b;margin-top:6px}
  h3{font-size:16px;font-weight:700;margin-bottom:14px;color:#f1f5f9}
  .form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;margin-bottom:14px}
  label{display:block;font-size:12px;color:#94a3b8;margin-bottom:6px}
  input,select{width:100%;padding:10px 12px;border-radius:8px;background:#0b0f17;border:1px solid #334155;color:#fff;font-size:13px}
  .btn{padding:10px 16px;border-radius:8px;border:none;font-weight:700;font-size:13px;cursor:pointer}
  .btn-green{background:#22c55e;color:#000}
  .btn-gold{background:#eab308;color:#000}
  .btn-red{background:#ef4444;color:#fff;padding:5px 10px;font-size:11.5px}
  .btn-blue{background:#0284c7;color:#fff;padding:5px 10px;font-size:11.5px}
  .filter-bar{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px}
  .f-pill{padding:6px 12px;border-radius:6px;border:1px solid #334155;background:#1e293b;color:#fff;font-size:12px;font-weight:600;cursor:pointer}
  .f-pill.active{background:#eab308;color:#000;border-color:#eab308}
  table{width:100%;border-collapse:collapse;font-size:13px}
  th{text-align:left;padding:10px 8px;color:#94a3b8;border-bottom:1px solid #1f2937;font-weight:600}
  td{padding:11px 8px;border-bottom:1px solid #1e293b;vertical-align:middle}
  .badge{display:inline-block;padding:2px 8px;border-radius:5px;font-size:11px;font-weight:700}
  .b-blue{background:#1e293b;border:1px solid #38bdf8;color:#38bdf8}
  .b-green{background:rgba(34,197,94,.15);color:#4ade80;border:1px solid #22c55e}
  .b-red{background:rgba(239,68,68,.15);color:#f87171;border:1px solid #ef4444}
  .tab-pane{display:none}
  .tab-pane.active{display:block}
  #loginGate{position:fixed;inset:0;background:#0b0f17;display:flex;align-items:center;justify-content:center;z-index:999}
  .login-box{background:#111827;border:1px solid #1f2937;border-radius:16px;padding:28px;width:100%;max-width:380px}
</style>
</head>
<body>

<div id="loginGate" style="display:none">
  <div class="login-box">
    <div class="brand"><span class="brand-badge">KiFi</span> System Cloud</div>
    <p style="color:#94a3b8;font-size:13px;margin-bottom:16px">Master Fleet & 1:1 License Management</p>
    <div style="margin-bottom:12px"><label>Master Gmail</label><input id="loginEmail" value="restybriola@gmail.com"></div>
    <div style="margin-bottom:16px"><label>Password</label><input id="loginPass" type="password" placeholder="Enter password"></div>
    <button class="btn btn-gold" style="width:100%" onclick="doLogin()">Sign In to Master Cloud</button>
    <p id="loginErr" style="color:#f87171;font-size:12px;margin-top:10px"></p>
  </div>
</div>

<aside class="sidebar">
  <div>
    <div class="brand"><span class="brand-badge">KiFi</span> System</div>
    <div class="rad-box">
      <div><div class="rad-label">Your RADIUS ID</div><div class="rad-val" id="sideRadId">RAD-MASTER01</div></div>
      <button class="btn-copy" onclick="navigator.clipboard.writeText(document.getElementById('sideRadId').textContent)">Copy</button>
    </div>
    <div class="nav-list">
      <button class="nav-btn active" data-tab="dashboard" onclick="switchTab('dashboard',this)">📊 Dashboard</button>
      <button class="nav-btn" data-tab="machines" onclick="switchTab('machines',this)">🖥️ Machines</button>
      <button class="nav-btn" data-tab="licenses" onclick="switchTab('licenses',this)">🔑 Licenses (1:1 Lock)</button>
      <button class="nav-btn" data-tab="payments" onclick="switchTab('payments',this)">💳 Payments & MariBank</button>
      <button class="nav-btn" data-tab="operators" onclick="switchTab('operators',this)">👥 Operators & RADIUS IDs</button>
      <button class="nav-btn" data-tab="ota" onclick="switchTab('ota',this)">🚀 OTA Updates</button>
      <button class="nav-btn" data-tab="vouchers" onclick="switchTab('vouchers',this)">🎟️ Fleet Vouchers</button>
      <button class="nav-btn" data-tab="account" onclick="switchTab('account',this)">⚙️ Account & Security</button>
    </div>
  </div>
  <div class="side-foot">
    <div class="user-tag" id="sideEmail">👑 Master: restybriola@gmail.com</div>
    <button class="btn-logout" onclick="doLogout()">Logout</button>
  </div>
</aside>

<main class="main">
  <!-- 1. DASHBOARD -->
  <section id="pane-dashboard" class="tab-pane active">
    <div class="page-title">Dashboard</div>
    <div class="kpi-grid">
      <div class="card"><div class="kpi-label">My Bound Machines</div><div class="kpi-val" id="kpiMachines">0</div><div class="kpi-sub" id="kpiOnlineSub">0 Online • 0 Offline</div></div>
      <div class="card"><div class="kpi-label">My Active / Available Licenses</div><div class="kpi-val" style="color:#22c55e" id="kpiLicenses">0</div></div>
      <div class="card"><div class="kpi-label">Today Sales</div><div class="kpi-val" style="color:#facc15" id="kpiSales">₱0.00</div></div>
    </div>
    <div class="card">
      <h3>Live Bound Machine Fleet</h3>
      <div style="overflow-x:auto">
        <table>
          <thead><tr><th>Machine / IP</th><th>RADIUS ID</th><th>License Key</th><th>Status</th><th>Today Sales</th></tr></thead>
          <tbody id="tbDashboardFleet"><tr><td colspan="5" style="text-align:center;color:#64748b">No machines connected yet</td></tr></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- 2. MACHINES -->
  <section id="pane-machines" class="tab-pane">
    <div class="page-title">Connected Vendo Machines</div>
    <div class="card">
      <div style="overflow-x:auto">
        <table>
          <thead><tr><th>Machine Name / IP</th><th>Hardware ID (HWID)</th><th>License Key</th><th>Status</th><th>Today Sales</th><th>Actions</th></tr></thead>
          <tbody id="tbMachines"><tr><td colspan="6" style="text-align:center;color:#64748b">No machines connected yet</td></tr></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- 3. LICENSES -->
  <section id="pane-licenses" class="tab-pane">
    <div class="page-title">Licenses (1:1 Hardware Lock)</div>
    <div class="card">
      <h3>Generate New 1:1 License Key</h3>
      <div class="form-grid">
        <div><label>Operator / Buyer Name</label><input id="licOwnerInp" placeholder="e.g. Juan Dela Cruz Vendo"></div>
        <div><label>RADIUS ID</label><input id="licRadInp" value="RAD-MASTER01"></div>
      </div>
      <button class="btn btn-gold" onclick="createLicense()">+ Generate 1:1 License Key</button>
    </div>
    <div class="card">
      <h3>Issued License Keys</h3>
      <div style="overflow-x:auto">
        <table>
          <thead><tr><th>License Key</th><th>Owner</th><th>Bound HWID</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody id="tbLicenses"></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- 4. PAYMENTS -->
  <section id="pane-payments" class="tab-pane">
    <div class="page-title">Payments & MariBank Auto-Settlement</div>
    <div class="card">
      <div style="overflow-x:auto">
        <table>
          <thead><tr><th>Reference ID</th><th>Machine</th><th>Amount</th><th>Method</th><th>Date</th></tr></thead>
          <tbody id="tbPayments"><tr><td colspan="5" style="text-align:center;color:#64748b">No e-wallet transactions yet</td></tr></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- 5. OPERATORS -->
  <section id="pane-operators" class="tab-pane">
    <div class="page-title">Registered Operators & RADIUS IDs</div>
    <div class="card">
      <div style="overflow-x:auto">
        <table>
          <thead><tr><th>Operator Gmail</th><th>RADIUS ID</th><th>Role</th><th>Owned Licenses</th></tr></thead>
          <tbody id="tbOperators"></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- 6. OTA UPDATES -->
  <section id="pane-ota" class="tab-pane">
    <div class="page-title">OTA Firmware & .IMG Archive</div>
    <div class="card">
      <h3>Publish New System Update</h3>
      <div class="form-grid">
        <div>
          <label>Target Board</label>
          <select id="otaBoard">
            <option value="Orange Pi">Orange Pi (H3 / Allwinner)</option>
            <option value="Raspberry Pi">Raspberry Pi (RPi 3/4/5)</option>
            <option value="Mini PC (x86_64)">Mini PC / PC (x86_64)</option>
            <option value="ESP8266 / ESP32 Sub-Vendo">ESP8266 / ESP32 Sub-Vendo</option>
            <option value="Universal (All Boards)">Universal (All Boards)</option>
          </select>
        </div>
        <div><label>Release Notes</label><input id="otaNotes" placeholder="e.g. USB-to-LAN Auto-DHCP + CAKE Gaming QoS"></div>
        <div><label>Version Tag</label><input id="otaVersion" placeholder="e.g. v1.0.0.0"></div>
        <div><label>Option A: Upload OTA File (.img / .tar.gz / .zip)</label><input type="file" id="otaFile"></div>
        <div style="grid-column:1/-1"><label>Option B: Or Direct .IMG Download URL (For large SD images)</label><input id="otaUrl" placeholder="https://github.com..."></div>
      </div>
      <button class="btn btn-green" id="btnPubOta" onclick="publishOta()">Publish OTA Update</button>
      <span id="otaMsg" style="margin-left:12px;font-size:12.5px;color:#facc15"></span>
    </div>

    <div class="card">
      <h3>Published OTA Versions</h3>
      <div class="filter-bar">
        <button class="f-pill active" onclick="setOtaFilter('ALL',this)">All Boards</button>
        <button class="f-pill" onclick="setOtaFilter('Orange Pi',this)">Orange Pi</button>
        <button class="f-pill" onclick="setOtaFilter('Raspberry Pi',this)">Raspberry Pi</button>
        <button class="f-pill" onclick="setOtaFilter('Mini PC (x86_64)',this)">Mini PC (x86_64)</button>
        <button class="f-pill" onclick="setOtaFilter('ESP8266 / ESP32 Sub-Vendo',this)">ESP8266 / ESP32 Sub-Vendo</button>
      </div>
      <div style="overflow-x:auto">
        <table>
          <thead><tr><th>Version</th><th>Notes</th><th>File / Source</th><th>Date</th><th>Actions</th></tr></thead>
          <tbody id="tbOta"><tr><td colspan="5" style="text-align:center;color:#64748b">No OTA updates published yet</td></tr></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- 7. FLEET VOUCHERS -->
  <section id="pane-vouchers" class="tab-pane">
    <div class="page-title">Fleet Vouchers (Multi-Machine Sync)</div>
    <div class="card">
      <div class="form-grid">
        <div><label>Minutes</label><input id="vMin" type="number" value="60"></div>
        <div><label>Quantity</label><input id="vQty" type="number" value="5"></div>
      </div>
      <button class="btn btn-gold" onclick="genVouchers()">+ Generate Fleet Vouchers</button>
    </div>
    <div class="card">
      <table>
        <thead><tr><th>Voucher Code</th><th>Minutes</th><th>RADIUS ID</th><th>Status</th></tr></thead>
        <tbody id="tbVouchers"></tbody>
      </table>
    </div>
  </section>

  <!-- 8. ACCOUNT & SECURITY -->
  <section id="pane-account" class="tab-pane">
    <div class="page-title">Account & Security</div>
    <div class="card" style="max-width:480px">
      <p style="font-size:13px;color:#94a3b8;margin-bottom:14px">Master Account: <b style="color:#fff">restybriola@gmail.com</b> • RADIUS ID: <b style="color:#facc15">RAD-MASTER01</b></p>
      <div style="margin-bottom:12px"><label>New Password</label><input id="accNewPass" type="password" placeholder="Enter new password"></div>
      <button class="btn btn-green" onclick="updatePass()">Save New Password</button>
      <span id="accMsg" style="margin-left:10px;font-size:12px;color:#4ade80"></span>
    </div>
  </section>
</main>

<script>
  let otaBoardFilter = 'ALL';
  let cachedOta = [];

  function switchTab(name, btn) {
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    const pane = document.getElementById('pane-' + name);
    if (pane) pane.classList.add('active');
    if (btn) btn.classList.add('active');
    if (name === 'ota') loadOta();
  }

  function setOtaFilter(board, btn) {
    otaBoardFilter = board;
    document.querySelectorAll('.f-pill').forEach(p => p.classList.remove('active'));
    if (btn) btn.classList.add('active');
    renderOtaTable();
  }

  function renderOtaTable() {
    const tb = document.getElementById('tbOta');
    if (!tb) return;
    const list = cachedOta.filter(x => otaBoardFilter === 'ALL' || (x.board || 'Orange Pi') === otaBoardFilter);
    if (list.length === 0) {
      tb.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#64748b">No OTA updates published for this board yet</td></tr>';
      return;
    }
    tb.innerHTML = list.map(x =>
      '<tr>' +
        '<td><span class="badge b-blue" style="margin-right:6px">' + (x.board || 'Orange Pi') + '</span><b>' + (x.version || '') + '</b></td>' +
        '<td>' + (x.notes || '-') + '</td>' +
        '<td><a href="' + (x.downloadUrl || '#') + '" target="_blank" style="color:#4ade80;text-decoration:underline">' + (x.fileName || 'Download') + '</a></td>' +
        '<td style="font-size:12px;color:#94a3b8">' + (x.date || '') + '</td>' +
        '<td><button class="btn btn-red" data-del-ota="' + x.id + '">Delete</button></td>' +
      '</tr>'
    ).join('');
  }

  async function loadOta() {
    try {
      const r = await fetch('/api/master/ota?t=' + Date.now());
      const d = await r.json();
      if (Array.isArray(d.releases)) {
        cachedOta = d.releases;
        try { localStorage.setItem('kifi_ota_cache', JSON.stringify(cachedOta)); } catch (e) {}
      }
    } catch (e) {}
    if (cachedOta.length === 0) {
      try { cachedOta = JSON.parse(localStorage.getItem('kifi_ota_cache') || '[]'); } catch (e) {}
    }
    renderOtaTable();
  }

  async function publishOta() {
    const board = document.getElementById('otaBoard').value;
    const version = document.getElementById('otaVersion').value.trim();
    const notes = document.getElementById('otaNotes').value.trim();
    const fileInp = document.getElementById('otaFile');
    const urlVal = document.getElementById('otaUrl').value.trim();
    const msg = document.getElementById('otaMsg');
    const btn = document.getElementById('btnPubOta');

    if (!version) { alert('Please enter a Version Tag (e.g., v1.0.0.0)'); return; }
    if ((!fileInp.files || !fileInp.files[0]) && !urlVal) {
      alert('Please choose a file in Option A or paste a URL in Option B.');
      return;
    }

    btn.disabled = true;
    msg.textContent = '⏳ Publishing OTA update...';
    try {
      let fileName = '';
      let fileBase64 = '';
      if (fileInp.files && fileInp.files[0]) {
        const f = fileInp.files[0];
        fileName = f.name;
        fileBase64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
          reader.onerror = reject;
          reader.readAsDataURL(f);
        });
      }
      const r = await fetch('/api/master/ota', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ board, version, notes, fileName, fileBase64, downloadUrl: urlVal })
      });
      const d = await r.json();
      if (d.ok) {
        cachedOta = d.releases || cachedOta;
        try { localStorage.setItem('kifi_ota_cache', JSON.stringify(cachedOta)); } catch (e) {}
        msg.textContent = '✅ Published ' + version + ' (' + board + ')!';
        document.getElementById('otaVersion').value = '';
        document.getElementById('otaNotes').value = '';
        fileInp.value = '';
        document.getElementById('otaUrl').value = '';
        renderOtaTable();
      } else {
        msg.textContent = '❌ ' + (d.error || 'Publish failed');
      }
    } catch (e) {
      msg.textContent = '❌ ' + e.message;
    } finally {
      btn.disabled = false;
    }
  }

  async function delOta(id) {
    if (!confirm('Delete this OTA version?')) return;
    const r = await fetch('/api/master/ota/' + encodeURIComponent(id), { method: 'DELETE' });
    const d = await r.json();
    if (d.ok) {
      cachedOta = d.releases || [];
      try { localStorage.setItem('kifi_ota_cache', JSON.stringify(cachedOta)); } catch (e) {}
      renderOtaTable();
    }
  }

  async function createLicense() {
    const owner = document.getElementById('licOwnerInp').value.trim() || 'Vendo Unit';
    const radiusId = document.getElementById('licRadInp').value.trim() || 'RAD-MASTER01';
    const r = await fetch('/api/master/licenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ owner, radiusId })
    });
    if (r.ok) {
      document.getElementById('licOwnerInp').value = '';
      
  document.addEventListener('click', function(e) {
    const delBtn = e.target.closest('[data-del-ota]');
    if (delBtn) { delOta(delBtn.getAttribute('data-del-ota')); return; }
    const rstBtn = e.target.closest('[data-reset-hwid]');
    if (rstBtn) { resetHwid(rstBtn.getAttribute('data-reset-hwid')); return; }
  });

  loadState();
    }
  }

  async function resetHwid(key) {
    if (!confirm('Unbind hardware lock for ' + key + '?')) return;
    await fetch('/api/master/licenses/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key })
    });
    loadState();
  }

  async function genVouchers() {
    const minutes = Number(document.getElementById('vMin').value || 60);
    const qty = Number(document.getElementById('vQty').value || 5);
    await fetch('/api/master/vouchers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ minutes, qty })
    });
    loadState();
  }

  async function updatePass() {
    const pass = document.getElementById('accNewPass').value.trim();
    if (!pass) return;
    await fetch('/api/master/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pass })
    });
    document.getElementById('accNewPass').value = '';
    document.getElementById('accMsg').textContent = '✅ Password updated!';
  }

  async function doLogin() {
    const email = document.getElementById('loginEmail').value.trim();
    const pass = document.getElementById('loginPass').value;
    const r = await fetch('/api/master/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, pass })
    });
    const d = await r.json();
    if (d.ok) {
      localStorage.setItem('kifi_auth', '1');
      document.getElementById('loginGate').style.display = 'none';
      loadState();
    } else {
      document.getElementById('loginErr').textContent = d.error || 'Invalid credentials';
    }
  }

  function doLogout() {
    localStorage.removeItem('kifi_auth');
    document.getElementById('loginGate').style.display = 'flex';
  }

  async function loadState() {
    try {
      const r = await fetch('/api/master/state?t=' + Date.now());
      const d = await r.json();
      const machines = Object.values(d.machines || {});
      const now = Date.now();
      let onlineCount = 0;
      let totalSales = 0;

      machines.forEach(m => {
        m.isOnline = (now - (m.lastSeen || 0)) < 45000;
        if (m.isOnline) onlineCount++;
        totalSales += Number(m.todaySales || 0);
      });

      document.getElementById('kpiMachines').textContent = machines.length;
      document.getElementById('kpiOnlineSub').textContent = onlineCount + ' Online • ' + (machines.length - onlineCount) + ' Offline';
      document.getElementById('kpiLicenses').textContent = (d.licenses || []).filter(l => l.status === 'active').length;
      document.getElementById('kpiSales').textContent = '₱' + totalSales.toFixed(2);

      const tbFleet = document.getElementById('tbDashboardFleet');
      const tbMach = document.getElementById('tbMachines');
      if (machines.length === 0) {
        tbFleet.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#64748b">No machines connected yet</td></tr>';
        tbMach.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#64748b">No machines connected yet</td></tr>';
      } else {
        tbFleet.innerHTML = machines.map(m =>
          '<tr>' +
            '<td><b>' + (m.name || m.id) + '</b><br><span style="font-size:11px;color:#94a3b8">' + (m.ip || '') + '</span></td>' +
            '<td>' + (m.radiusId || 'RAD-MASTER01') + '</td>' +
            '<td style="color:#facc15">' + (m.licenseKey || '-') + '</td>' +
            '<td>' + (m.isOnline ? '<span class="badge b-green">● Online</span>' : '<span class="badge b-red">● Offline</span>') + '</td>' +
            '<td>₱' + Number(m.todaySales || 0).toFixed(2) + '</td>' +
          '</tr>'
        ).join('');
        tbMach.innerHTML = machines.map(m =>
          '<tr>' +
            '<td><b>' + (m.name || m.id) + '</b><br><span style="font-size:11px;color:#94a3b8">' + (m.ip || '') + '</span></td>' +
            '<td style="font-size:12px;color:#94a3b8">' + (m.hwid || '-') + '</td>' +
            '<td style="color:#facc15">' + (m.licenseKey || '-') + '</td>' +
            '<td>' + (m.isOnline ? '<span class="badge b-green">● Online</span>' : '<span class="badge b-red">● Offline</span>') + '</td>' +
            '<td>₱' + Number(m.todaySales || 0).toFixed(2) + '</td>' +
            '<td>-</td>' +
          '</tr>'
        ).join('');
      }

      document.getElementById('tbLicenses').innerHTML = (d.licenses || []).map(l =>
        '<tr>' +
          '<td style="color:#facc15"><b>' + l.key + '</b></td>' +
          '<td>' + (l.owner || '-') + '</td>' +
          '<td style="font-size:12px;color:#94a3b8">' + (l.hwid || 'Unbound (Ready)') + '</td>' +
          '<td><span class="badge ' + (l.status === 'active' ? 'b-green' : 'b-red') + '">' + l.status + '</span></td>' +
          '<td><button class="btn btn-blue" data-reset-hwid="' + l.key + '">Reset HWID</button></td>' +
        '</tr>'
      ).join('');

      document.getElementById('tbOperators').innerHTML = (d.operators || []).map(o =>
        '<tr>' +
          '<td>' + o.email + '</td>' +
          '<td style="color:#facc15"><b>' + o.radiusId + '</b></td>' +
          '<td>' + o.role + '</td>' +
          '<td>' + (d.licenses || []).filter(l => l.radiusId === o.radiusId).length + '</td>' +
        '</tr>'
      ).join('');

      document.getElementById('tbVouchers').innerHTML = (d.vouchers || []).map(v =>
        '<tr>' +
          '<td style="color:#facc15"><b>' + v.code + '</b></td>' +
          '<td>' + v.minutes + ' mins</td>' +
          '<td>' + v.radiusId + '</td>' +
          '<td><span class="badge ' + (v.used ? 'b-red' : 'b-green') + '">' + (v.used ? 'Used' : 'Available') + '</span></td>' +
        '</tr>'
      ).join('');
    } catch (e) {}
  }

  loadState();
  loadOta();
  setInterval(loadState, 4000);
</script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,x-master-key'
    });
    res.end();
    return;
  }

  // Serve UI
  if (req.method === 'GET' && urlPath === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(HTML_APP);
    return;
  }

  // Download OTA binary
  if (req.method === 'GET' && urlPath.startsWith('/ota_files/')) {
    const fname = path.basename(decodeURIComponent(urlPath));
    const fpath = path.join(OTA_DIR, fname);
    if (fs.existsSync(fpath)) {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="' + fname + '"'
      });
      fs.createReadStream(fpath).pipe(res);
      return;
    }
    res.writeHead(404);
    res.end('File not found');
    return;
  }

  // Master Auth
  if (req.method === 'POST' && urlPath === '/api/master/login') {
    const body = await parseBody(req);
    const db = loadDB();
    if (body.email === db.masterEmail && body.pass === db.masterPass) {
      sendJson(res, 200, { ok: true });
    } else {
      sendJson(res, 401, { ok: false, error: 'Invalid email or password' });
    }
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/master/password') {
    const body = await parseBody(req);
    const db = loadDB();
    if (body.pass) { db.masterPass = String(body.pass); saveDB(db); }
    sendJson(res, 200, { ok: true });
    return;
  }

  // Master State
  if (req.method === 'GET' && urlPath === '/api/master/state') {
    sendJson(res, 200, loadDB());
    return;
  }

  // Licenses Management
  if (req.method === 'POST' && urlPath === '/api/master/licenses') {
    const body = await parseBody(req);
    const db = loadDB();
    const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
    const key = 'KIFI-2026-' + rand;
    db.licenses.unshift({
      key,
      owner: String(body.owner || 'Vendo Unit'),
      radiusId: String(body.radiusId || 'RAD-MASTER01'),
      hwid: '',
      status: 'active',
      createdAt: new Date().toISOString().slice(0, 10)
    });
    saveDB(db);
    sendJson(res, 200, { ok: true, key });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/master/licenses/reset') {
    const body = await parseBody(req);
    const db = loadDB();
    const lic = db.licenses.find(l => l.key === body.key);
    if (lic) { lic.hwid = ''; saveDB(db); }
    sendJson(res, 200, { ok: true });
    return;
  }

  // Fleet Vouchers
  if (req.method === 'POST' && urlPath === '/api/master/vouchers') {
    const body = await parseBody(req);
    const db = loadDB();
    const qty = Math.min(50, Math.max(1, Number(body.qty || 5)));
    const minutes = Math.max(1, Number(body.minutes || 60));
    for (let i = 0; i < qty; i++) {
      const code = 'KF-' + crypto.randomBytes(3).toString('hex').toUpperCase();
      db.vouchers.unshift({ code, minutes, radiusId: 'RAD-MASTER01', used: false });
    }
    saveDB(db);
    sendJson(res, 200, { ok: true });
    return;
  }

  // OTA Repository Endpoints
  if (req.method === 'GET' && urlPath === '/api/master/ota') {
    sendJson(res, 200, { ok: true, releases: readOtaList() });
    return;
  }

  if (req.method === 'GET' && (urlPath === '/api/ota/latest' || urlPath === '/api/device/ota')) {
    const list = readOtaList();
    const latest = list[0] || null;
    sendJson(res, 200, {
      ok: true,
      available: !!latest,
      release: latest,
      version: latest ? latest.version : '',
      downloadUrl: latest ? latest.downloadUrl : '',
      notes: latest ? latest.notes : ''
    });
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
        const proto = req.headers['x-forwarded-proto'] || 'https';
        const host = req.headers.host || 'kifisystem.onrender.com';
        downloadUrl = proto + '://' + host + '/ota_files/' + safeName;
      }

      const list = readOtaList();
      const item = {
        id: 'OTA-' + Date.now(),
        board,
        version,
        notes,
        fileName: fileName || downloadUrl,
        downloadUrl,
        date: new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' })
      };
      list.unshift(item);
      writeOtaList(list);
      sendJson(res, 200, { ok: true, release: item, releases: list });
    } catch (e) {
      sendJson(res, 200, { ok: false, error: e.message });
    }
    return;
  }

  if (req.method === 'DELETE' && urlPath.startsWith('/api/master/ota/')) {
    const delId = decodeURIComponent(urlPath.split('/').pop());
    const list = readOtaList().filter(x => x.id !== delId);
    writeOtaList(list);
    sendJson(res, 200, { ok: true, releases: list });
    return;
  }



  // === EXACT ORANGE PI V1 CLOUD ENDPOINTS (/api/v1/heartbeat & /api/v1/ota-latest) ===
  if (req.method === 'POST' && urlPath.startsWith('/api/v1/heartbeat')) {
    const data = await parseBody(req);
    const db = loadDB();
    const key = String(data.licenseKey || data.key || '').trim();
    const hwid = String(data.hwid || data.mac || data.serial || data.machineId || '').trim();
    const id = String(data.machineId || hwid || key || 'OPI-01');
    const lic = db.licenses.find(l => l.key === key && l.status === 'active');

    let valid = false;
    let errMsg = 'Invalid license key';
    if (lic) {
      if (!lic.hwid && hwid) {
        lic.hwid = hwid;
        valid = true;
      } else if (!lic.hwid || !hwid || lic.hwid.toLowerCase() === hwid.toLowerCase()) {
        valid = true;
      } else {
        valid = false;
        errMsg = 'License locked to another hardware unit';
      }
    }

    db.machines[id] = {
      id,
      name: String(data.name || data.hostname || 'Orange Pi One'),
      ip: String(data.ip || data.wanIp || req.headers['x-forwarded-for'] || ''),
      hwid: hwid || (lic ? lic.hwid : ''),
      radiusId: String(data.radiusId || (lic ? lic.radiusId : 'RAD-MASTER01')),
      licenseKey: key,
      todaySales: Number(data.todaySales || data.dailySales || 0),
      lastSeen: Date.now()
    };
    saveDB(db);

    sendJson(res, 200, {
      ok: true,
      valid: valid,
      licenseValid: valid,
      status: valid ? 'active' : 'invalid',
      error: valid ? '' : errMsg,
      radiusId: lic ? lic.radiusId : 'RAD-MASTER01',
      vouchers: db.vouchers || []
    });
    return;
  }

  if (req.method === 'GET' && urlPath.startsWith('/api/v1/ota-latest')) {
    const list = readOtaList();
    const latest = list[0] || null;
    sendJson(res, 200, {
      ok: true,
      available: !!latest,
      updateAvailable: !!latest,
      version: latest ? latest.version : '',
      downloadUrl: latest ? latest.downloadUrl : '',
      url: latest ? latest.downloadUrl : '',
      notes: latest ? latest.notes : '',
      release: latest
    });
    return;
  }

  // === UNIVERSAL DEVICE COMPATIBILITY ROUTES (HEARTBEAT, HWID BIND & OTA CHECK) ===
  if (req.method === 'POST' && (urlPath.includes('/telemetry') || urlPath.includes('/ping') || urlPath.includes('/report') || urlPath.includes('/cloud/sync') || urlPath.includes('/machine'))) {
    const data = await parseBody(req);
    const db = loadDB();
    const key = String(data.licenseKey || data.key || '').trim();
    const hwid = String(data.hwid || data.mac || data.serial || '').trim();
    const id = String(data.machineId || hwid || key || 'OPI-01');
    const lic = db.licenses.find(l => l.key === key && l.status === 'active');
    if (lic && !lic.hwid && hwid) { lic.hwid = hwid; }
    db.machines[id] = {
      id,
      name: String(data.name || data.hostname || 'Orange Pi One'),
      ip: String(data.ip || data.wanIp || req.headers['x-forwarded-for'] || ''),
      hwid: hwid || (lic ? lic.hwid : ''),
      radiusId: String(data.radiusId || (lic ? lic.radiusId : 'RAD-MASTER01')),
      licenseKey: key,
      todaySales: Number(data.todaySales || data.dailySales || 0),
      lastSeen: Date.now()
    };
    saveDB(db);
    sendJson(res, 200, { ok: true, valid: !!lic, status: lic ? 'active' : 'invalid', radiusId: lic ? lic.radiusId : 'RAD-MASTER01' });
    return;
  }

  if (req.method === 'GET' && urlPath.includes('ota') && !urlPath.startsWith('/api/master/ota') && !urlPath.startsWith('/ota_files/')) {
    const list = readOtaList();
    const latest = list[0] || null;
    sendJson(res, 200, {
      ok: true,
      available: !!latest,
      updateAvailable: !!latest,
      release: latest,
      version: latest ? latest.version : '',
      downloadUrl: latest ? latest.downloadUrl : '',
      url: latest ? latest.downloadUrl : '',
      notes: latest ? latest.notes : ''
    });
    return;
  }

  // Device Endpoints: 1:1 License Verify, Auto-License Recovery & Heartbeat
  if (req.method === 'POST' && urlPath === '/api/device/recover-license') {
    const data = await parseBody(req);
    const hwid = String(data.hwid || '').trim().toLowerCase();
    const mac = String(data.mac || '').trim().toLowerCase();
    const db = loadDB();
    const found = db.licenses.find(l => {
      if (!l || l.status !== 'active') return false;
      const b = String(l.hwid || '').trim().toLowerCase();
      return (hwid && b === hwid) || (mac && b && b.includes(mac));
    });
    if (found) {
      sendJson(res, 200, { ok: true, recovered: true, licenseKey: found.key, radiusId: found.radiusId });
    } else {
      sendJson(res, 200, { ok: false, recovered: false });
    }
    return;
  }

  if (req.method === 'POST' && (urlPath === '/api/device/verify' || urlPath === '/api/device/activate')) {
    const data = await parseBody(req);
    const key = String(data.licenseKey || data.key || '').trim();
    const hwid = String(data.hwid || data.mac || '').trim();
    const db = loadDB();
    const lic = db.licenses.find(l => l.key === key && l.status === 'active');
    if (!lic) {
      sendJson(res, 200, { ok: false, valid: false, error: 'Invalid or revoked license key' });
      return;
    }
    if (!lic.hwid && hwid) {
      lic.hwid = hwid;
      saveDB(db);
    } else if (lic.hwid && hwid && lic.hwid !== hwid) {
      sendJson(res, 200, { ok: false, valid: false, error: 'License locked to another hardware unit' });
      return;
    }
    sendJson(res, 200, { ok: true, valid: true, radiusId: lic.radiusId, owner: lic.owner });
    return;
  }

  if (req.method === 'POST' && (urlPath === '/api/device/heartbeat' || urlPath === '/api/device/sync')) {
    const data = await parseBody(req);
    const db = loadDB();
    const id = String(data.machineId || data.hwid || data.licenseKey || 'UNIT-01');
    db.machines[id] = {
      id,
      name: String(data.name || 'Orange Pi Vendo'),
      ip: String(data.ip || req.headers['x-forwarded-for'] || ''),
      hwid: String(data.hwid || ''),
      radiusId: String(data.radiusId || 'RAD-MASTER01'),
      licenseKey: String(data.licenseKey || ''),
      todaySales: Number(data.todaySales || 0),
      lastSeen: Date.now()
    };
    saveDB(db);
    sendJson(res, 200, { ok: true });
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Not found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('KiFi Cloud Server running cleanly on port ' + PORT);
});