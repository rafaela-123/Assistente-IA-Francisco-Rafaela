/**
 * Servidor de Produção Simulada da Olura (Node.js 22 nativo, zero dependências externas)
 * Controles OWASP: Security Headers, CSRF Origin check, Rate-Limit por IP,
 * Limite de corpo em streaming (16 KB), Sessão isolada (HttpOnly/SameSite=Strict),
 * Persistência atômica em JSON (data/), Healthcheck (/health) e logs estruturados sem PII.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { OluraEngine, createInitialTasks } from './olura-engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(ROOT_DIR, '.env'));

const APP_ENV = process.env.APP_ENV || process.env.NODE_ENV || 'development';
const HOST = process.env.OLURA_HOST || '127.0.0.1';
const PORT = Number(process.env.OLURA_PORT || 3030);
const MAX_BODY_BYTES = Number(process.env.OLURA_MAX_BODY_BYTES || 16 * 1024);
const MAX_MESSAGE_CHARS = 1200;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = Number(process.env.OLURA_RATE_LIMIT_MAX || 30);
const DATA_DIR = path.resolve(process.env.OLURA_DATA_DIR || path.join(ROOT_DIR, 'data'));
const STATE_FILE = path.join(DATA_DIR, 'olura-state.json');

const STARTED_AT = Date.now();
const rateLimitStore = new Map();
const sessions = new Map();

function logEvent(level, event, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    env: APP_ENV,
    event,
    ...meta,
  };
  process.stdout.write(JSON.stringify(entry) + '\n');
}

function loadPersistedState() {
  try {
    if (!fs.existsSync(STATE_FILE)) return {};
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function savePersistedState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const snapshot = {};
    for (const [sid, eng] of sessions.entries()) {
      snapshot[sid] = {
        tasks: eng.tasks,
        auditLogs: eng.auditLogs.slice(-50),
      };
    }
    const tmpFile = `${STATE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmpFile, STATE_FILE);
  } catch (err) {
    logEvent('error', 'state_persist_failed', { reason: err.code || 'write_error' });
  }
}

const persistedAll = loadPersistedState();

function parseCookies(cookieHeader = '') {
  const map = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) map[k] = v;
  }
  return map;
}

function getOrCreateSession(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  let sid = cookies.olura_sid;
  let isNew = false;

  if (!sid || !/^[a-f0-9]{32}$/.test(sid)) {
    sid = crypto.randomBytes(16).toString('hex');
    isNew = true;
  }

  if (!sessions.has(sid)) {
    const saved = persistedAll[sid];
    const eng = new OluraEngine({
      sessionId: `sess-${sid.slice(0, 8)}`,
      initialTasks: saved?.tasks || createInitialTasks(),
    });
    if (Array.isArray(saved?.auditLogs)) {
      eng.auditLogs = saved.auditLogs;
    }
    sessions.set(sid, eng);
  }

  return { sid, isNew, engine: sessions.get(sid) };
}

function applySecurityHeaders(res, isApi = false) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  if (isApi) {
    res.setHeader('Cache-Control', 'no-store');
  }
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  applySecurityHeaders(res, true);
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function validateOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // chamadas same-origin / CLI sem Origin
  const host = req.headers.host;
  if (!host) return false;
  return origin === `http://${host}` || origin === `https://${host}`;
}

function checkRateLimit(ip) {
  const now = Date.now();
  const rec = rateLimitStore.get(ip);
  if (!rec || now - rec.windowStart > RATE_LIMIT_WINDOW_MS) {
    rateLimitStore.set(ip, { windowStart: now, count: 1 });
    return { allowed: true, remaining: RATE_LIMIT_MAX - 1 };
  }
  if (rec.count >= RATE_LIMIT_MAX) {
    const retryAfterSec = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - rec.windowStart)) / 1000));
    return { allowed: false, retryAfterSec };
  }
  rec.count += 1;
  return { allowed: true, remaining: RATE_LIMIT_MAX - rec.count };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        const err = new Error('PAYLOAD_TOO_LARGE');
        err.statusCode = 413;
        req.destroy();
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('INVALID_JSON');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', (err) => reject(err));
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

export function createServer() {
  return http.createServer(async (req, res) => {
    const reqStart = Date.now();
    const clientIp = (req.socket?.remoteAddress || '127.0.0.1').replace(/^::ffff:/, '');

    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);

      // Healthcheck (produção / container / CI)
      if (req.method === 'GET' && url.pathname === '/health') {
        return sendJson(res, 200, {
          status: 'ok',
          service: 'olura-assistente-ia',
          env: APP_ENV,
          uptime_s: Math.floor((Date.now() - STARTED_AT) / 1000),
          providers_configured: {
            groq: Boolean(process.env.GROQ_API_KEY),
            gemini: Boolean(process.env.GEMINI_API_KEY),
          },
        });
      }

      // Proteção CSRF em requisições POST
      if (req.method === 'POST' && !validateOrigin(req)) {
        logEvent('warn', 'csrf_origin_blocked', { path: url.pathname, ip: clientIp });
        return sendJson(res, 403, { error: 'Origem não autorizada (proteção CSRF).' });
      }

      const { sid, isNew, engine } = getOrCreateSession(req);
      const cookieHeaders = isNew
        ? { 'Set-Cookie': `olura_sid=${sid}; HttpOnly; SameSite=Strict; Path=/` }
        : {};

      if (req.method === 'GET' && url.pathname === '/api/state') {
        return sendJson(
          res,
          200,
          {
            env: APP_ENV,
            ready: Boolean(process.env.GROQ_API_KEY && process.env.GEMINI_API_KEY),
            tasks: engine.tasks,
            auditLogs: engine.auditLogs.slice(-20),
          },
          cookieHeaders
        );
      }

      if (req.method === 'POST' && url.pathname === '/api/reset') {
        engine.tasks = createInitialTasks();
        engine.auditLogs = [];
        engine.fallbackCount = 0;
        engine.pendingConfirmation = null;
        savePersistedState();
        return sendJson(res, 200, { ok: true, tasks: engine.tasks }, cookieHeaders);
      }

      if (req.method === 'POST' && url.pathname === '/api/chat') {
        const rl = checkRateLimit(clientIp);
        if (!rl.allowed) {
          logEvent('warn', 'rate_limit_exceeded', { ip: clientIp, path: '/api/chat' });
          return sendJson(
            res,
            429,
            { error: 'Muitas requisições em pouco tempo. Aguarde alguns segundos e tente novamente.' },
            { ...cookieHeaders, 'Retry-After': String(rl.retryAfterSec) }
          );
        }

        const parsed = await readJsonBody(req);
        const message = typeof parsed.message === 'string' ? parsed.message.trim() : '';
        if (!message) {
          return sendJson(res, 400, { error: 'Envie uma mensagem não vazia.' }, cookieHeaders);
        }
        if (message.length > MAX_MESSAGE_CHARS) {
          return sendJson(
            res,
            400,
            { error: `Mensagem excede o limite máximo de ${MAX_MESSAGE_CHARS} caracteres.` },
            cookieHeaders
          );
        }

        const result = await engine.handleMessage(message, {
          simulateGeminiError: APP_ENV !== 'production' && Boolean(parsed.simulateGeminiError),
        });
        savePersistedState();

        logEvent('info', 'chat_turn', {
          session: engine.sessionId,
          intent: result.audit.intent,
          provedor: result.audit.provedor,
          status: result.audit.status,
          latencia_ms: result.audit.latencia_ms,
        });

        return sendJson(res, 200, result, cookieHeaders);
      }

      // Servir protótipo e assets estáticos (com proteção anti path-traversal)
      let relPath = url.pathname === '/' ? 'docs/prototipo/prototipo_olura.html' : url.pathname.replace(/^\/+/, '');
      if (!relPath.startsWith('docs/')) {
        relPath = path.join('docs/prototipo', relPath);
      }
      const allowedRoot = path.resolve(ROOT_DIR, 'docs/prototipo');
      const fullPath = path.resolve(ROOT_DIR, relPath);
      if (!fullPath.startsWith(allowedRoot) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        applySecurityHeaders(res, false);
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not found');
      }

      const ext = path.extname(fullPath).toLowerCase();
      applySecurityHeaders(res, false);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
    } catch (err) {
      const code = err.statusCode || 500;
      const safeMsg =
        code === 413
          ? 'Corpo da requisição excede o limite permitido (16 KB).'
          : code === 400
            ? 'JSON inválido na requisição.'
            : 'Erro interno ao processar a solicitação. Tente novamente em instantes.';
      logEvent('error', 'http_error', { code, duration_ms: Date.now() - reqStart });
      if (!res.headersSent) {
        sendJson(res, code, { error: safeMsg });
      }
    }
  });
}

export function startServer() {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    logEvent('info', 'server_started', { host: HOST, port: PORT, env: APP_ENV });
  });

  const shutdown = (signal) => {
    logEvent('info', 'server_shutdown', { signal });
    savePersistedState();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  return server;
}

// Iniciar servidor quando executado diretamente
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  startServer();
}
