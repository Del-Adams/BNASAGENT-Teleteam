/* BUENAS CSR Portal server for Railway.
   Serves the site (public/) and a small JSON API backed by Postgres (DATABASE_URL).
   Without DATABASE_URL it keeps data in data.json (for trying it on a computer). */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const PAGE = 20000; // rows per sync page

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update('buenas:' + ADMIN_PASSWORD).digest('hex');
const PUB = path.join(__dirname, 'public');
const COLS = new Set(['config', 'leads', 'subs', 'activity', 'pins']);
const LEAD_CALL_FIELDS = new Set(['status', 'calls', 'lastCall', 'notes', 'lastDur', 'totDur']);
const NUM_BASE = 3005800;

/* ---------- storage ---------- */
let db;
if (process.env.DATABASE_URL) {
  const { Pool } = require('pg');
  const ssl = /sslmode=require/.test(process.env.DATABASE_URL) || process.env.PGSSL === '1' ? { rejectUnauthorized: false } : false;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl, max: 20 });
  db = {
    async init() {
      await pool.query(`CREATE TABLE IF NOT EXISTS docs(
        col text NOT NULL, id text NOT NULL, data jsonb, staff text, prev_staff text, by_ text,
        u bigint NOT NULL, PRIMARY KEY(col,id))`);
      await pool.query(`CREATE SEQUENCE IF NOT EXISTS docs_u`);
      await pool.query(`CREATE INDEX IF NOT EXISTS docs_u_idx ON docs(u)`);
      await pool.query(`CREATE TABLE IF NOT EXISTS meta(k text PRIMARY KEY, n bigint NOT NULL)`);
    },
    async get(col, id) {
      const r = await pool.query('SELECT data FROM docs WHERE col=$1 AND id=$2', [col, id]);
      return r.rows[0] ? r.rows[0].data : null;
    },
    async put(col, id, data) { // data null = delete (kept as tombstone)
      const staff = data && data.staff != null ? String(data.staff) : null;
      const by = data && data.by != null ? String(data.by) : null;
      await pool.query(`INSERT INTO docs(col,id,data,staff,prev_staff,by_,u) VALUES($1,$2,$3,$4,NULL,$5,nextval('docs_u'))
        ON CONFLICT(col,id) DO UPDATE SET
          prev_staff = CASE WHEN docs.staff IS DISTINCT FROM COALESCE($4,docs.staff) THEN docs.staff ELSE docs.prev_staff END,
          staff = COALESCE($4, docs.staff), by_ = COALESCE($5, docs.by_), data=$3, u=nextval('docs_u')`,
        [col, id, data == null ? null : JSON.stringify(data), staff, by]);
    },
    async since(u, role) {
      let q = 'SELECT col,id,data,u FROM docs WHERE u>$1';
      const a = [u];
      if (!role.admin) {
        a.push(role.staff, role.id);
        q += ` AND col<>'pins' AND (col='config' OR ((col='leads' OR col='subs') AND (staff=$2 OR prev_staff=$2)) OR ((col='subs' OR col='activity') AND by_=$3))`;
      }
      q += ' ORDER BY u LIMIT ' + PAGE;
      const r = await pool.query(q, a);
      return r.rows.map(x => ({ col: x.col, id: x.id, data: x.data, u: Number(x.u) }));
    },
    async nextNum() {
      const r = await pool.query(`INSERT INTO meta(k,n) VALUES('num',$1) ON CONFLICT(k) DO UPDATE SET n=meta.n+1 RETURNING n`, [NUM_BASE + 1]);
      return Number(r.rows[0].n);
    }
  };
} else {
  const FILE = path.join(process.env.DATA_DIR || __dirname, 'data.json');
  let S = { u: 0, num: NUM_BASE, docs: {} };
  try { S = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) {}
  let t = null;
  const save = () => { clearTimeout(t); t = setTimeout(() => fs.writeFile(FILE, JSON.stringify(S), () => {}), 200); };
  db = {
    async init() { console.log('No DATABASE_URL: saving to ' + FILE); },
    async get(col, id) { const d = S.docs[col + '/' + id]; return d ? d.data : null; },
    async put(col, id, data) {
      const k = col + '/' + id; const o = S.docs[k] || { col, id, staff: null, prev_staff: null, by_: null };
      const staff = data && data.staff != null ? String(data.staff) : o.staff;
      if (staff !== o.staff) o.prev_staff = o.staff;
      o.staff = staff; if (data && data.by != null) o.by_ = String(data.by);
      o.data = data; o.u = ++S.u; S.docs[k] = o; save();
    },
    async since(u, role) {
      return Object.values(S.docs).filter(o => o.u > u && (role.admin || (o.col !== 'pins' && (o.col === 'config' ||
        ((o.col === 'leads' || o.col === 'subs') && (o.staff === role.staff || o.prev_staff === role.staff)) ||
        ((o.col === 'subs' || o.col === 'activity') && o.by_ === role.id)))))
        .sort((a, b) => a.u - b.u).slice(0, PAGE).map(o => ({ col: o.col, id: o.id, data: o.data, u: o.u }));
    },
    async nextNum() { S.num = (S.num || NUM_BASE) + 1; save(); return S.num; }
  };
}

