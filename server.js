const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const otpStore = new Map();

const PORT = process.env.PORT || 3000;
const DB_FILE = './cloud_db.json';

let db = {
  users: {
    'restybriola@gmail.com': { username: 'restybriola@gmail.com', password: 'admin123', role: 'superadmin', radiusId: 'RAD-MASTER01', created: Date.now() }
  },
  licenses: {
    'KIFI-2026-UNLI001': { key: 'KIFI-2026-UNLI001', ownerUser: 'admin', ownerRadius: 'RAD-MASTER01', status: 'active', boundHw: null, machineName: 'Available (Unused)', created: Date.now() },
    'KIFI-2026-NMWMX4M': { key: 'KIFI-2026-NMWMX4M', ownerUser: 'admin', ownerRadius: 'RAD-MASTER01', status: 'active', boundHw: null, machineName: 'Available (Unused)', created: Date.now() }
  },
  billing: { pricePhp: 500, bankName: 'MariBank (SeaBank PH)', acctName: 'Resty John Carl Briola', acctNo: '17231845719', qrImageUrl: '' },
  orders: [],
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
    if (!db.users) {
      db.users = {
        'restybriola@gmail.com': { username: 'restybriola@gmail.com', password: saved.adminPass || 'admin123', role: 'superadmin', radiusId: 'RAD-MASTER01', created: Date.now() }
      };
    }
    Object.values(db.licenses || {}).forEach(l => {
      if (!l.ownerUser) { l.ownerUser = 'admin'; l.ownerRadius = 'RAD-MASTER01'; }
    });
  } catch (e) {}
}
function issueLicenses(username, radiusId, qty, label) {
  const keys = [];
  for (let i = 0; i < qty; i++) {
    const k = 'KIFI-2026-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    db.licenses[k] = { key: k, ownerUser: username, ownerRadius: radiusId, status: 'active', boundHw: null, machineName: label || 'Available (Unused)', created: Date.now() };
    keys.push(k);
  }
  return keys;
}
function saveDb() {
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); } catch (e) {}
}

// token -> username
const sessions = new Map();

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const [k, v] = p.trim().split('=');
    if (k) out[k] = v;
  });
  return out;
}

function getSessionUser(req) {
  const hdr = req.headers['x-cloud-token'] || '';
  const ck = parseCookies(req).kifi_cloud_tok || '';
  const tok = hdr || ck;
  if (!tok || !sessions.has(tok)) return null;
  const uname = sessions.get(tok);
  return db.users[uname] || null;
}

function readBody(req) {
  return new Promise(resolve => {
    let raw = '';
    req.on('data', c => raw += c);
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (e) { resolve({}); } });
  });
}

const FAVICON = `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 64 64%27%3E%3Crect width=%2764%27 height=%2764%27 rx=%2716%27 fill=%27%2312131a%27/%3E%3Cpath d=%27M14 26a26 26 0 0 1 36 0M21 34a16 16 0 0 1 22 0M28 42a6 6 0 0 1 8 0%27 stroke=%27%23facc15%27 stroke-width=%275%27 stroke-linecap=%27round%27 fill=%27none%27/%3E%3Ccircle cx=%2732%27 cy=%2749%27 r=%274%27 fill=%27%23ea580c%27/%3E%3C/svg%3E">`;

