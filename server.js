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
    pendingCmds: {},
    licenses: [
      { key: 'KIFI-2026-NMWMX4M', owner: 'Master Unit 1', radiusId: 'RAD-MASTER01', hwid: '', status: 'active', createdAt: '2026-07-01' },
      { key: 'KIFI-2026-PRO0002', owner: 'Spare Unit 2', radiusId: 'RAD-MASTER01', hwid: '', status: 'active', createdAt: '2026-07-01' }
    ],
    operators: [
      { email: MASTER_EMAIL, password: MASTER_PASS, radiusId: 'RAD-MASTER01', role: 'Master Admin' }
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
    const d = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    if (!d.machines) d.machines = {};
    if (!d.pendingCmds) d.pendingCmds = {};
    if (!Array.isArray(d.licenses)) d.licenses = defaultDB().licenses;
    if (!Array.isArray(d.operators)) d.operators = defaultDB().operators;
    if (!Array.isArray(d.payments)) d.payments = [];
    if (!Array.isArray(d.vouchers)) d.vouchers = [];
    return d;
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
      if (raw.length > maxBytes) { req.destroy(); reject(new Error('Payload too large')); }
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { resolve({}); }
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
  .form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;margin-bottom:14px}
  label{display:block;font-size:12px;color:#94a3b8;margin-bottom:6px}
  input,select{width:100%;padding:10px 12px;border-radius:8px;background:#0b0f17;border:1px solid #334155;color:#fff;font-size:13px}
  .btn{padding:10px 16px;border-radius:8px;border:none;font-weight:700;font-size:13px;cursor:pointer}
  .btn-sm{padding:5px 9px;border-radius:6px;border:none;font-weight:700;font-size:11px;cursor:pointer;margin-right:4px}
  .btn-green{background:#22c55e;color:#000}
  .btn-gold{background:#eab308;color:#000}
  .btn-red{background:#ef4444;color:#fff}
  .btn-blue{background:#0284c7;color:#fff}
  .btn-gray{background:#334155;color:#fff}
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
  .b-gold{background:rgba(234,179,8,.15);color:#facc15;border:1px solid #eab308}
  .tab-pane{display:none}
  .tab-pane.active{display:block}
  .modal-bg{position:fixed;inset:0;background:rgba(0,0,0,.78);display:none;align-items:center;justify-content:center;z-index:999;padding:16px}
  .modal-box{background:#111827;border:1px solid #334155;border-radius:14px;padding:24px;width:100%;max-width:440px}
</style>
</head>
<body>

<div id="loginModal" class="modal-bg">
  <div class="modal-box">
    <div class="brand"><span class="brand-badge">KiFi</span> System Cloud</div>
    <p style="color:#94a3b8;font-size:13px;margin-bottom:14px">Master Fleet & 1:1 License Portal</p>
    <div style="margin-bottom:10px"><label>Gmail Address</label><input id="authEmail" value="restybriola@gmail.com"></div>
    <div style="margin-bottom:14px"><label>Password</label><input id="authPass" type="password" placeholder="Enter password"></div>
    <button class="btn btn-gold" style="width:100%;margin-bottom:8px" data-action="login">SIGN IN</button>
    <div style="display:flex;gap:8px">
      <button class="btn btn-gray" style="flex:1" data-action="register">Create Account</button>
      <button class="btn btn-blue" style="flex:1" data-action="forgot">Forgot Password?</button>
    </div>
    <p id="authMsg" style="color:#facc15;font-size:12px;margin-top:10px"></p>
  </div>
</div>

<div id="transferModal" class="modal-bg">
  <div class="modal-box">
    <h3>Transfer License via RADIUS ID</h3>
    <p style="font-size:12px;color:#94a3b8;margin-bottom:12px">License Key: <b id="trKeyLabel" style="color:#facc15"></b></p>
    <div style="margin-bottom:10px"><label>Target Operator RADIUS ID</label><input id="trRadInp" placeholder="e.g. RAD-OP002"></div>
    <div style="margin-bottom:14px"><label>New Owner / Buyer Name</label><input id="trOwnerInp" placeholder="e.g. Buyer Name"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button class="btn btn-gray" data-action="close-transfer">Cancel</button>
      <button class="btn btn-gold" data-action="confirm-transfer">Confirm Transfer</button>
    </div>
  </div>
</div>

<aside class="sidebar">
  <div>
    <div class="brand"><span class="brand-badge">KiFi</span> System</div>
    <div class="rad-box">
      <div><div class="rad-label">Your RADIUS ID</div><div class="rad-val" id="sideRadId">RAD-MASTER01</div></div>
      <button class="btn-copy" data-action="copy-rad">Copy</button>
    </div>
    <div class="nav-list" id="navList">
      <button class="nav-btn active" data-tab="dashboard">📊 Dashboard</button>
      <button class="nav-btn" data-tab="machines">🖥️ Machines</button>
      <button class="nav-btn" data-tab="licenses">🔑 Licenses (1:1 Lock)</button>
      <button class="nav-btn" data-tab="payments">💳 Payments & MariBank</button>
      <button class="nav-btn" data-tab="operators">👥 Operators & RADIUS IDs</button>
      <button class="nav-btn" data-tab="ota">🚀 OTA Updates</button>
      <button class="nav-btn" data-tab="vouchers">🎟️ Fleet Vouchers</button>
      <button class="nav-btn" data-tab="account">⚙️ Account & Security</button>
    </div>
  </div>
  <div class="side-foot">
    <div class="user-tag" id="sideEmail">👑 Master: restybriola@gmail.com</div>
    <button class="btn-logout" data-action="logout">Logout</button>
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
          <thead><tr><th>Machine ID / IP</th><th>IP / HWID</th><th>License</th><th>Status</th><th>Sales</th><th>Actions</th></tr></thead>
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
      <button class="btn btn-gold" data-action="gen-license">+ Generate 1:1 License Key</button>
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
<div id="myRadiusId" style="color:#facc15;font-weight:900;font-family:monospace;font-size:13px;">RAD-000000</div></div>
    <button type="button" class="btn btn-gld" id="btnCopyRad" style="padding:4px 8px;font-size:10px;">Copy</button>
  </div>
  <button type="button" class="nav act" data-tab="dash"><span>📊 Dashboard</span></button>
  <button type="button" class="nav" data-tab="machines"><span>🖥️ Machines</span></button>
  <button type="button" class="nav" data-tab="licenses"><span>🔑 Licenses (1:1 Lock)</span></button>
  <button type="button" class="nav operator-only" data-tab="buy"><span>🛒 Buy License</span></button>
  <button type="button" class="nav master-only" data-tab="billing" style="display:none;"><span>💳 Payments &amp; MariBank</span><span id="pendBadge" style="display:none;background:#ef4444;color:#fff;font-size:11px;padding:2px 8px;border-radius:99px;font-weight:900;">0</span></button>
  <button type="button" class="nav master-only" data-tab="operators" style="display:none;"><span>👥 Operators &amp; RADIUS IDs</span></button>
  <button type="button" class="nav master-only" data-tab="ota" style="display:none;"><span>🚀 OTA Updates</span></button>
  <button type="button" class="nav master-only" data-tab="vouchers" style="display:none;"><span>🎟️ Fleet Vouchers</span></button>
  <button type="button" class="nav" data-tab="account"><span>⚙️ Account &amp; Security</span></button>
  <div style="margin-top:auto;padding-top:14px;border-top:1px solid rgba(255,255,255,.08);">
    <div id="loggedUserLbl" style="font-size:11px;color:#9ca3af;margin-bottom:8px;text-align:center;">Logged in</div>
    <button type="button" class="btn btn-red" id="btnCloudLogout" style="width:100%;">🚪 Logout</button>
  </div>
</aside>

<main class="main">
  <div id="masterPayBanner" style="display:none;background:linear-gradient(90deg,#422006,#181922);border:1px solid #facc15;border-radius:14px;padding:14px 18px;margin-bottom:16px;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
    <div><div style="color:#facc15;font-weight:900;font-size:14px;">🔔 New License Payment Request!</div><div id="masterPayText" style="font-size:12px;color:#e4e4e7;margin-top:2px;"></div></div>
    <div style="display:flex;gap:8px;"><button type="button" class="btn btn-grn" id="btnBannerApprove">✅ Confirm &amp; Issue License</button><button type="button" class="btn btn-blu" id="btnBannerView">View All</button></div>
  </div>
  <div id="dash" class="sec act">
    <h1 style="margin-bottom:14px;">Dashboard</h1>
    <div class="grid3">
      <div class="card"><div class="lbl">My Bound Machines</div><div class="val" id="mTot">0</div><div class="lbl" id="mSub" style="margin-top:4px;">0 Online • 0 Offline</div></div>
      <div class="card"><div class="lbl">My Active / Available Licenses</div><div class="val" style="color:#4ade80;" id="lTot">0</div></div>
      <div class="card"><div class="lbl">Today Sales</div><div class="val" style="color:#facc15;" id="sTot">₱0.00</div></div>
    </div>
    <div class="card">
      <h3 style="margin-bottom:10px;">Live Bound Machine Fleet</h3>
      <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr style="border-bottom:1px solid #334155;color:#94a3b8;text-align:left">
          <th style="padding:10px 8px">Machine / IP</th><th style="padding:10px 8px">RADIUS ID</th><th style="padding:10px 8px">License Key</th><th style="padding:10px 8px">Status</th><th style="padding:10px 8px">Today Sales</th>
        </tr></thead>
        <tbody id="fleetTableBody"></tbody>
      </table></div>
    </div>
  </div>

  <div id="tab-machines" class="tab-pane" style="display:none">
    <h2 style="margin-bottom:16px">Connected Vendo Machines</h2>
    <div class="card"><div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="border-bottom:1px solid #334155;color:#94a3b8;text-align:left">
        <th style="padding:10px 8px">Machine ID</th><th style="padding:10px 8px">IP / HWID</th><th style="padding:10px 8px">License</th><th style="padding:10px 8px">Status</th><th style="padding:10px 8px">Sales</th>
      </tr></thead>
      <tbody id="machinesTableBody"></tbody>
    </table></div></div>
  </div>

  <div id="tab-licenses" class="tab-pane" style="display:none">
    <h2 style="margin-bottom:16px">Licenses (1:1 Hardware Lock)</h2>
    <div class="card">
      <div style="display:flex;gap:10px;margin-bottom:14px;flex-wrap:wrap">
        <input id="newLicOwner" placeholder="Operator Name / Shop" style="padding:10px;border-radius:8px;background:#0f172a;border:1px solid #334155;color:#fff">
        <button type="button" id="btnGenLicense" onclick="if(typeof generateLicense==='function')generateLicense()" style="padding:10px 16px;border-radius:8px;background:#eab308;color:#000;font-weight:700;border:none;cursor:pointer">+ Generate 1:1 License Key</button>
      </div>
      <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr style="border-bottom:1px solid #334155;color:#94a3b8;text-align:left">
          <th style="padding:10px 8px">License Key</th><th style="padding:10px 8px">Owner</th><th style="padding:10px 8px">Bound HWID</th><th style="padding:10px 8px">Status</th><th style="padding:10px 8px">Actions</th>
        </tr></thead>
        <tbody id="licensesTableBody"></tbody>
      </table></div>
    </div>
  </div>

  <div id="tab-payments" class="tab-pane" style="display:none">
    <h2 style="margin-bottom:16px">Payments & MariBank Auto-Settlement</h2>
    <div class="card"><div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="border-bottom:1px solid #334155;color:#94a3b8;text-align:left">
        <th style="padding:10px 8px">Ref ID</th><th style="padding:10px 8px">Machine</th><th style="padding:10px 8px">Amount</th><th style="padding:10px 8px">Method</th><th style="padding:10px 8px">Date</th>
      </tr></thead>
      <tbody id="paymentsTableBody"></tbody>
    </table></div></div>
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
      <button class="btn btn-green" id="btnPubOta" data-action="publish-ota">Publish OTA Update</button>
      <span id="otaMsg" style="margin-left:12px;font-size:12.5px;color:#facc15"></span>
    </div>

    <div class="card">
      <h3>Published OTA Versions</h3>
      <div class="filter-bar" id="otaFilterBar">
        <button class="f-pill active" data-board="ALL">All Boards</button>
        <button class="f-pill" data-board="Orange Pi">Orange Pi</button>
        <button class="f-pill" data-board="Raspberry Pi">Raspberry Pi</button>
        <button class="f-pill" data-board="Mini PC (x86_64)">Mini PC (x86_64)</button>
        <button class="f-pill" data-board="ESP8266 / ESP32 Sub-Vendo">ESP8266 / ESP32 Sub-Vendo</button>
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
    <div class="page-title">Centralized Fleet Vouchers</div>
    <div class="card">
      <div class="form-grid">
        <div><label>Minutes</label><input id="vMin" type="number" value="60"></div>
        <div><label>Quantity</label><input id="vQty" type="number" value="5"></div>
      </div>
      <button class="btn btn-gold" data-action="gen-vouchers">Create Fleet Vouchers</button>
    </div>
    <div class="card">
      <table>
        <thead><tr><th>Voucher Code</th><th>Minutes</th><th>RADIUS ID</th><th>Status</th><th>Actions</th></tr></thead>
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
      <button class="btn btn-green" data-action="update-pass">Update Password</button>
      <span id="accMsg" style="margin-left:10px;font-size:12px;color:#4ade80"></span>
    </div>
  </section>
</main>

<script>
  let otaBoardFilter = "ALL";
  let cachedOta = [];
  let transferTargetKey = "";

  function openTab(name) {
    document.querySelectorAll(".tab-pane").forEach(p => p.classList.remove("active"));
    document.querySelectorAll(".nav-btn").forEach(b => {
      b.classList.toggle("active", b.getAttribute("data-tab") === name);
    });
    const pane = document.getElementById("pane-" + name);
    if (pane) pane.classList.add("active");
    if (name === "ota") loadOta();
  }

  function renderOtaTable() {
    const tb = document.getElementById("tbOta");
    if (!tb) return;
    const list = cachedOta.filter(x => otaBoardFilter === "ALL" || (x.board || "Orange Pi") === otaBoardFilter);
    if (list.length === 0) {
      tb.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#64748b">No OTA updates published for this board yet</td></tr>';
      return;
    }
    tb.innerHTML = list.map(x =>
      "<tr>" +
        '<td><span class="badge b-blue" style="margin-right:6px">' + (x.board || "Orange Pi") + "</span><b>" + (x.version || "") + "</b></td>" +
        "<td>" + (x.notes || "-") + "</td>" +
        '<td><a href="' + (x.downloadUrl || "#") + '" target="_blank" style="color:#4ade80;text-decoration:underline">' + (x.fileName || "Download") + "</a></td>" +
        '<td style="font-size:12px;color:#94a3b8">' + (x.date || "") + "</td>" +
        '<td><button class="btn-sm btn-red" data-del-ota="' + x.id + '">Delete</button></td>' +
      "</tr>"
    ).join("");
  }

  async function loadOta() {
    try {
      const r = await fetch("/api/master/ota?t=" + Date.now());
      const d = await r.json();
      if (Array.isArray(d.releases)) {
        cachedOta = d.releases;
        try { localStorage.setItem("kifi_ota_cache", JSON.stringify(cachedOta)); } catch (e) {}
      }
    } catch (e) {}
    if (cachedOta.length === 0) {
      try { cachedOta = JSON.parse(localStorage.getItem("kifi_ota_cache") || "[]"); } catch (e) {}
    }
    renderOtaTable();
  }

  async function publishOta() {
    const board = document.getElementById("otaBoard").value;
    const version = document.getElementById("otaVersion").value.trim();
    const notes = document.getElementById("otaNotes").value.trim();
    const fileInp = document.getElementById("otaFile");
    const urlVal = document.getElementById("otaUrl").value.trim();
    const msg = document.getElementById("otaMsg");
    const btn = document.getElementById("btnPubOta");

    if (!version) { alert("Please enter a Version Tag (e.g., v1.0.0.0)"); return; }
    if ((!fileInp.files || !fileInp.files[0]) && !urlVal) {
      alert("Please choose a file in Option A or paste a URL in Option B.");
      return;
    }

    btn.disabled = true;
    msg.textContent = "⏳ Publishing OTA update...";
    try {
      let fileName = "";
      let fileBase64 = "";
      if (fileInp.files && fileInp.files[0]) {
        const f = fileInp.files[0];
        fileName = f.name;
        fileBase64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
          reader.onerror = reject;
          reader.readAsDataURL(f);
        });
      }
      const r = await fetch("/api/master/ota", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ board, version, notes, fileName, fileBase64, downloadUrl: urlVal })
      });
      const d = await r.json();
      if (d.ok) {
        cachedOta = d.releases || cachedOta;
        try { localStorage.setItem("kifi_ota_cache", JSON.stringify(cachedOta)); } catch (e) {}
        msg.textContent = "✅ Published " + version + " (" + board + ")!";
        document.getElementById("otaVersion").value = "";
        document.getElementById("otaNotes").value = "";
        fileInp.value = "";
        document.getElementById("otaUrl").value = "";
        renderOtaTable();
      } else {
        msg.textContent = "❌ " + (d.error || "Publish failed");
      }
    } catch (e) {
      msg.textContent = "❌ " + e.message;
    } finally {
      btn.disabled = false;
    }
  }

  async function loadState() {
    try {
      const r = await fetch("/api/cloud/state?t=" + Date.now());
      const d = await r.json();
      
      if (d.billing) {
        const elN = document.getElementById("mbAccName");
        const elA = document.getElementById("mbAccNum");
        const elK = document.getElementById("mbPmKey");
        if (elN && !elN.value && d.billing.mbName) elN.value = d.billing.mbName;
        if (elA && !elA.value && d.billing.mbNum) elA.value = d.billing.mbNum;
        if (elK && !elK.value && d.billing.pmKey) elK.value = d.billing.pmKey;
      }

      const machines = Object.values(d.machines || {});
      const now = Date.now();
      let onlineCount = 0;
      let totalSales = 0;

      machines.forEach(m => {
        m.isOnline = (now - (m.lastSeen || 0)) < 45000;
        if (m.isOnline) onlineCount++;
        totalSales += Number(m.todaySales || 0);
      });

      document.getElementById("kpiMachines").textContent = machines.length;
      document.getElementById("kpiOnlineSub").textContent = onlineCount + " Online • " + (machines.length - onlineCount) + " Offline";
      document.getElementById("kpiLicenses").textContent = (d.licenses || []).filter(l => l.status === "active").length;
      document.getElementById("kpiSales").textContent = "₱" + totalSales.toFixed(2);

      const tbFleet = document.getElementById("tbDashboardFleet");
      const tbMach = document.getElementById("tbMachines");
      if (machines.length === 0) {
        tbFleet.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#64748b">No machines connected yet</td></tr>';
        tbMach.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#64748b">No machines connected yet</td></tr>';
      } else {
        tbFleet.innerHTML = machines.map(m =>
          "<tr>" +
            "<td><b>" + (m.name || m.id) + '</b><br><span style="font-size:11px;color:#94a3b8">' + (m.ip || "") + "</span></td>" +
            "<td>" + (m.radiusId || "RAD-MASTER01") + "</td>" +
            '<td style="color:#facc15">' + (m.licenseKey || "-") + "</td>" +
            "<td>" + (m.isOnline ? '<span class="badge b-green">● Online</span>' : '<span class="badge b-red">● Offline</span>') + "</td>" +
            "<td>₱" + Number(m.todaySales || 0).toFixed(2) + "</td>" +
          "</tr>"
        ).join("");
        tbMach.innerHTML = machines.map(m =>
          "<tr>" +
            "<td><b>" + (m.name || m.id) + '</b><br><span style="font-size:11px;color:#94a3b8">' + (m.ip || "") + "</span></td>" +
            '<td style="font-size:12px;color:#94a3b8">' + (m.hwid || "-") + "</td>" +
            '<td style="color:#facc15">' + (m.licenseKey || "-") + "</td>" +
            "<td>" + (m.isOnline ? '<span class="badge b-green">● Online</span>' : '<span class="badge b-red">● Offline</span>') + "</td>" +
            "<td>₱" + Number(m.todaySales || 0).toFixed(2) + "</td>" +
            "<td>" +
              '<a href="/tunnel/' + encodeURIComponent(m.licenseKey || m.id) + '/admin" target="_blank" class="btn-sm btn-green" style="text-decoration:none;display:inline-block">Remote</a>' +
              '<button class="btn-sm btn-blue" data-push-ota="' + m.id + '">Push OTA</button>' +
              '<button class="btn-sm btn-gold" data-reset-admin="' + m.id + '">Reset Admin Pass</button>' +
              '<button class="btn-sm btn-gray" data-cmd-machine="' + m.id + '">Terminal</button>' +
            "</td>" +
          "</tr>"
        ).join("");
      }

      document.getElementById("tbLicenses").innerHTML = (d.licenses || []).map(l =>
        "<tr>" +
          '<td style="color:#facc15"><b>' + l.key + "</b></td>" +
          "<td>" + (l.owner || "-") + "</td>" +
          '<td style="font-size:12px;color:#94a3b8">' + (l.hwid || "Unbound (Ready)") + "</td>" +
          '<td><span class="badge ' + (l.status === "active" ? "b-green" : "b-red") + '">' + l.status + "</span></td>" +
          "<td>" +
            '<button class="btn-sm btn-blue" data-reissue-lic="' + l.key + '">Re-Issue</button>' +
            '<button class="btn-sm btn-gold" data-transfer-lic="' + l.key + '">Transfer</button>' +
            '<button class="btn-sm btn-gray" data-revoke-lic="' + l.key + '">Revoke</button>' +
            '<button class="btn-sm btn-red" data-del-lic="' + l.key + '">Del</button>' +
          "</td>" +
        "</tr>"
      ).join("");

      const tbPay = document.getElementById("tbPayments");
      if ((d.payments || []).length === 0) {
        tbPay.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#64748b">No payment orders yet</td></tr>';
      } else {
        tbPay.innerHTML = d.payments.map(p =>
          "<tr>" +
            "<td><b>" + p.id + "</b></td>" +
            "<td>" + (p.machine || "-") + "</td>" +
            '<td style="color:#4ade80">₱' + Number(p.amount || 0).toFixed(2) + "</td>" +
            "<td>" + (p.method || "MariBank") + "</td>" +
            '<td style="font-size:12px;color:#94a3b8">' + (p.date || "") + "</td>" +
            "<td>" + (p.status === "pending"
              ? '<button class="btn-sm btn-green" data-verify-pay="' + p.id + '">Verify Paid</button><button class="btn-sm btn-red" data-reject-pay="' + p.id + '">Reject</button>'
              : '<span class="badge b-green">' + (p.status || "Paid") + "</span>") + "</td>" +
          "</tr>"
        ).join("");
      }

      document.getElementById("tbOperators").innerHTML = (d.operators || []).map(o =>
        "<tr>" +
          "<td>" + o.email + "</td>" +
          '<td style="color:#facc15"><b>' + o.radiusId + "</b></td>" +
          "<td>" + o.role + "</td>" +
          "<td>" + (d.licenses || []).filter(l => l.radiusId === o.radiusId).length + "</td>" +
        "</tr>"
      ).join("");

      document.getElementById("tbVouchers").innerHTML = (d.vouchers || []).map(v =>
        "<tr>" +
          '<td style="color:#facc15"><b>' + v.code + "</b></td>" +
          "<td>" + v.minutes + " mins</td>" +
          "<td>" + v.radiusId + "</td>" +
          '<td><span class="badge ' + (v.used ? "b-red" : "b-green") + '">' + (v.used ? "Used" : "Available") + "</span></td>" +
          '<td><button class="btn-sm btn-red" data-del-vouch="' + v.code + '">Del</button></td>' +
        "</tr>"
      ).join("");
    } catch (e) {}
  }

  document.addEventListener("click", async function(e) {
    const nav = e.target.closest("[data-tab]");
    if (nav) { openTab(nav.getAttribute("data-tab")); return; }

    const pill = e.target.closest("[data-board]");
    if (pill) {
      otaBoardFilter = pill.getAttribute("data-board");
      document.querySelectorAll(".f-pill").forEach(p => p.classList.remove("active"));
      pill.classList.add("active");
      renderOtaTable();
      return;
    }

    const actBtn = e.target.closest("[data-action]");
    if (actBtn) {
      const act = actBtn.getAttribute("data-action");
      if (act === "copy-rad") {
        navigator.clipboard.writeText(document.getElementById("sideRadId").textContent);
        actBtn.textContent = "Copied!";
        setTimeout(() => actBtn.textContent = "Copy", 1200);
      } else if (act === "logout") {
        document.getElementById("loginModal").style.display = "flex";
      } else if (act === "login" || act === "register") {
        const email = document.getElementById("authEmail").value.trim();
        const pass = document.getElementById("authPass").value;
        const r = await fetch("/api/cloud/" + act, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, pass }) });
        const d = await r.json();
        if (d.ok) { document.getElementById("loginModal").style.display = "none"; loadState(); }
        else { document.getElementById("authMsg").textContent = d.error || "Failed"; }
      } else if (act === "forgot") {
        const email = document.getElementById("authEmail").value.trim();
        await fetch("/api/cloud/send-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
        document.getElementById("authMsg").textContent = "OTP sent to " + email;
      } else if (act === "gen-license") {
        const owner = document.getElementById("licOwnerInp").value.trim() || "Vendo Unit";
        const radiusId = document.getElementById("licRadInp").value.trim() || "RAD-MASTER01";
        await fetch("/api/cloud/license", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", owner, radiusId }) });
        document.getElementById("licOwnerInp").value = "";
        loadState();
      } else if (act === "close-transfer") {
        document.getElementById("transferModal").style.display = "none";
      } else if (act === "confirm-transfer") {
        const radiusId = document.getElementById("trRadInp").value.trim();
        const owner = document.getElementById("trOwnerInp").value.trim();
        if (transferTargetKey && radiusId) {
          await fetch("/api/cloud/license", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "transfer", key: transferTargetKey, radiusId, owner }) });
          document.getElementById("transferModal").style.display = "none";
          loadState();
        }
      } else if (act === "publish-ota") {
        publishOta();
      } else if (act === "gen-vouchers") {
        const minutes = Number(document.getElementById("vMin").value || 60);
        const qty = Number(document.getElementById("vQty").value || 5);
        await fetch("/api/cloud/vouchers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", minutes, qty }) });
        loadState();
      } else if (act === "save-maribank") {
        const mbName = document.getElementById("mbAccName").value.trim();
        const mbNum = document.getElementById("mbAccNum").value.trim();
        const pmKey = document.getElementById("mbPmKey").value.trim();
        await fetch("/api/cloud/billing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mbName, mbNum, pmKey }) });
        document.getElementById("mbMsg").textContent = "✅ MariBank & PayMongo billing settings saved!";
      } else if (act === "update-pass") {
        const pass = document.getElementById("accNewPass").value.trim();
        if (pass) {
          await fetch("/api/cloud/reset-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pass }) });
          document.getElementById("accNewPass").value = "";
          document.getElementById("accMsg").textContent = "✅ Password updated!";
        }
      }
      return;
    }

    const reissueKey = e.target.closest("[data-reissue-lic]");
    if (reissueKey) {
      const k = reissueKey.getAttribute("data-reissue-lic");
      await fetch("/api/cloud/license", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reissue", key: k }) });
      loadState(); return;
    }

    const trKey = e.target.closest("[data-transfer-lic]");
    if (trKey) {
      transferTargetKey = trKey.getAttribute("data-transfer-lic");
      document.getElementById("trKeyLabel").textContent = transferTargetKey;
      document.getElementById("transferModal").style.display = "flex";
      return;
    }

    const revKey = e.target.closest("[data-revoke-lic]");
    if (revKey) {
      const k = revKey.getAttribute("data-revoke-lic");
      await fetch("/api/cloud/license", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "revoke", key: k }) });
      loadState(); return;
    }

    const delKey = e.target.closest("[data-del-lic]");
    if (delKey) {
      const k = delKey.getAttribute("data-del-lic");
      if (confirm("Delete license " + k + "?")) {
        await fetch("/api/cloud/license", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete", key: k }) });
        loadState();
      }
      return;
    }

    const pushMach = e.target.closest("[data-push-ota]");
    if (pushMach) {
      const id = pushMach.getAttribute("data-push-ota");
      await fetch("/api/cloud/push-ota", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ machineId: id }) });
      alert("OTA update queued for " + id); return;
    }

    const rstMach = e.target.closest("[data-reset-admin]");
    if (rstMach) {
      const id = rstMach.getAttribute("data-reset-admin");
      await fetch("/api/cloud/reset-machine-admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ machineId: id }) });
      alert("Admin password reset queued for " + id); return;
    }

    const cmdMach = e.target.closest("[data-cmd-machine]");
    if (cmdMach) {
      const id = cmdMach.getAttribute("data-cmd-machine");
      const cmd = prompt("Enter shell command to run on " + id + ":");
      if (cmd) {
        await fetch("/api/cloud/cmd", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ machineId: id, cmd }) });
        alert("Command queued for " + id);
      }
      return;
    }

    const delOtaBtn = e.target.closest("[data-del-ota]");
    if (delOtaBtn) {
      const id = delOtaBtn.getAttribute("data-del-ota");
      if (confirm("Delete this OTA release?")) {
        const r = await fetch("/api/master/ota/" + encodeURIComponent(id), { method: "DELETE" });
        const d = await r.json();
        cachedOta = d.releases || [];
        try { localStorage.setItem("kifi_ota_cache", JSON.stringify(cachedOta)); } catch (err) {}
        renderOtaTable();
      }
      return;
    }

    const delVouch = e.target.closest("[data-del-vouch]");
    if (delVouch) {
      const code = delVouch.getAttribute("data-del-vouch");
      await fetch("/api/cloud/vouchers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete", code }) });
      loadState(); return;
    }
  });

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

  if (req.method === 'GET' && urlPath === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(HTML_APP);
    return;
  }

  if (req.method === 'GET' && urlPath.startsWith('/ota_files/')) {
    const fname = path.basename(decodeURIComponent(urlPath));
    const fpath = path.join(OTA_DIR, fname);
    if (fs.existsSync(fpath)) {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="' + fname + '"' });
      fs.createReadStream(fpath).pipe(res);
      return;
    }
    res.writeHead(404); res.end('File not found'); return;
  }

  if (req.method === 'GET' && (urlPath === '/api/cloud/state' || urlPath === '/api/master/state')) {
    sendJson(res, 200, loadDB());
    return;
  }

  if (req.method === 'POST' && (urlPath === '/api/cloud/login' || urlPath === '/api/master/login')) {
    const b = await parseBody(req);
    const db = loadDB();
    const op = db.operators.find(o => o.email === b.email && (o.password === b.pass || b.pass === db.masterPass));
    if (op || (b.email === db.masterEmail && b.pass === db.masterPass)) sendJson(res, 200, { ok: true });
    else sendJson(res, 401, { ok: false, error: 'Invalid credentials' });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/cloud/register') {
    const b = await parseBody(req);
    const db = loadDB();
    const rad = 'RAD-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    db.operators.push({ email: String(b.email || ''), password: String(b.pass || ''), radiusId: rad, role: 'Operator' });
    saveDB(db);
    sendJson(res, 200, { ok: true, radiusId: rad });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/cloud/send-otp') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && (urlPath === '/api/cloud/reset-password' || urlPath === '/api/master/password')) {
    const b = await parseBody(req);
    const db = loadDB();
    if (b.pass) { db.masterPass = String(b.pass); saveDB(db); }
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/cloud/license') {
    const b = await parseBody(req);
    const db = loadDB();
    if (b.action === 'create') {
      const key = 'KIFI-2026-' + crypto.randomBytes(4).toString('hex').toUpperCase();
      db.licenses.unshift({ key, owner: String(b.owner || 'Vendo Unit'), radiusId: String(b.radiusId || 'RAD-MASTER01'), hwid: '', status: 'active', createdAt: new Date().toISOString().slice(0, 10) });
    } else if (b.action === 'reissue') {
      const l = db.licenses.find(x => x.key === b.key);
      if (l) { l.hwid = ''; l.status = 'active'; }
    } else if (b.action === 'transfer') {
      const l = db.licenses.find(x => x.key === b.key);
      if (l) { l.radiusId = String(b.radiusId || l.radiusId); if (b.owner) l.owner = String(b.owner); }
    } else if (b.action === 'revoke') {
      const l = db.licenses.find(x => x.key === b.key);
      if (l) l.status = 'revoked';
    } else if (b.action === 'delete') {
      db.licenses = db.licenses.filter(x => x.key !== b.key);
    }
    saveDB(db);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/cloud/vouchers') {
    const b = await parseBody(req);
    const db = loadDB();
    if (b.action === 'delete') {
      db.vouchers = db.vouchers.filter(v => v.code !== b.code);
    } else {
      const qty = Math.min(50, Math.max(1, Number(b.qty || 5)));
      const minutes = Math.max(1, Number(b.minutes || 60));
      for (let i = 0; i < qty; i++) {
        db.vouchers.unshift({ code: 'KF-' + crypto.randomBytes(3).toString('hex').toUpperCase(), minutes, radiusId: 'RAD-MASTER01', used: false });
      }
    }
    saveDB(db);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && (urlPath === '/api/cloud/push-ota' || urlPath === '/api/cloud/reset-machine-admin' || urlPath === '/api/cloud/cmd')) {
    const b = await parseBody(req);
    const db = loadDB();
    const id = String(b.machineId || '');
    if (!db.pendingCmds[id]) db.pendingCmds[id] = [];
    db.pendingCmds[id].push({ type: urlPath.split('/').pop(), cmd: b.cmd || '', ts: Date.now() });
    saveDB(db);
    sendJson(res, 200, { ok: true });
    return;
  }

  ify_qr') apiPost('/api/cloud/verify-order', { orderId: key }

  if (req.method === 'POST' && urlPath === '/api/webhook/paymongo') {
    const b = await parseBody(req);
    const db = loadDB();
    db.payments.unshift({ id: 'PM-' + Date.now(), machine: 'Orange Pi One', amount: Number(b.amount || 0), method: 'MariBank / QRPh', status: 'Paid', date: new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) });
    saveDB(db);
    sendJson(res, 200, { ok: true });
    return;
  }

  // OTA Repository Endpoints
  if (req.method === 'GET' && urlPath === '/api/master/ota') {
    sendJson(res, 200, { ok: true, releases: readOtaList() });
    return;
  }

  if (req.method === 'GET' && (urlPath.startsWith('/api/v1/ota-latest') || urlPath === '/api/ota/latest' || urlPath === '/api/device/ota')) {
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
      const item = { id: 'OTA-' + Date.now(), board, version, notes, fileName: fileName || downloadUrl, downloadUrl, date: new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) };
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

  // Exact Orange Pi Heartbeat, 1:1 HWID Lock & Auto-License Recovery Endpoints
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
    if (found) sendJson(res, 200, { ok: true, recovered: true, licenseKey: found.key, radiusId: found.radiusId });
    else sendJson(res, 200, { ok: false, recovered: false });
    return;
  }

  if (req.method === 'POST' && (urlPath.startsWith('/api/v1/heartbeat') || urlPath === '/api/device/verify' || urlPath === '/api/device/heartbeat')) {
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

    const cmds = db.pendingCmds[id] || [];
    db.pendingCmds[id] = [];
    saveDB(db);

    sendJson(res, 200, {
      ok: true,
      valid: valid,
      licenseValid: valid,
      status: valid ? 'active' : 'invalid',
      error: valid ? '' : errMsg,
      radiusId: lic ? lic.radiusId : 'RAD-MASTER01',
      vouchers: db.vouchers || [],
      commands: cmds
    });
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Not found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('KiFi Cloud Server running cleanly on port ' + PORT);
});