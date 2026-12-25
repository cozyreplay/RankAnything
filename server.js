'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '127.0.0.1';
const DATA = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const IMAGES = path.join(DATA, 'images');
const DB = path.join(DATA, 'rankings.json');
const PUBLIC = path.join(__dirname, 'public');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
};
const IMAGE_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };

fs.mkdirSync(IMAGES, { recursive: true });

// A damaged file throws here, so it is never silently replaced with an empty one.
function load() {
  if (!fs.existsSync(DB)) return { version: 0, categories: [] };
  return JSON.parse(fs.readFileSync(DB, 'utf8'));
}

function store(db) {
  if (fs.existsSync(DB)) fs.copyFileSync(DB, DB + '.bak');
  fs.writeFileSync(DB + '.tmp', JSON.stringify(db, null, 2));
  fs.renameSync(DB + '.tmp', DB);
}

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function serveFile(res, root, name) {
  const file = path.join(root, name);
  if (!file.startsWith(root + path.sep)) return send(res, 404, { error: 'Not found' });
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, { error: 'Not found' });
    send(res, 200, data, TYPES[path.extname(file)] || 'application/octet-stream');
  });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const route = decodeURIComponent(url.pathname);

  // Stops other websites from reaching a localhost server through DNS rebinding.
  if (HOST === '127.0.0.1' && !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) {
    return send(res, 403, { error: 'Forbidden' });
  }

  if (route === '/api/state' && req.method === 'GET') return send(res, 200, load());

  if (route === '/api/state' && req.method === 'PUT') {
    if (req.headers['content-type'] !== 'application/json') return send(res, 415, { error: 'JSON only' });
    const next = JSON.parse(await readBody(req, 20e6));
    if (!next || !Array.isArray(next.categories)) return send(res, 400, { error: 'Bad data' });
    const current = load();
    if (next.version !== current.version) return send(res, 409, { version: current.version });
    store({ version: current.version + 1, categories: next.categories });
    return send(res, 200, { version: current.version + 1 });
  }

  if (route === '/api/upload' && req.method === 'POST') {
    const ext = IMAGE_EXT[req.headers['content-type']];
    if (!ext) return send(res, 415, { error: 'Images only' });
    const body = await readBody(req, 10e6);
    const name = crypto.randomBytes(12).toString('hex') + ext;
    fs.writeFileSync(path.join(IMAGES, name), body);
    return send(res, 200, { url: '/images/' + name });
  }

  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
  if (route.startsWith('/images/')) return serveFile(res, IMAGES, route.slice('/images/'.length));
  serveFile(res, PUBLIC, route === '/' ? 'index.html' : route.slice(1));
}

load();
http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) send(res, err.status || 500, { error: err.message });
  });
}).listen(PORT, HOST, () => console.log(`RankAnything running at http://${HOST}:${PORT}`));
