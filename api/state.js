// Shared storage for the H&N Conference Tracker.
// GET  /api/state            -> current shared data (anyone can read)
// GET  /api/state?since=N    -> {same:true} if nothing changed since version N
// POST /api/state?check=1    -> checks an editor code, returns the editor's name
// POST /api/state            -> saves new data (needs a valid editor code)
//
// Needs, in Vercel > Settings > Environment Variables:
//   EDITOR_CODES   either one team password, e.g.  hnteam2027
//                  or personal codes,           e.g.  Boi:sunflower-42, Kavya:mango-17
//   KV_REST_API_URL + KV_REST_API_TOKEN   (added automatically when you connect Upstash Redis)
const crypto = require('crypto');

const APP = 'hn-tracker';
const VKEY = 'hnct:ver', DKEY = 'hnct:doc';
const MAX_BYTES = 4 * 1024 * 1024;
// Save only if nobody else saved since the version this editor started from.
const LUA = "local v=tonumber(redis.call('GET',KEYS[1]) or '0') " +
  "if tonumber(ARGV[1])~=v then return {0,v} end " +
  "redis.call('SET',KEYS[2],ARGV[2]) redis.call('SET',KEYS[1],v+1) return {1,v+1}";

const dbUrl = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const dbToken = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';

async function redis(cmd) {
  const r = await fetch(dbUrl(), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + dbToken(), 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

function editors() {
  const out = [];
  String(process.env.EDITOR_CODES || '').split(/[,\n;]+/).forEach(pair => {
    const p = pair.trim();
    const m = p.match(/^(.+?)\s*[:=]\s*(\S+)$/);
    if (m && m[2].length >= 6) out.push({ name: m[1].trim(), code: m[2] });
    else if (!m && p.length >= 6 && !/\s/.test(p)) out.push({ name: '', code: p }); // shared team password
  });
  return out;
}

function same(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function cleanName(n) {
  try { n = decodeURIComponent(String(n || '')); } catch (e) { n = ''; }
  return n.replace(/[^\p{L}\p{N} .'&-]/gu, '').trim().slice(0, 40);
}

function whoIs(code, typedName) {
  if (!code) return null;
  const e = editors().find(e => same(e.code, code));
  if (!e) return null;
  return e.name || cleanName(typedName) || 'Team member';
}

async function current() {
  const [v, doc] = await redis(['MGET', VKEY, DKEY]);
  const d = doc ? JSON.parse(doc) : null;
  return { ver: Number(v) || 0, state: d ? d.state : null, by: d ? d.by : '', at: d ? d.at : '' };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const editing = editors().length > 0;
  if (!dbUrl() || !dbToken()) return res.status(503).json({ app: APP, error: 'no-db', editing });
  try {
    if (req.method === 'GET') {
      const c = await current();
      if (req.query && req.query.since !== undefined && Number(req.query.since) === c.ver) {
        return res.status(200).json({ app: APP, ver: c.ver, same: true, editing });
      }
      return res.status(200).json(Object.assign({ app: APP, editing }, c));
    }
    if (req.method !== 'POST') return res.status(405).json({ app: APP, error: 'method' });

    const name = whoIs(req.headers['x-editor-code'], req.headers['x-editor-name']);
    if (!name) return res.status(401).json({ app: APP, error: 'bad-code', editing });
    if (req.query && req.query.check) return res.status(200).json({ app: APP, name });

    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
    const st = body && body.state;
    if (!st || typeof st !== 'object' || !Array.isArray(st.conf)) return res.status(400).json({ app: APP, error: 'bad-data' });
    const at = new Date().toISOString();
    const doc = JSON.stringify({ state: st, by: name, at });
    if (Buffer.byteLength(doc) > MAX_BYTES) return res.status(413).json({ app: APP, error: 'too-big' });

    const r = await redis(['EVAL', LUA, '2', VKEY, DKEY, String(Number(body.baseVer) || 0), doc]);
    if (Number(r[0]) === 1) return res.status(200).json({ app: APP, ver: Number(r[1]), by: name, at });
    const c = await current();
    return res.status(409).json(Object.assign({ app: APP, error: 'conflict' }, c));
  } catch (e) {
    return res.status(500).json({ app: APP, error: 'server', detail: String(e.message || e).slice(0, 200) });
  }
};