/* ---------- sessions ---------- */
const sign = s => s + '.' + crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
function roleOf(req) {
  const h = req.headers.authorization || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
  const i = tok.lastIndexOf('.');
  if (i < 0) return null;
  const body = tok.slice(0, i);
  const good = sign(body);
  if (good.length !== tok.length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(tok))) return null;
  if (body === 'admin') return { admin: true, staff: '', id: 'admin' };
  if (body.startsWith('staff:')) { const p = body.slice(6).split(':'); return { admin: false, staff: p[0], id: 'a_' + p[0], v: p[1] || '' }; }
  return null;
}
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const tries = new Map(); // simple brute-force brake per IP
function blocked(k) { const t = tries.get(k); if (!t) return false; if (Date.now() - t.at > 10 * 60e3) { tries.delete(k); return false; } return t.n >= 10; }
function failed(k) { const t = tries.get(k) || { n: 0, at: 0 }; t.n++; t.at = Date.now(); tries.set(k, t); }

/* ---------- write rules ---------- */
async function apply(role, op) {
  const { col, id } = op;
  if (!COLS.has(col) || typeof id !== 'string' || !id || id.length > 120) throw 403;
  const cur = role.admin && op.op !== 'update' ? null : await db.get(col, id);
  let next;
  if (op.op === 'delete') next = null;
  else if (op.op === 'set') next = op.data && typeof op.data === 'object' ? op.data : null;
  else if (op.op === 'update') { if (!cur) throw 404; next = Object.assign({}, cur, op.data || {}); }
  else throw 400;
  if (op.op !== 'delete' && !next) throw 400;
  if (!role.admin) {
    const mine = d => d && d.staff === role.staff;
    // agents: only log calls (update call fields on their own numbers, add new submissions); no edits or deletes
    if (col === 'leads') { if (op.op !== 'update' || !mine(cur) || Object.keys(op.data || {}).some(k => !LEAD_CALL_FIELDS.has(k))) throw 403; }
    else if (col === 'subs') {
      if (cur || op.op !== 'set') throw 403;
      if (next.by !== role.id || (next.staff && next.staff !== role.staff)) throw 403;
    } else if (col === 'activity') { if (cur || op.op !== 'set' || next.by !== role.id) throw 403; }
    else throw 403;
  }
  if (col === 'pins' && next) next = { pin: String(next.pin || '').replace(/\D/g, '').slice(0, 8), t: Date.now() };
  await db.put(col, id, next);
}

