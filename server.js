const http = require('http'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'cloud_db.json');

let db = {
    serverId: 'KIFI' + Math.random().toString(36).substring(2, 10).toUpperCase(),
    users: { 'admin@kifi.local': { pass: 'admin123', name: 'KiFi Master Dev' } },
    latestVersion: 'v1.0.0-PRO',
    otaNotes: 'CAKE SQM, PLDT Rogue DHCP Blocker, IPSET Fast-Path',
    otaUrl: '',
    licenses: {
        'KIFI-2026-UNLI001': { status: 'used', machineName: 'Main Vendo Unit 1', location: 'Polangui, Albay', deviceId: 'OPI-H3-001', boundIp: '10.0.0.1', lastSeen: null, todaySales: 0, totalSales: 0, onlineUsers: 0, ping: 12, version: 'v1.0.0-PRO' }
    }
};
if (fs.existsSync(DB_FILE)) { try { db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))); } catch (e) {} }
const save = () => fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
const body = (req, cb) => { let b = ''; req.on('data', c => b += c); req.on('end', () => cb(b)); };

http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    const json = (o, c = 200) => { res.writeHead(c, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(o)); };

    
    
    if (url.startsWith('/tunnel/')) {
        const parts = url.split('/');
        const key = decodeURIComponent(parts[2] || '').toUpperCase();
        const subPath = '/' + parts.slice(3).join('/') + (req.url.includes('?') ? '?' + req.url.split('?')[1] : '');
        const lic = db.licenses[key];
        if (!lic) { res.writeHead(404); return res.end('License key not found: ' + key); }
        return body(req, rawBody => {
            const reqId = 'T_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
            if (!lic.httpQueue) lic.httpQueue = [];
            if (!lic.httpRes) lic.httpRes = {};
            lic.httpQueue.push({ reqId, method: req.method, path: subPath || '/admin', body: rawBody });
            let tries = 0;
            const waiter = setInterval(() => {
                tries++;
                if (lic.httpRes[reqId]) {
                    clearInterval(waiter);
                    const rData = lic.httpRes[reqId];
                    delete lic.httpRes[reqId];
                    let outBody = rData.body || '';
                    if ((rData.ct || '').includes('text/html')) {
                        const prefix = '/tunnel/' + key;
                        outBody = outBody.replace('<head>', '<head><script>localStorage.setItem("kifi_token","KIFI_MASTER_2026");const _tf=window.fetch;window.fetch=function(u,o){if(typeof u==="string"&&u.startsWith("/"))u="' + prefix + '"+u;return _tf(u,o);};</script>');
                    }
                    res.writeHead(rData.status || 200, { 'Content-Type': rData.ct || 'text/html' });
                    return res.end(outBody);
                }
                if (tries > 40) { clearInterval(waiter); res.writeHead(504); return res.end('Remote unit timeout.'); }
            }, 150);
        });
    }
    if (url === '/api/v1/heartbeat' && req.method === 'POST') return body(req, b => {
        try {
            const d = JSON.parse(b || '{}');
            const key = (d.licenseKey || '').trim().toUpperCase();
            const lic = db.licenses[key];
            if (!lic || lic.status === 'revoked') return json({ valid: false, status: lic ? 'revoked' : 'invalid', latestVersion: db.latestVersion });
            const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').replace('::ffff:', '');
            if (lic.status === 'unused') lic.status = 'used';
            lic.boundIp = ip; lic.lastSeen = new Date().toISOString();
            if (d.machineName && !lic.lockedMeta) lic.machineName = d.machineName;
            if (d.location && !lic.lockedMeta) lic.location = d.location;
            if (d.deviceId) lic.deviceId = d.deviceId;
            lic.todaySales = d.dailySales || 0;
            lic.totalSales = d.totalSales || 0;
            lic.onlineUsers = d.activeUsers || 0;
            lic.ping = d.pingMs || 12;
            lic.version = d.version || 'v1.0.0-PRO';
            if (d.cmdOutput) lic.lastCmdOutput = d.cmdOutput;
            if (Array.isArray(d.httpResponses)) {
                if (!lic.httpRes) lic.httpRes = {};
                d.httpResponses.forEach(hr => { lic.httpRes[hr.reqId] = hr; });
            }
            const pendingCmd = lic.pendingCmd || null; lic.pendingCmd = null;
            const httpReqs = lic.httpQueue || []; lic.httpQueue = [];
            save();
            return json({ valid: true, status: 'active', latestVersion: db.latestVersion, otaNotes: db.otaNotes, otaUrl: db.otaUrl, cmd: pendingCmd, httpReqs });
        } catch (e) { return json({ valid: false }, 400); }
    });

    if (url === '/api/auth/login' && req.method === 'POST') return body(req, b => {
        const { email, password } = JSON.parse(b || '{}');
        const u = db.users[(email || '').toLowerCase()];
        if (u && u.pass === password) return json({ ok: true, email, name: u.name });
        return json({ ok: false });
    });

    if (url === '/api/auth/register' && req.method === 'POST') return body(req, b => {
        const { email, password, name } = JSON.parse(b || '{}');
        const em = (email || '').toLowerCase().trim();
        if (!em || !password || db.users[em]) return json({ ok: false, msg: 'Invalid or existing email' });
        db.users[em] = { pass: password, name: name || em.split('@')[0] }; save();
        return json({ ok: true, email: em, name: db.users[em].name });
    });

    if (url === '/api/dev/data') {
        const reqEmail = (req.headers['x-user-email'] || '').toLowerCase();
        const isMaster = !reqEmail || reqEmail === 'admin@kifi.local';
        const filtered = isMaster ? db.licenses : Object.fromEntries(Object.entries(db.licenses).filter(([_, v]) => (v.owner || '').toLowerCase() === reqEmail));
        return json({ serverId: db.serverId, latestVersion: db.latestVersion, otaNotes: db.otaNotes, otaUrl: db.otaUrl, licenses: filtered });
    }

    if (url === '/api/dev/generate' && req.method === 'POST') return body(req, b => {
        const { qty, prefix } = JSON.parse(b || '{"qty":5,"prefix":"KIFI"}');
        const n = Math.min(100, Math.max(1, parseInt(qty || 1)));
        const p = (prefix || 'KIFI').toUpperCase().replace(/[^A-Z0-9]/g, '');
        for (let i = 0; i < n; i++) {
            const code = `${p}-2026-${Math.random().toString(36).substring(2, 10).toUpperCase()}`;
            db.licenses[code] = { status: 'unused', machineName: 'Unassigned Unit', location: '-', deviceId: '-', boundIp: '-', lastSeen: null, todaySales: 0, totalSales: 0, onlineUsers: 0, ping: 0, version: '-' };
        }
        save(); return json({ ok: true });
    });

    if (url === '/api/dev/action' && req.method === 'POST') return body(req, b => {
        const d = JSON.parse(b || '{}'); const { key, action } = d;
        if (db.licenses[key]) {
            if (action === 'revoke') db.licenses[key].status = 'revoked';
            if (action === 'editMachine') {
                if (d.machineName) db.licenses[key].machineName = d.machineName;
                if (d.location) db.licenses[key].location = d.location;
                db.licenses[key].lockedMeta = true;
            }
            if (action === 'remoteCmd' && d.cmd) { db.licenses[key].pendingCmd = d.cmd; db.licenses[key].lastCmdOutput = 'Waiting for unit heartbeat (max 5s)...'; }
            if (action === 'transfer' && d.targetEmail) {
                const em = d.targetEmail.toLowerCase().trim();
                if (!db.users[em]) db.users[em] = { pass: '123456', name: em.split('@')[0] };
                db.licenses[key].owner = em;
            }
            if (action === 'reset') { db.licenses[key].status = 'unused'; db.licenses[key].boundIp = '-'; db.licenses[key].deviceId = '-'; }
            if (action === 'delete') delete db.licenses[key];
            save();
        }
        return json({ ok: true });
    });

    if (url.startsWith('/ota-packages/')) {
        const fPath = path.join(__dirname, 'uploads', path.basename(url));
        if (fs.existsSync(fPath)) { res.writeHead(200, { 'Content-Type': 'application/gzip' }); return fs.createReadStream(fPath).pipe(res); }
        res.writeHead(404); return res.end('Not found');
    }
    if (url === '/api/dev/upload-ota' && req.method === 'POST') {
        const fname = (req.headers['x-file-name'] || 'update.tar.gz').replace(/[^a-zA-Z0-9._-]/g, '');
        const ws = fs.createWriteStream(path.join(__dirname, 'uploads', fname));
        req.pipe(ws);
        return req.on('end', () => json({ ok: true, url: '/ota-packages/' + fname }));
    }
    
    if (url === '/api/dev/build-ota' && req.method === 'POST') return body(req, b => {
        try {
            const { version, files } = JSON.parse(b || '{}');
            const stage = path.join(__dirname, 'ota_stage');
            fs.rmSync(stage, { recursive: true, force: true });
            fs.mkdirSync(path.join(stage, 'public'), { recursive: true });
            fs.mkdirSync(path.join(stage, 'scripts'), { recursive: true });
            (files || []).forEach(f => {
                const safeName = path.basename(f.name);
                let dest = path.join(stage, safeName);
                if (safeName.endsWith('.html')) dest = path.join(stage, 'public', safeName);
                else if (safeName.endsWith('.py') || safeName.endsWith('.sh')) dest = path.join(stage, 'scripts', safeName);
                fs.writeFileSync(dest, Buffer.from(f.b64, 'base64'));
            });
            const pkgName = 'kifi-' + (version || 'update').replace(/[^a-zA-Z0-9._-]/g, '') + '.tar.gz';
            const outPkg = path.join(__dirname, 'uploads', pkgName);
            execSync(`tar -czf "${outPkg}" -C "${stage}" .`);
            return json({ ok: true, url: '/ota-packages/' + pkgName, count: (files || []).length });
        } catch (e) { return json({ ok: false, error: e.message }, 500); }
    });

    if (url === '/api/dev/ota' && req.method === 'POST') return body(req, b => {
        const { latestVersion, otaNotes, otaUrl } = JSON.parse(b || '{}');
        if (latestVersion) db.latestVersion = latestVersion;
        if (otaNotes !== undefined) db.otaNotes = otaNotes;
        if (otaUrl !== undefined) db.otaUrl = otaUrl;
        save(); return json({ ok: true });
    });

    fs.readFile(path.join(__dirname, 'public', 'index.html'), (e, c) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(c); });
}).listen(PORT, () => console.log(`KiFi Cloud 2.0 Portal active at http://localhost:${PORT}`));