const HTML = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>KiFi System</title>
${FAVICON}
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{background:#09090b;color:#f4f4f5;font-family:'Segoe UI',system-ui,sans-serif;display:flex;min-height:100vh}
.side{width:245px;background:#111217;border-right:1px solid rgba(255,255,255,.08);padding:18px 14px;display:flex;flex-direction:column;gap:6px}
.logo{font-size:19px;font-weight:900;color:#fff;margin-bottom:8px;display:flex;align-items:center;gap:8px}
.logo span{background:#ea580c;padding:3px 8px;border-radius:6px;font-size:14px}
.rad-pill{background:rgba(250,204,21,.1);border:1px solid rgba(250,204,21,.3);border-radius:10px;padding:9px 11px;margin-bottom:10px;font-size:11px;display:flex;justify-content:space-between;align-items:center}
.nav{background:transparent;color:#a1a1aa;border:none;text-align:left;padding:11px 12px;border-radius:9px;font-weight:700;font-size:13px;cursor:pointer}
.nav.act,.nav:hover{background:rgba(234,88,12,.16);color:#fb923c}
.main{flex:1;padding:24px;max-width:1180px}
.grid3{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;margin:16px 0}
.card{background:#12131a;border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:18px;margin-bottom:14px}
.lbl{font-size:12px;color:#9ca3af}
.val{font-size:26px;font-weight:900;margin-top:6px}
.btn{background:#ea580c;color:#fff;border:none;padding:8px 13px;border-radius:8px;font-weight:700;font-size:12px;cursor:pointer;display:inline-block}
.btn-grn{background:#16a34a}.btn-red{background:#dc2626}.btn-blu{background:#0284c7}.btn-gld{background:#eab308;color:#09090b}
.badge{padding:4px 10px;border-radius:99px;font-size:11px;font-weight:800;display:inline-block}
.on{background:rgba(34,197,94,.2);color:#4ade80}.off{background:rgba(239,68,68,.2);color:#f87171}.avail{background:rgba(56,189,248,.2);color:#38bdf8}
table{width:100%;border-collapse:collapse;font-size:13px;margin-top:10px}
th,td{padding:11px 8px;border-bottom:1px solid rgba(255,255,255,.07);text-align:left}
input,select{background:#09090b;color:#fff;border:1px solid #27272a;padding:9px 11px;border-radius:8px;font-size:13px}
.sec{display:none}.sec.act{display:block}
.login-gate{position:fixed;inset:0;z-index:9999;background:radial-gradient(circle at top,#27150c,#09090b 80%);display:flex;justify-content:center;align-items:center;padding:18px}
.login-box{background:#12131a;border:2px solid #ea580c;border-radius:20px;padding:28px;width:100%;max-width:380px;text-align:center;box-shadow:0 0 35px rgba(234,88,12,.25)}
.modal-bg{display:none;position:fixed;inset:0;z-index:9998;background:rgba(0,0,0,.75);justify-content:center;align-items:center;padding:18px}
.modal-card{background:#12131a;border:1px solid #facc15;border-radius:16px;padding:22px;width:100%;max-width:380px}
</style></head><body>

<!-- LOGIN / REGISTER GATE -->
<div class="login-gate" id="cloudLoginGate">
  <div class="login-box">
    <div style="font-size:22px;font-weight:900;color:#fff;margin-bottom:6px;"><span style="background:#ea580c;padding:3px 8px;border-radius:6px;font-size:16px;">KiFi</span> System</div>
    <div style="height:12px;"></div>
    <input type="email" id="cUser" style="width:100%;margin-bottom:10px;" placeholder="Gmail Address">
    <input type="password" id="cPass" style="width:100%;margin-bottom:14px;" placeholder="Password">
    <input type="text" id="cOtpCode" maxlength="6" style="width:100%;margin-bottom:10px;display:none;text-align:center;letter-spacing:4px;font-family:monospace;font-size:16px;font-weight:900;" placeholder="6-DIGIT OTP CODE">
    <button type="button" class="btn" id="btnCloudLogin" style="width:100%;padding:12px;font-size:14px;">SIGN IN</button>
    <div style="display:flex;gap:8px;margin-top:8px;">
      <button type="button" class="btn" id="btnToggleReg" style="flex:1;padding:9px;font-size:12px;background:transparent;border:1px solid #27272a;color:#38bdf8;">Create Account</button>
      <button type="button" class="btn" id="btnForgotMode" style="flex:1;padding:9px;font-size:12px;background:transparent;border:1px solid #27272a;color:#facc15;">Forgot Password?</button>
    </div>
    <div id="cLoginErr" style="color:#f87171;font-size:12px;margin-top:10px;display:none;"></div>
  </div>
</div>

<!-- TRANSFER LICENSE MODAL (MASTER ADMIN ONLY) -->
<div class="modal-bg" id="transferModal">
  <div class="modal-card">
    <h3 style="color:#facc15;margin-bottom:6px;">📤 Transfer License via RADIUS ID</h3>
    <p style="font-size:12px;color:#9ca3af;margin-bottom:12px;">Enter the buyer's RADIUS ID (e.g. RAD-XXXXXX) to assign license <b id="xferKeyLbl" style="color:#fff;"></b>:</p>
    <input type="text" id="xferRadiusInp" style="width:100%;margin-bottom:12px;text-transform:uppercase;font-family:monospace;font-weight:800;" placeholder="RAD-XXXXXX">
    <div style="display:flex;gap:8px;">
      <button type="button" class="btn btn-grn" id="btnConfirmXfer" style="flex:1;">Confirm Transfer</button>
      <button type="button" class="btn btn-red" id="btnCancelXfer">Cancel</button>
    </div>
  </div>
</div>

<aside class="side">
  <div class="logo"><span>KiFi</span> System</div>
  <div class="rad-pill">
    <div>
      <div style="color:#9ca3af;font-size:10px;">YOUR RADIUS ID</div>
      <div id="myRadiusId" style="color:#facc15;font-weight:900;font-family:monospace;font-size:13px;">RAD-000000</div>
    </div>
    <button type="button" class="btn btn-gld" id="btnCopyRad" style="padding:4px 8px;font-size:10px;">Copy</button>
  </div>

  <button type="button" class="nav act" data-tab="dash">📊 Dashboard</button>
  <button type="button" class="nav" data-tab="machines">🖥️ Machines</button>
  <button type="button" class="nav" data-tab="licenses">🔑 Licenses (1:1 Lock)</button>
  <button type="button" class="nav" data-tab="buy">🛒 Buy License</button>
  <button type="button" class="nav master-only" data-tab="billing" style="display:none;">💳 Payments &amp; MariBank <span id="pendBadge" style="display:none;background:#ef4444;color:#fff;font-size:10px;padding:2px 7px;border-radius:99px;margin-left:4px;font-weight:900;">0</span></button>
  <button type="button" class="nav master-only" data-tab="operators" style="display:none;">👥 Operators &amp; RADIUS IDs</button>
  <button type="button" class="nav master-only" data-tab="vouchers" style="display:none;">🎟️ Fleet Vouchers</button>
  <button type="button" class="nav" data-tab="account">⚙️ Account &amp; Security</button>

  <div style="margin-top:auto;padding-top:14px;border-top:1px solid rgba(255,255,255,.08);">
    <div id="loggedUserLbl" style="font-size:11px;color:#9ca3af;margin-bottom:8px;text-align:center;">Logged in as: admin</div>
    <button type="button" class="btn btn-red" id="btnCloudLogout" style="width:100%;">🚪 Logout</button>
  </div>
</aside>

<main class="main"><div id="masterPayBanner" style="display:none;background:linear-gradient(90deg,#422006,#181922);border:1px solid #facc15;border-radius:14px;padding:14px 18px;margin-bottom:16px;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;"><div><div style="color:#facc15;font-weight:900;font-size:14px;">🔔 New License Payment Request!</div><div id="masterPayText" style="font-size:12px;color:#e4e4e7;margin-top:2px;"></div></div><div style="display:flex;gap:8px;"><button type="button" class="btn btn-grn" id="btnBannerApprove">✅ Confirm &amp; Issue License</button><button type="button" class="btn btn-blu" id="btnBannerView">View Details</button></div></div><div id="masterPayBanner" style="display:none;background:linear-gradient(90deg,#422006,#181922);border:1px solid #facc15;border-radius:14px;padding:14px 18px;margin-bottom:16px;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;"><div><div style="color:#facc15;font-weight:900;font-size:14px;">🔔 New License Payment Request!</div><div id="masterPayText" style="font-size:12px;color:#e4e4e7;margin-top:2px;"></div></div><div style="display:flex;gap:8px;"><button type="button" class="btn btn-grn" id="btnBannerApprove">✅ Confirm &amp; Issue License</button><button type="button" class="btn btn-blu" id="btnBannerView">View Details</button></div></div>
  <div id="dash" class="sec act">
    <h1 style="margin-bottom:14px;">Dashboard</h1>
    <div class="grid3">
      <div class="card"><div class="lbl">My Bound Machines</div><div class="val" id="mTot">0</div><div class="lbl" id="mSub" style="margin-top:4px;">0 Online • 0 Offline</div></div>
      <div class="card"><div class="lbl">My Active / Available Licenses</div><div class="val" style="color:#4ade80;" id="lTot">0</div></div>
      <div class="card"><div class="lbl">Today Sales</div><div class="val" style="color:#facc15;" id="sTot">₱0.00</div></div>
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
    <!-- Generate License Bar: Visible ONLY to Master Admin -->
    <div class="card master-only" id="genLicCard" style="display:none;gap:8px;flex-wrap:wrap;">
      <input id="newLicName" placeholder="Label (e.g. Vendo Unit 3)">
      <input id="newLicKey" placeholder="Custom Key (Optional)">
      <button type="button" class="btn btn-grn" id="btnAddLic">+ Generate License</button>
    </div>
    <div class="card">
      <table><thead><tr><th>License Key</th><th>Owner / RADIUS ID</th><th>Assigned Unit</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody id="licRows"></tbody></table>
    </div>
  </div>

  <div id="operators" class="sec">
    <h1 style="margin-bottom:14px;">Registered Operators &amp; RADIUS IDs</h1>
    <div class="card">
      <table><thead><tr><th>Operator Gmail</th><th>RADIUS ID</th><th>Role</th><th>Owned Licenses</th></tr></thead>
      <tbody id="opRows"></tbody></table>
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

  <div id="buy" class="sec">
    <h1 style="margin-bottom:14px;">Buy KiFi Lifetime License (1:1 Lock)</h1>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;">
      <div class="card" style="border-color:rgba(250,204,21,.3);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <div><div class="lbl">PRICE PER LICENSE</div><div style="font-size:28px;font-weight:900;color:#facc15;" id="buyUnitPrice">₱500.00</div></div>
          <div><label class="lbl" style="display:block;margin-bottom:4px;">Qty</label><input id="buyQty" type="number" min="1" max="20" value="1" style="width:72px;text-align:center;font-weight:900;"></div>
        </div>
        <div style="background:#09090b;padding:10px 12px;border-radius:10px;margin-bottom:14px;display:flex;justify-content:space-between;">
          <span class="lbl">Total Amount:</span><b style="font-size:18px;color:#4ade80;" id="buyTotalPhp">₱500.00</b>
        </div>
        <div id="autoQrphBox" style="display:none;margin-bottom:14px;padding-bottom:14px;border-bottom:1px solid rgba(255,255,255,.08);">
          <button type="button" class="btn btn-grn" id="btnPayInstantQr" style="width:100%;padding:12px;">⚡ Pay Instantly via QRPh (MariBank / GCash / Maya)</button>
          <div style="font-size:11px;color:#9ca3af;margin-top:6px;text-align:center;">Instant automatic delivery upon payment confirmation.</div>
        </div>
        <div style="background:rgba(56,189,248,.07);border:1px solid rgba(56,189,248,.25);border-radius:12px;padding:12px;margin-bottom:12px;font-size:12px;line-height:1.6;">
          <div style="font-weight:800;color:#38bdf8;margin-bottom:4px;">🏦 Direct MariBank Transfer</div>
          <div>Bank: <b id="mbBankName">MariBank (SeaBank PH)</b></div>
          <div>Account Name: <b id="mbAcctName">Resty John Carl Briola</b></div>
          <div>Account No.: <b id="mbAcctNo" style="color:#facc15;font-family:monospace;font-size:14px;">17231845719</b> <button type="button" class="btn btn-blu" id="btnCopyAcct" style="padding:2px 7px;font-size:10px;margin-left:6px;">Copy</button></div>
          <div id="mbQrWrap" style="margin-top:12px;text-align:center;display:none;background:#fff;padding:10px;border-radius:12px;width:fit-content;margin-left:auto;margin-right:auto;"><img id="mbQrImg" src="" style="width:200px;max-width:100%;display:block;border-radius:8px;"><div style="color:#09090b;font-size:11px;font-weight:800;margin-top:4px;">Scan via MariBank / InstaPay QR</div></div>
        </div>
        <label class="lbl" style="display:block;margin-bottom:5px;">MariBank Reference Number</label>
        <div style="display:flex;gap:8px;"><input id="buyRefNo" style="flex:1;font-family:monospace;" placeholder="Enter MariBank Ref No."><button type="button" class="btn" id="btnSubmitManualPay">Submit</button></div>
      </div>
      <div class="card">
        <h3 style="margin-bottom:10px;">My License Orders</h3>
        <table><thead><tr><th>Ref / ID</th><th>Qty</th><th>Total</th><th>Status</th><th>Issued License</th></tr></thead>
        <tbody id="myOrderRows"><tr><td colspan="5" style="text-align:center;color:#9ca3af;">No orders yet</td></tr></tbody></table>
      </div>
    </div>
  </div>

  <div id="billing" class="sec">
    <h1 style="margin-bottom:14px;">Payments &amp; MariBank Settings</h1>
    <div class="card">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin-bottom:12px;">
        <div><label class="lbl" style="display:block;margin-bottom:4px;">License Price (₱)</label><input id="cfgPrice" type="number" style="width:100%;" value="500"></div>
        <div><label class="lbl" style="display:block;margin-bottom:4px;">Bank Name</label><input id="cfgBank" style="width:100%;" value="MariBank (SeaBank PH)"></div>
        <div><label class="lbl" style="display:block;margin-bottom:4px;">Account Name</label><input id="cfgAcctName" style="width:100%;" value="Resty Briola"></div>
        <div><label class="lbl" style="display:block;margin-bottom:4px;">MariBank Account No.</label><input id="cfgAcctNo" style="width:100%;" placeholder="09XXXXXXXXX"></div>
      </div>
      <div style="margin-bottom:12px;">
  <label class="lbl" style="display:block;margin-bottom:4px;">Upload MariBank QR Code Image (PNG / JPG Screenshot)</label>
  <input type="file" id="cfgQrFile" accept="image/*" style="width:100%;padding:7px;">
  <input type="hidden" id="cfgQrUrl">
  <div id="cfgQrPreviewWrap" style="margin-top:8px;display:none;"><img id="cfgQrPreview" src="" style="max-height:130px;border-radius:8px;border:1px solid #facc15;"></div>
</div>
      <button type="button" class="btn btn-grn" id="btnSaveBilling">Save MariBank Settings</button>
    </div>
    <div class="card">
      <h3 style="margin-bottom:10px;">Buyer Payment Requests</h3>
      <table><thead><tr><th>Buyer / RADIUS ID</th><th>Method / Ref</th><th>Qty / Total</th><th>Status</th><th>Action</th></tr></thead>
      <tbody id="allOrderRows"><tr><td colspan="5" style="text-align:center;color:#9ca3af;">No orders yet</td></tr></tbody></table>
    </div>
  </div>

  <div id="account" class="sec">
    <h1 style="margin-bottom:14px;">Account &amp; Password</h1>
    <div class="card" style="max-width:440px;">
      <div style="margin-bottom:12px;"><label class="lbl" style="display:block;margin-bottom:5px;">Your RADIUS ID (Share with Master Admin to receive licenses)</label><input id="acctRadBox" readonly style="width:100%;color:#facc15;font-family:monospace;font-weight:800;"></div>
      <div style="margin-bottom:14px;"><label class="lbl" style="display:block;margin-bottom:5px;">New Password</label><input type="password" id="updPass" style="width:100%;" placeholder="Enter new password"></div>
      <button type="button" class="btn btn-grn" id="btnSaveAcct">Update Password</button>
    </div>
  </div>
</main>

<script>
let activeLic = '';
let xferTargetKey = '';
let authMode = 'login'; // 'login' | 'register' | 'forgot_send' | 'forgot_verify'
let currentRole = 'operator';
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

function setAuthMode(mode) {
  authMode = mode;
  const uInp = document.getElementById('cUser');
  const pInp = document.getElementById('cPass');
  const oInp = document.getElementById('cOtpCode');
  const mainBtn = document.getElementById('btnCloudLogin');
  const regBtn = document.getElementById('btnToggleReg');
  const fgtBtn = document.getElementById('btnForgotMode');
  document.getElementById('cLoginErr').style.display = 'none';

  if (mode === 'register') {
    uInp.style.display = 'block'; uInp.readOnly = false;
    uInp.placeholder = 'Enter your Gmail (e.g. name@gmail.com)';
    pInp.style.display = 'block'; pInp.placeholder = 'Create Password';
    oInp.style.display = 'none';
    mainBtn.innerText = 'CREATE ACCOUNT';
    regBtn.innerText = 'Back to Sign In';
    fgtBtn.innerText = 'Forgot Password?';
  } else if (mode === 'forgot_send') {
    uInp.style.display = 'block'; uInp.readOnly = false;
    uInp.placeholder = 'Enter Registered Gmail Address';
    pInp.style.display = 'none';
    oInp.style.display = 'none';
    mainBtn.innerText = 'SEND 6-DIGIT OTP TO GMAIL';
    regBtn.innerText = 'Create Account';
    fgtBtn.innerText = 'Back to Sign In';
  } else if (mode === 'forgot_verify') {
    uInp.readOnly = true;
    oInp.style.display = 'block'; oInp.value = '';
    pInp.style.display = 'block'; pInp.value = ''; pInp.placeholder = 'Enter New Password';
    mainBtn.innerText = 'VERIFY OTP & RESET PASSWORD';
    regBtn.innerText = 'Resend OTP';
    fgtBtn.innerText = 'Back to Sign In';
  } else {
    uInp.style.display = 'block'; uInp.readOnly = false;
    uInp.placeholder = 'Gmail Address';
    pInp.style.display = 'block'; pInp.placeholder = 'Password';
    oInp.style.display = 'none';
    mainBtn.innerText = 'SIGN IN';
    regBtn.innerText = 'Create Account';
    fgtBtn.innerText = 'Forgot Password?';
  }
}

document.getElementById('btnToggleReg').onclick = function() {
  if (authMode === 'forgot_verify') { setAuthMode('forgot_send'); return; }
  setAuthMode(authMode === 'register' ? 'login' : 'register');
};
document.getElementById('btnForgotMode').onclick = function() {
  setAuthMode(authMode.startsWith('forgot') ? 'login' : 'forgot_send');
};

function submitAuth() {
  const username = document.getElementById('cUser').value.trim();
  const password = document.getElementById('cPass').value;
  const otp = document.getElementById('cOtpCode').value.trim();
  const errEl = document.getElementById('cLoginErr');
  const mainBtn = document.getElementById('btnCloudLogin');

  if (authMode === 'forgot_send') {
    mainBtn.disabled = true; mainBtn.innerText = 'SENDING OTP...';
    fetch('/api/cloud/send-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username })
    }).then(r => r.json()).then(d => {
      mainBtn.disabled = false;
      if (d.ok) {
        alert('6-Digit OTP sent to ' + username + '! Please check your Gmail inbox or Spam folder.');
        setAuthMode('forgot_verify');
      } else {
        mainBtn.innerText = 'SEND 6-DIGIT OTP TO GMAIL';
        errEl.innerText = d.error || 'Failed to send OTP!';
        errEl.style.display = 'block';
      }
    }).catch(() => { mainBtn.disabled = false; mainBtn.innerText = 'SEND 6-DIGIT OTP TO GMAIL'; });
    return;
  }

  if (authMode === 'forgot_verify') {
    fetch('/api/cloud/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, otp, password })
    }).then(r => r.json()).then(d => {
      if (d.ok) {
        alert('Password Reset Successful! Sign in with your new password.');
        document.getElementById('cPass').value = '';
        setAuthMode('login');
      } else {
        errEl.innerText = d.error || 'Invalid or expired OTP code!';
        errEl.style.display = 'block';
      }
    });
    return;
  }

  const endpoint = authMode === 'register' ? '/api/cloud/register' : '/api/cloud/login';
  fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  }).then(r => r.json()).then(d => {
    if (d.ok && d.token) {
      cloudToken = d.token;
      sessionStorage.setItem('kifi_cloud_token', cloudToken);
      document.cookie = 'kifi_cloud_tok=' + cloudToken + '; path=/; SameSite=Lax';
      document.getElementById('cloudLoginGate').style.display = 'none';
      errEl.style.display = 'none';
      if (d.radiusId && authMode === 'register') alert('Account Created! Your RADIUS ID is: ' + d.radiusId);
      setAuthMode('login');
      load();
    } else {
      errEl.innerText = d.error || 'Invalid Gmail or password!';
      errEl.style.display = 'block';
    }
  });
}

document.getElementById('btnCloudLogin').onclick = submitAuth;
document.getElementById('cPass').onkeydown = function(e) { if (e.key === 'Enter') submitAuth(); };
document.getElementById('btnCloudLogout').onclick = function() {
  apiPost('/api/cloud/logout', {}).catch(() => {});
  doLogoutUI();
};

document.getElementById('btnCopyRad').onclick = function() {
  const r = document.getElementById('myRadiusId').innerText;
  navigator.clipboard.writeText(r);
  alert('Copied your RADIUS ID: ' + r);
};

let unitPricePhp = 500, billingInit = false;
document.getElementById('btnCopyAcct').onclick = function() {
  navigator.clipboard.writeText(document.getElementById('mbAcctNo').innerText);
  alert('Copied MariBank Account Number!');
};
document.getElementById('buyQty').oninput = function() {
  document.getElementById('buyTotalPhp').innerText = '₱' + (Math.max(1, +this.value || 1) * unitPricePhp).toFixed(2);
};
document.getElementById('btnPayInstantQr').onclick = function() {
  const qty = Math.max(1, +document.getElementById('buyQty').value || 1);
  apiPost('/api/cloud/buy', { mode: 'auto_qrph', qty }).then(d => {
    if (d.ok && d.checkoutUrl) { window.open(d.checkoutUrl, '_blank'); load(); }
    else alert(d.error || 'Auto-QRPh unavailable.');
  });
};
document.getElementById('btnSubmitManualPay').onclick = function() {
  const qty = Math.max(1, +document.getElementById('buyQty').value || 1);
  const refNo = document.getElementById('buyRefNo').value.trim();
  if (!refNo) return alert('Enter MariBank Reference Number!');
  apiPost('/api/cloud/buy', { mode: 'manual_maribank', qty, refNo }).then(d => {
    if (d.ok) { document.getElementById('buyRefNo').value = ''; alert('Payment submitted!'); load(); }
  });
};
document.getElementById('cfgQrFile').onchange = function(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(ev) {
    const img = new Image();
    img.onload = function() {
      const canvas = document.createElement('canvas');
      const maxW = 420;
      const scale = Math.min(1, maxW / img.width);
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      document.getElementById('cfgQrUrl').value = dataUrl;
      document.getElementById('cfgQrPreview').src = dataUrl;
      document.getElementById('cfgQrPreviewWrap').style.display = 'block';
      apiPost('/api/cloud/billing', {
        action: 'config',
        pricePhp: +document.getElementById('cfgPrice').value || 500,
        bankName: document.getElementById('cfgBank').value.trim(),
        acctName: document.getElementById('cfgAcctName').value.trim(),
        acctNo: document.getElementById('cfgAcctNo').value.trim(),
        qrImageUrl: dataUrl
      }).then(() => load());
      apiPost('/api/cloud/billing', {
        action: 'config',
        pricePhp: +document.getElementById('cfgPrice').value || 500,
        bankName: document.getElementById('cfgBank').value.trim(),
        acctName: document.getElementById('cfgAcctName').value.trim(),
        acctNo: document.getElementById('cfgAcctNo').value.trim(),
        qrImageUrl: dataUrl
      }).then(() => load());
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
};
document.getElementById('btnSaveBilling').onclick = function() {
  apiPost('/api/cloud/billing', {
    action: 'config', pricePhp: +document.getElementById('cfgPrice').value || 500,
    bankName: document.getElementById('cfgBank').value.trim(), acctName: document.getElementById('cfgAcctName').value.trim(),
    acctNo: document.getElementById('cfgAcctNo').value.trim(), qrImageUrl: document.getElementById('cfgQrUrl').value.trim()
  }).then(() => { alert('MariBank Settings Saved!'); load(); });
};
document.getElementById('btnSaveAcct').onclick = function() {
  const newPass = document.getElementById('updPass').value;
  if (!newPass) return alert('Enter a new password!');
  apiPost('/api/cloud/account', { newPass }).then(() => {
    document.getElementById('updPass').value = '';
    alert('Password Updated!');
  });
};

document.getElementById('btnCancelXfer').onclick = function() {
  document.getElementById('transferModal').style.display = 'none';
};
document.getElementById('btnConfirmXfer').onclick = function() {
  const targetRadius = document.getElementById('xferRadiusInp').value.trim().toUpperCase();
  if (!targetRadius) return alert('Enter target RADIUS ID!');
  apiPost('/api/cloud/license', { action: 'transfer', key: xferTargetKey, targetRadius }).then(res => {
    if (!res.ok) return alert(res.error || 'RADIUS ID not found!');
    document.getElementById('transferModal').style.display = 'none';
    alert('License ' + xferTargetKey + ' transferred to ' + targetRadius + '!');
    load();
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
  } else if (act === 'xfer') {
    xferTargetKey = key;
    document.getElementById('xferKeyLbl').innerText = key;
    document.getElementById('xferRadiusInp').value = '';
    document.getElementById('transferModal').style.display = 'flex';
  } else if (act === 'approve_ord') {
    apiPost('/api/cloud/billing', { action: 'approve', orderId: key }).then(() => { alert('Approved & License Issued!'); load(); });
  } else if (act === 'reject_ord') {
    apiPost('/api/cloud/billing', { action: 'reject', orderId: key }).then(load);
  } else if (act === 'verify_qr') {
    apiPost('/api/cloud/verify-order', { orderId: key }).then(d => { alert(d.paid ? 'Paid! License issued.' : 'Still pending.'); load(); });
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
    const me = d.me || {};
    currentRole = me.role || 'operator';
    const isMaster = (currentRole === 'superadmin');

    document.getElementById('myRadiusId').innerText = me.radiusId || 'RAD-000000';
    document.getElementById('acctRadBox').value = me.radiusId || 'RAD-000000';
    document.getElementById('loggedUserLbl').innerText = (isMaster ? '👑 Master: ' : '👤 Operator: ') + (me.username || '');

    // Show/hide Master-Only features (Generate License, Operators tab, Fleet Vouchers tab)
    document.querySelectorAll('.master-only').forEach(el => {
      el.style.display = isMaster ? (el.id === 'genLicCard' ? 'flex' : 'block') : 'none';
    });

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
        actHtml = '<button type="button" class="btn btn-grn" data-act="reissue" data-k="' + l.key + '">Re-Issue</button>';
        if (isMaster) actHtml += ' <button type="button" class="btn btn-red" data-act="delete" data-k="' + l.key + '">Del</button>';
      } else if (isUsed) {
        actHtml = '<button type="button" class="btn btn-red" data-act="revoke" data-k="' + l.key + '">Revoke</button>';
      } else {
        actHtml = '<button type="button" class="btn btn-blu" data-act="copy" data-k="' + l.key + '">Copy</button>';
        if (isMaster) {
          actHtml += ' <button type="button" class="btn btn-gld" data-act="xfer" data-k="' + l.key + '">Transfer</button>';
          actHtml += ' <button type="button" class="btn btn-red" data-act="delete" data-k="' + l.key + '">Del</button>';
        }
      }
      return '<tr><td><b>' + l.key + '</b></td><td style="font-family:monospace;color:#facc15;">' + (l.ownerRadius || 'RAD-MASTER01') + '</td><td>' + l.machineName + '</td><td>' + stHtml + '</td><td>' + actHtml + '</td></tr>';
    }).join('');

    if (isMaster && d.allUsers) {
      document.getElementById('opRows').innerHTML = d.allUsers.map(u =>
        '<tr><td><b>' + u.username + '</b></td><td style="font-family:monospace;color:#facc15;font-weight:800;">' + u.radiusId + '</td><td>' + u.role.toUpperCase() + '</td><td>' + u.licCount + '</td></tr>'
      ).join('');
    }

    const bCfg = d.billing || {};
    unitPricePhp = Number(bCfg.pricePhp || 500);
    document.getElementById('buyUnitPrice').innerText = '₱' + unitPricePhp.toFixed(2);
    document.getElementById('buyTotalPhp').innerText = '₱' + (Math.max(1, +document.getElementById('buyQty').value || 1) * unitPricePhp).toFixed(2);
    document.getElementById('mbBankName').innerText = bCfg.bankName || 'MariBank (SeaBank PH)';
    document.getElementById('mbAcctName').innerText = bCfg.acctName || 'Resty John Carl Briola';
    document.getElementById('mbAcctNo').innerText = bCfg.acctNo || '17231845719';
    document.getElementById('mbQrWrap').style.display = bCfg.qrImageUrl ? 'block' : 'none';
    if (bCfg.qrImageUrl) document.getElementById('mbQrImg').src = bCfg.qrImageUrl;
    document.getElementById('autoQrphBox').style.display = d.autoQrphEnabled ? 'block' : 'none';
    if (isMaster && !billingInit) {
      billingInit = true;
      document.getElementById('cfgPrice').value = unitPricePhp;
      document.getElementById('cfgBank').value = bCfg.bankName || 'MariBank (SeaBank PH)';
      document.getElementById('cfgAcctName').value = bCfg.acctName || 'Resty John Carl Briola';
      document.getElementById('cfgAcctNo').value = bCfg.acctNo || '';
      document.getElementById('cfgQrUrl').value = bCfg.qrImageUrl || ''; if (bCfg.qrImageUrl) { document.getElementById('cfgQrPreview').src = bCfg.qrImageUrl; document.getElementById('cfgQrPreviewWrap').style.display = 'block'; }
    }
    const ords = d.orders || [];
    document.getElementById('myOrderRows').innerHTML = ords.length ? ords.map(o => {
      const cls = o.status === 'approved' ? 'on' : (o.status === 'rejected' ? 'off' : 'avail');
      const info = (o.status === 'pending' && o.mode === 'auto_qrph') ? '<button type="button" class="btn btn-blu" data-act="verify_qr" data-k="' + o.id + '">Verify Paid</button>' : ((o.issuedKeys || []).join(', ') || '-');
      return '<tr><td><b>' + (o.refNo || o.id) + '</b></td><td>' + o.qty + '</td><td>₱' + o.amount + '</td><td><span class="badge ' + cls + '">' + o.status.toUpperCase() + '</span></td><td style="font-family:monospace;color:#4ade80;">' + info + '</td></tr>';
    }).join('') : '<tr><td colspan="5" style="text-align:center;color:#9ca3af;">No orders yet</td></tr>';
    if (isMaster) {
      const pendList = ords.filter(o => o.status === 'pending');
      const badgeEl = document.getElementById('pendBadge');
      const bannerEl = document.getElementById('masterPayBanner');
      if (pendList.length > 0) {
        badgeEl.style.display = 'inline-block';
        badgeEl.innerText = pendList.length;
        const latest = pendList[0];
        bannerEl.style.display = 'flex';
        document.getElementById('masterPayText').innerHTML = '<b>' + latest.username + '</b> (' + latest.radiusId + ') paid <b>₱' + latest.amount + '</b> for <b>' + latest.qty + ' License(s)</b> • Ref: <b style="color:#4ade80;">' + (latest.refNo || latest.id) + '</b>';
        document.getElementById('btnBannerApprove').onclick = function() {
          apiPost('/api/cloud/billing', { action: 'approve', orderId: latest.id }).then(() => { alert('Confirmed! License issued to ' + latest.username); load(); });
        };
        document.getElementById('btnBannerView').onclick = function() {
          document.querySelector('.nav[data-tab="billing"]').click();
        };
        if (window._lastPendCnt !== undefined && pendList.length > window._lastPendCnt) {
          try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = 880;
            osc.connect(ctx.destination); osc.start(); setTimeout(() => osc.stop(), 180);
          } catch(e) {}
        }
      } else {
        badgeEl.style.display = 'none';
        bannerEl.style.display = 'none';
      }
      window._lastPendCnt = pendList.length;

      document.getElementById('allOrderRows').innerHTML = ords.length ? ords.map(o => {
        const cls = o.status === 'approved' ? 'on' : (o.status === 'rejected' ? 'off' : 'avail');
        const act = o.status === 'pending' ? '<button type="button" class="btn btn-grn" data-act="approve_ord" data-k="' + o.id + '">✅ Confirm &amp; Issue License</button> <button type="button" class="btn btn-red" data-act="reject_ord" data-k="' + o.id + '">Reject</button>' : ((o.issuedKeys || []).join(', ') || 'Done');
        return '<tr><td><b>' + o.username + '</b><br><small style="color:#facc15;">' + o.radiusId + '</small></td><td><b>' + (o.refNo || o.id) + '</b></td><td>' + o.qty + ' (₱' + o.amount + ')</td><td><span class="badge ' + cls + '">' + o.status.toUpperCase() + '</span></td><td>' + act + '</td></tr>';
      }).join('') : '<tr><td colspan="5" style="text-align:center;color:#9ca3af;">No orders yet</td></tr>';
    }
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

  // 2. Register Operator (Generates unique RADIUS ID) & Login
  if (url === '/api/cloud/register' && req.method === 'POST') {
    const b = await readBody(req);
    const uname = (b.username || '').trim().toLowerCase();
    const pw = String(b.password || '');
    if (!uname || !uname.endsWith('@gmail.com') || uname.length < 13) {
      return json({ ok: false, error: 'Please enter a valid @gmail.com address!' }, 400);
    }
    if (!pw || pw.length < 4) {
      return json({ ok: false, error: 'Password must be at least 4 characters!' }, 400);
    }
    if (db.users[uname]) {
      return json({ ok: false, error: 'This Gmail is already registered!' }, 400);
    }
    const radiusId = 'RAD-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    db.users[uname] = { username: uname, password: pw, role: 'operator', radiusId, created: Date.now() };
    saveDb();
    const tok = crypto.randomBytes(16).toString('hex');
    sessions.set(tok, uname);
    return json({ ok: true, token: tok, radiusId });
  }

  if (url === '/api/webhook/paymongo' && req.method === 'POST') {
    const b = await readBody(req);
    const ev = b && b.data && b.data.attributes && b.data.attributes.type;
    if (ev === 'checkout_session.payment.paid' || ev === 'payment.paid') {
      const csId = b.data.attributes.data && b.data.attributes.data.id;
      const ord = (db.orders || []).find(o => o.checkoutId === csId && o.status === 'pending');
      if (ord) { ord.status = 'approved'; ord.issuedKeys = issueLicenses(ord.username, ord.radiusId, ord.qty, 'Available (QRPh Paid)'); saveDb(); }
    }
    return json({ received: true });
  }

  if (url === '/api/cloud/login' && req.method === 'POST') {
    const b = await readBody(req);
    let uname = (b.username || '').trim().toLowerCase();
    if (uname === 'admin' && !db.users['admin']) uname = 'restybriola@gmail.com';
    const u = db.users[uname];
    if (u && u.password === String(b.password || '')) {
      const tok = crypto.randomBytes(16).toString('hex');
      sessions.set(tok, uname);
      return json({ ok: true, token: tok, radiusId: u.radiusId });
    }
    return json({ ok: false, error: 'Invalid Gmail or password!' }, 401);
  }

  if (url === '/api/cloud/send-otp' && req.method === 'POST') {
    const b = await readBody(req);
    let uname = (b.username || '').trim().toLowerCase();
    if (uname === 'admin' && !db.users['admin']) uname = 'restybriola@gmail.com';
    const u = db.users[uname];
    if (!u) return json({ ok: false, error: 'This Gmail address is not registered!' }, 400);

    const smtpUser = process.env.SMTP_USER || '';
    const smtpPass = process.env.SMTP_PASS || '';
    if (!smtpUser || !smtpPass) {
      return json({ ok: false, error: 'SMTP not configured on Render (Set SMTP_USER & SMTP_PASS).' }, 500);
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    otpStore.set(uname, { code, exp: Date.now() + 600000 });

    try {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: smtpUser, pass: smtpPass }
      });
      await transporter.sendMail({
        from: '"KiFi System Security" <' + smtpUser + '>',
        to: uname,
        subject: 'KiFi System - Password Reset OTP Code: ' + code,
        html: '<div style="font-family:sans-serif;padding:20px;background:#12131a;color:#fff;border-radius:12px;">' +
              '<h2 style="color:#facc15;">KiFi System Password Reset</h2>' +
              '<p>Your 6-digit verification code is:</p>' +
              '<div style="font-size:32px;font-weight:900;letter-spacing:6px;color:#4ade80;margin:16px 0;">' + code + '</div>' +
              '<p style="color:#9ca3af;font-size:12px;">This code expires in 10 minutes. Ignore if you did not request a reset.</p></div>'
      });
      return json({ ok: true });
    } catch (err) {
      return json({ ok: false, error: 'Email error: ' + (err.message || 'Check Gmail App Password') }, 500);
    }
  }

  if (url === '/api/cloud/reset-password' && req.method === 'POST') {
    const b = await readBody(req);
    let uname = (b.username || '').trim().toLowerCase();
    if (uname === 'admin' && !db.users['admin']) uname = 'restybriola@gmail.com';
    const otp = String(b.otp || '').trim();
    const newPw = String(b.password || '');

    const record = otpStore.get(uname);
    if (!record || record.exp < Date.now() || record.code !== otp) {
      return json({ ok: false, error: 'Invalid or expired 6-digit OTP code!' }, 400);
    }
    if (!newPw || newPw.length < 4) {
      return json({ ok: false, error: 'New password must be at least 4 characters!' }, 400);
    }
    db.users[uname].password = newPw;
    otpStore.delete(uname);
    saveDb();
    return json({ ok: true });
  }

  if (url === '/api/cloud/logout' && req.method === 'POST') {
    const hdr = req.headers['x-cloud-token'] || '';
    if (hdr) sessions.delete(hdr);
    return json({ ok: true });
  }

  // 3. Role-Scoped Protected Cloud APIs
  if (url.startsWith('/api/cloud/')) {
    const me = getSessionUser(req);
    if (!me) return json({ ok: false, error: 'Unauthorized' }, 401);
    const isMaster = (me.role === 'superadmin');

    if (url === '/api/cloud/state') {
      const scopedLicenses = {};
      const scopedMachines = {};
      Object.values(db.licenses || {}).forEach(l => {
        if (isMaster || l.ownerUser === me.username || l.ownerRadius === me.radiusId) {
          scopedLicenses[l.key] = l;
          if (db.machines[l.key]) scopedMachines[l.key] = db.machines[l.key];
        }
      });
      const allUsers = isMaster ? Object.values(db.users).map(u => ({
        username: u.username,
        radiusId: u.radiusId,
        role: u.role,
        licCount: Object.values(db.licenses).filter(l => l.ownerRadius === u.radiusId).length
      })) : [];

      return json({
        me: { username: me.username, role: me.role, radiusId: me.radiusId },
        licenses: scopedLicenses,
        machines: scopedMachines,
        allUsers,
        fleetVouchers: isMaster ? db.fleetVouchers : {},
        cmdResults: db.cmdResults
      });
    }

    if (url === '/api/cloud/buy' && req.method === 'POST') {
      const b = await readBody(req);
      const qty = Math.min(20, Math.max(1, Number(b.qty || 1)));
      const amount = qty * Number((db.billing && db.billing.pricePhp) || 500);
      const orderId = 'ORD-' + crypto.randomBytes(3).toString('hex').toUpperCase();
      const pmKey = (process.env.PAYMONGO_SECRET_KEY || '').trim();
      if (b.mode === 'auto_qrph' && pmKey) {
        const authHdr = 'Basic ' + Buffer.from(pmKey + ':').toString('base64');
        const pmRes = await fetch('https://paymongo.com', {
          method: 'POST',
          headers: { 'Authorization': authHdr, 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: { attributes: { description: 'KiFi License (' + me.radiusId + ')', line_items: [{ currency: 'PHP', amount: Math.round(amount * 100), name: 'KiFi 1:1 License', quantity: qty }], payment_method_types: ['qrph', 'gcash', 'paymaya'] } } })
        }).then(r => r.json());
        const checkoutUrl = pmRes && pmRes.data && pmRes.data.attributes && pmRes.data.attributes.checkout_url;
        const checkoutId = pmRes && pmRes.data && pmRes.data.id;
        if (!checkoutUrl) return json({ ok: false, error: 'PayMongo error' }, 400);
        if (!Array.isArray(db.orders)) db.orders = [];
        db.orders.unshift({ id: orderId, mode: 'auto_qrph', checkoutId, refNo: checkoutId, username: me.username, radiusId: me.radiusId, qty, amount, status: 'pending', created: Date.now() });
        saveDb();
        return json({ ok: true, orderId, checkoutUrl });
      }
      const refNo = String(b.refNo || '').trim().toUpperCase();
      if (!refNo) return json({ ok: false, error: 'Reference required' }, 400);
      if (!Array.isArray(db.orders)) db.orders = [];
      db.orders.unshift({ id: orderId, mode: 'manual_maribank', refNo, username: me.username, radiusId: me.radiusId, qty, amount, status: 'pending', created: Date.now() });
      saveDb();
      return json({ ok: true, orderId });
    }

    if (url === '/api/cloud/verify-order' && req.method === 'POST') {
      const b = await readBody(req);
      const ord = (db.orders || []).find(o => o.id === b.orderId);
      const pmKey = (process.env.PAYMONGO_SECRET_KEY || '').trim();
      if (ord && ord.status === 'pending' && ord.checkoutId && pmKey) {
        const authHdr = 'Basic ' + Buffer.from(pmKey + ':').toString('base64');
        const chk = await fetch('https://paymongo.com' + ord.checkoutId, { headers: { 'Authorization': authHdr } }).then(r => r.json());
        const paid = ((chk && chk.data && chk.data.attributes && chk.data.attributes.payments) || []).some(p => p.attributes && p.attributes.status === 'paid');
        if (paid) {
          ord.status = 'approved';
          ord.issuedKeys = issueLicenses(ord.username, ord.radiusId, ord.qty, 'Available (QRPh Paid)');
          saveDb();
          return json({ ok: true, paid: true });
        }
      }
      return json({ ok: true, paid: !!(ord && ord.status === 'approved') });
    }

    if (url === '/api/cloud/billing' && req.method === 'POST') {
      if (!isMaster) return json({ ok: false }, 403);
      const b = await readBody(req);
      if (b.action === 'config') {
        db.billing = { pricePhp: +b.pricePhp || 500, bankName: b.bankName || 'MariBank', acctName: b.acctName || 'Resty Briola', acctNo: b.acctNo || '', qrImageUrl: b.qrImageUrl || '' };
        saveDb();
      } else if (b.action === 'approve') {
        const ord = (db.orders || []).find(o => o.id === b.orderId && o.status === 'pending');
        if (ord) { ord.status = 'approved'; ord.issuedKeys = issueLicenses(ord.username, ord.radiusId, ord.qty, 'Available (MariBank Paid)'); saveDb(); }
      } else if (b.action === 'reject') {
        const ord = (db.orders || []).find(o => o.id === b.orderId && o.status === 'pending');
        if (ord) { ord.status = 'rejected'; saveDb(); }
      }
      return json({ ok: true });
    }

    if (url === '/api/cloud/account' && req.method === 'POST') {
      const b = await readBody(req);
      if (b.newPass) db.users[me.username].password = String(b.newPass);
      saveDb();
      return json({ ok: true });
    }

    if (url === '/api/cloud/license' && req.method === 'POST') {
      const b = await readBody(req);
      const lic = db.licenses[b.key];

      // Only Master Admin can create, delete, or transfer licenses
      if (b.action === 'create') {
        if (!isMaster) return json({ ok: false, error: 'Master Admin only' }, 403);
        const k = (b.key || ('KIFI-2026-' + crypto.randomBytes(3).toString('hex').toUpperCase())).toUpperCase();
        db.licenses[k] = { key: k, ownerUser: me.username, ownerRadius: me.radiusId, status: 'active', boundHw: null, machineName: b.name || 'Available (Unused)', created: Date.now() };
        saveDb();
        return json({ ok: true });
      }

      if (b.action === 'transfer' && lic) {
        if (!isMaster) return json({ ok: false, error: 'Master Admin only' }, 403);
        const targetRad = (b.targetRadius || '').trim().toUpperCase();
        const targetUser = Object.values(db.users).find(u => u.radiusId === targetRad);
        if (!targetUser) return json({ ok: false, error: 'RADIUS ID not found! Ask buyer to register first.' });
        lic.ownerUser = targetUser.username;
        lic.ownerRadius = targetUser.radiusId;
        saveDb();
        return json({ ok: true });
      }

      if (b.action === 'delete' && lic) {
        if (!isMaster) return json({ ok: false, error: 'Master Admin only' }, 403);
        delete db.licenses[b.key];
        delete db.machines[b.key];
        saveDb();
        return json({ ok: true });
      }

      // Both Owner Operator and Master Admin can Revoke / Re-Issue their own license
      if (b.action === 'status' && lic) {
        if (!isMaster && lic.ownerRadius !== me.radiusId) return json({ ok: false, error: 'Forbidden' }, 403);
        lic.status = b.status;
        delete db.machines[b.key];
        lic.boundHw = null;
        lic.machineName = (b.status === 'revoked') ? 'Unbound (Revoked)' : 'Available (Unused)';
        saveDb();
        return json({ ok: true });
      }
    }

    if (url === '/api/cloud/cmd' && req.method === 'POST') {
      const b = await readBody(req);
      const lic = db.licenses[b.licenseKey];
      if (lic && (isMaster || lic.ownerRadius === me.radiusId) && b.cmd) {
        db.cmdQueue[b.licenseKey] = b.cmd;
      }
      return json({ ok: true });
    }

    if (url === '/api/cloud/vouchers' && req.method === 'POST') {
      if (!isMaster) return json({ ok: false, error: 'Master Admin only' }, 403);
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

  // 4. Protected Remote Tunnel (Restricted to Master Admin or License Owner)
  if (url.startsWith('/tunnel/')) {
    const me = getSessionUser(req);
    if (!me) {
      res.writeHead(302, { Location: '/' });
      return res.end();
    }
    const parts = url.split('/');
    const licKey = (parts[2] || '').toUpperCase();
    const lic = db.licenses[licKey];
    if (!lic || (me.role !== 'superadmin' && lic.ownerRadius !== me.radiusId)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      return res.end('Forbidden: You do not own this machine license.');
    }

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
}).listen(PORT, '0.0.0.0', () => console.log('KiFi System Multi-Operator & RADIUS ID Server running on port', PORT));