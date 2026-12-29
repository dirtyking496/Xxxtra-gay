'use strict';
const http = require('node:http');
const {randomUUID, randomBytes, createHmac, createHash, timingSafeEqual} = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');

const MAX_BODY = 4096;
const TTL = 24 * 60 * 60 * 1000;          // messages and reserved names
const BAN_TTL = 30 * TTL;
const MAX_MESSAGES = 100;
const REPORTS_TO_HIDE = 3;
const COOKIE = 'xxxtra_chat';

const fail = (status, error, headers = {}) => Object.assign(new Error(error), {status, headers});
const sha = value => createHash('sha256').update(value).digest('hex');
// Same key for "Alex", "ALEX" and "A\u200blex", so a name cannot be imitated that way.
const fold = value => value.normalize('NFKC').replace(/[\p{Cf}\s]/gu, '').toLowerCase();

function createChat({
  dbPath = process.env.CHAT_DB_PATH || 'xxxtra-chat.db',
  origin = process.env.CHAT_ORIGIN || 'https://xxxpourtoi.netlify.app',
  adminToken = process.env.CHAT_ADMIN_TOKEN || '',
  blockedWords = process.env.CHAT_BLOCKED_WORDS || '',
  clock = Date.now,
} = {}) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS messages (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      text TEXT NOT NULL, time INTEGER NOT NULL, session TEXT NOT NULL, ip TEXT NOT NULL,
      hidden INTEGER NOT NULL DEFAULT 0, reviewed INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS names (key TEXT PRIMARY KEY, session TEXT NOT NULL, seen INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS reports (
      message TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE, ip TEXT NOT NULL,
      reason TEXT NOT NULL, time INTEGER NOT NULL, PRIMARY KEY (message, ip));
    CREATE TABLE IF NOT EXISTS bans (value TEXT PRIMARY KEY, time INTEGER NOT NULL);
  `);
  const cache = new Map();
  const run = (sql, ...args) => {
    if (!cache.has(sql)) cache.set(sql, db.prepare(sql));
    return cache.get(sql);
  };
  run('INSERT OR IGNORE INTO settings VALUES (?, ?)').run('ip_secret', randomBytes(32).toString('hex'));
  const ipSecret = run('SELECT value FROM settings WHERE key = ?').get('ip_secret').value;
  const words = blockedWords.split(',').map(fold).filter(Boolean);
  const rate = new Map();
  let total = 0, epoch = clock();

  const purge = now => {
    run('DELETE FROM messages WHERE time < ?').run(now - TTL);
    // Hidden messages do not use up the 100 visible places.
    run(`DELETE FROM messages WHERE hidden = 0 AND seq NOT IN
      (SELECT seq FROM messages WHERE hidden = 0 ORDER BY seq DESC LIMIT ${MAX_MESSAGES})`).run();
    run('DELETE FROM names WHERE seen < ?').run(now - TTL);
    run('DELETE FROM bans WHERE time < ?').run(now - BAN_TTL);
    for (const [key, time] of rate) if (now - time > 60000) rate.delete(key);
  };

  // Raw addresses are never stored, only a keyed hash.
  const clientIp = req => createHmac('sha256', ipSecret)
    .update(String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim())
    .digest('hex');

  const limit = (key, now) => {
    if (now - epoch >= 60000) { total = 0; epoch = now; }
    if (total >= 65 || now - (rate.get(key) || 0) < 1500) {
      throw fail(429, 'Attends avant de renvoyer.', {'Retry-After': '2'});
    }
    if (rate.size >= 500) rate.delete(rate.keys().next().value);
    rate.set(key, now);
    total++;
  };

  const readJson = async req => {
    if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) throw fail(415, 'JSON attendu');
    if (Number(req.headers['content-length'] || 0) > MAX_BODY) throw fail(413, 'Message trop long');
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) throw fail(413, 'Message trop long');
      chunks.push(chunk);
    }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { throw fail(400, 'Requête invalide'); }
    if (!body || typeof body !== 'object') throw fail(400, 'Champs invalides');
    return body;
  };

  const checkOrigin = req => { if (req.headers.origin !== origin) throw fail(403, 'Origine refusée'); };
  const checkAdmin = req => {
    const given = Buffer.from(sha(String(req.headers.authorization || '')));
    if (!adminToken || !timingSafeEqual(given, Buffer.from(sha('Bearer ' + adminToken)))) throw fail(401, 'Non autorisé');
  };
  const readCookie = req => {
    const match = new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})(?:;|$)`).exec(req.headers.cookie || '');
    return match && match[1];
  };

  const listMessages = () => run('SELECT id, name, text, time FROM messages WHERE hidden = 0 ORDER BY seq').all();

  const postMessage = async (req, now) => {
    checkOrigin(req);
    const body = await readJson(req);
    if (body.adult !== true || typeof body.name !== 'string' || typeof body.text !== 'string') throw fail(400, 'Champs invalides');
    const name = body.name.trim(), text = body.text.trim(), key = fold(name);
    if (!key || name.length > 40 || !text || text.length > 500) throw fail(400, 'Champs invalides');
    if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(name + text)) throw fail(400, 'Caractères non permis');
    const ip = clientIp(req);
    const token = readCookie(req) || randomBytes(32).toString('hex');
    const session = sha(token);
    if (run('SELECT 1 FROM bans WHERE value IN (?, ?)').get(session, ip)) throw fail(403, 'Accès au chat suspendu');
    limit('post:' + ip, now);
    const folded = fold(text);
    if (words.some(word => key.includes(word) || folded.includes(word))) throw fail(422, 'Message refusé par la modération');
    const owner = run('SELECT session FROM names WHERE key = ?').get(key);
    if (owner && owner.session !== session) throw fail(409, 'Ce pseudo est déjà utilisé');
    run('INSERT INTO names VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET seen = excluded.seen').run(key, session, now);
    run('INSERT INTO messages (id, name, text, time, session, ip) VALUES (?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), name, text, now, session, ip);
    purge(now);
    return [201, {ok: true}, {
      'Set-Cookie': `${COOKIE}=${token}; Path=/api/chat; Max-Age=${TTL / 1000}; HttpOnly; Secure; SameSite=Strict`,
    }];
  };

  const reportMessage = async (req, now) => {
    checkOrigin(req);
    const {id, reason = ''} = await readJson(req);
    if (typeof id !== 'string' || typeof reason !== 'string' || reason.length > 300) throw fail(400, 'Champs invalides');
    const ip = clientIp(req);
    limit('report:' + ip, now);
    const message = run('SELECT reviewed FROM messages WHERE id = ? AND hidden = 0').get(id);
    if (!message) throw fail(404, 'Message introuvable');
    run('INSERT OR IGNORE INTO reports VALUES (?, ?, ?, ?)').run(id, ip, reason.trim(), now);
    const {count} = run('SELECT COUNT(*) AS count FROM reports WHERE message = ?').get(id);
    // A message an admin has restored stays visible.
    if (count >= REPORTS_TO_HIDE && !message.reviewed) run('UPDATE messages SET hidden = 1 WHERE id = ?').run(id);
    return [201, {ok: true}];
  };

  const listReports = req => {
    checkAdmin(req);
    return [200, run(`SELECT m.id, m.name, m.text, m.time, m.hidden, COUNT(*) AS reports, json_group_array(r.reason) AS reasons
      FROM messages m JOIN reports r ON r.message = m.id GROUP BY m.id ORDER BY reports DESC, m.time DESC`).all()
      .map(row => ({...row, hidden: !!row.hidden, reasons: JSON.parse(row.reasons).filter(Boolean)}))];
  };

  const moderate = async (req, now) => {
    checkAdmin(req);
    const {id, action} = await readJson(req);
    if (typeof id !== 'string' || !['delete', 'restore', 'ban'].includes(action)) throw fail(400, 'Champs invalides');
    const message = run('SELECT session, ip FROM messages WHERE id = ?').get(id);
    if (!message) throw fail(404, 'Message introuvable');
    if (action === 'delete') run('DELETE FROM messages WHERE id = ?').run(id);
    if (action === 'restore') {
      run('UPDATE messages SET hidden = 0, reviewed = 1 WHERE id = ?').run(id);
      run('DELETE FROM reports WHERE message = ?').run(id);
    }
    if (action === 'ban') {
      for (const value of [message.session, message.ip]) run('INSERT OR REPLACE INTO bans VALUES (?, ?)').run(value, now);
      run('DELETE FROM messages WHERE session = ?').run(message.session);
    }
    return [200, {ok: true}];
  };

  const health = () => [200, {ok: true, service: 'xxxtra-live-chat', moderation: Boolean(adminToken)}];
  const routes = {
    '/': {GET: health},
    '/api/health': {GET: health},
    '/api/chat': {GET: () => [200, listMessages()], POST: postMessage},
    '/api/chat/report': {POST: reportMessage},
    '/api/chat/admin/reports': {GET: listReports},
    '/api/chat/admin/moderate': {POST: moderate},
  };

  const server = http.createServer(async (req, res) => {
    const send = (status, value, headers = {}) => {
      if (res.headersSent) return;
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'",
        ...headers,
      });
      res.end(JSON.stringify(value));
    };
    try {
      const path = (req.url || '').split('?')[0];
      const route = Object.hasOwn(routes, path) && routes[path];
      if (!route) throw fail(404, 'Introuvable');
      if (!Object.hasOwn(route, req.method)) throw fail(405, 'Méthode non permise', {Allow: Object.keys(route).join(', ')});
      const now = clock();
      if (path === '/api/chat' && req.method === 'GET') purge(now);
      send(...await route[req.method](req, now));
    } catch (error) {
      if (error.status) return send(error.status, {error: error.message}, error.headers);
      if (req.destroyed && !req.complete) return;
      console.error(error);
      send(500, {error: 'Erreur interne'});
    }
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.on('close', () => db.close());
  return server;
}

module.exports = {createChat};

if (require.main === module) {
  const server = createChat();
  server.listen(process.env.PORT || 3000, '0.0.0.0', () => console.log('Chat ready'));
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => { server.close(() => process.exit(0)); server.closeAllConnections(); });
  }
}