/* ---------- http ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
function gz(res, buf) { // compress big responses for browsers that accept gzip
  const ae = (res.req && res.req.headers['accept-encoding']) || '';
  if (buf.length < 1024 || !/\bgzip\b/.test(ae)) return { buf, h: {} };
  return { buf: zlib.gzipSync(buf, { level: 6 }), h: { 'content-encoding': 'gzip', vary: 'Accept-Encoding' } };
}
function send(res, code, obj) { const z = gz(res, Buffer.from(JSON.stringify(obj))); res.writeHead(code, Object.assign({ 'content-type': 'application/json', 'cache-control': 'no-store' }, z.h)); res.end(z.buf); }
function body(req) {
  return new Promise((ok, bad) => { let n = 0; const a = []; req.on('data', c => { n += c.length; if (n > 5e6) { bad(413); req.destroy(); } else a.push(c); }); req.on('end', () => { try { ok(a.length ? JSON.parse(Buffer.concat(a)) : {}); } catch (e) { bad(400); } }); });
}
async function api(req, res, url) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  if (url.pathname === '/api/health') return send(res, 200, { ok: true });
  if (url.pathname === '/api/staff' && req.method === 'GET') {
    const c = await db.get('config', 'main');
    const staff = ((c && c.staff) || []).map(x => ({ id: x.id, name: x.name }));
    const pins = {}; for (const x of staff) pins[x.id] = !!(await db.get('pins', x.id));
    return send(res, 200, { staff: staff.map(x => ({ ...x, ready: pins[x.id] })), adminSet: !!ADMIN_PASSWORD });
  }
  if (url.pathname === '/api/login' && req.method === 'POST') {
    const b = await body(req);
    const key = ip + '|' + (b.role === 'admin' ? 'admin' : String(b.staff || ''));
    if (blocked(key)) return send(res, 429, { error: 'Too many wrong tries. Wait 10 minutes and try again.' });
    if (b.role === 'admin') {
      if (!ADMIN_PASSWORD) return send(res, 400, { error: 'Set ADMIN_PASSWORD in Railway Variables first.' });
      if (!same(b.password || '', ADMIN_PASSWORD)) { failed(key); return send(res, 401, { error: 'Wrong password.' }); }
      tries.delete(key); return send(res, 200, { token: sign('admin') });
    }
    const sid = String(b.staff || '');
    const p = await db.get('pins', sid);
    if (!p || !p.pin) return send(res, 401, { error: 'Your PIN is not set yet. Ask your admin.' });
    const pin = String(b.pin || '').normalize('NFKC').replace(/\D/g, '');
    if (!same(pin, String(p.pin))) { failed(key); return send(res, 401, { error: 'Wrong PIN for this name. Check the name and the PIN.' }); }
    tries.delete(key); return send(res, 200, { token: sign('staff:' + sid + ':' + (p.t || 0)) });
  }
  const role = roleOf(req);
  if (!role) return send(res, 401, { error: 'Please sign in again.' });
  if (!role.admin) { const p = await db.get('pins', role.staff); if (!p || String(p.t || 0) !== role.v) return send(res, 401, { error: 'Your PIN was changed. Sign in again.' }); }
  if (url.pathname === '/api/sync' && req.method === 'GET') {
    const rows = await db.since(Number(url.searchParams.get('since')) || 0, role);
    return send(res, 200, { rows, more: rows.length === PAGE });
  }
  if (url.pathname === '/api/write' && req.method === 'POST') {
    const b = await body(req);
    const ops = Array.isArray(b.ops) ? b.ops.slice(0, 500) : [];
    const out = [];
    const run = op => apply(role, op).then(() => 0, e => { if (typeof e !== 'number') console.error(e); return typeof e === 'number' ? e : 500; });
    for (let i = 0; i < ops.length; i += 20) out.push(...await Promise.all(ops.slice(i, i + 20).map(run)));
    return send(res, 200, { results: out });
  }
  if (url.pathname === '/api/nextnum' && req.method === 'POST') return send(res, 200, { n: await db.nextNum() });
  return send(res, 404, { error: 'Not found' });
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    let f = path.normalize(path.join(PUB, decodeURIComponent(url.pathname)));
    if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
    if (f === PUB || f.endsWith(path.sep)) f = path.join(PUB, 'index.html');
    // index.html / rail.js uploaded at the top of the repo win over the copies in public/
    const base = path.basename(f);
    if (path.dirname(f) === PUB && (base === 'index.html' || base === 'rail.js')) {
      const top = path.join(__dirname, base);
      try { const t = fs.readFileSync(top, 'utf8'); if (base === 'rail.js' ? t.includes('buenas') : t.includes('rail.js')) f = top; } catch (e) {}
    }
    fs.readFile(f, (err, data) => {
      if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
      const z = /\.(html|js|css|svg|json)$/.test(f) ? gz(res, data) : { buf: data, h: {} };
      res.writeHead(200, Object.assign({ 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }, z.h));
      res.end(z.buf);
    });
  } catch (e) {
    if (typeof e === 'number') return send(res, e, { error: 'Bad request' });
    console.error(e); send(res, 500, { error: 'Server error' });
  }
});
db.init().then(() => server.listen(PORT, () => console.log('BUENAS portal on port ' + PORT))).catch(e => { console.error('Database error:', e.message); process.exit(1); });
