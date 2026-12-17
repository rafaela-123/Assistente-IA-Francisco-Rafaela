/**
 * Servidor de Produção Simulada da Olura (Node.js 22 nativo, zero dependências externas)
 * Controles OWASP: Security Headers, CSRF Origin check, Rate-Limit por IP,
 * Limite de corpo em streaming (16 KB), Sessão isolada (HttpOnly/SameSite=Strict),
 * Persistência relacional SQLite (node:sqlite em data/), Healthcheck (/health),
 * CSAT/Métricas (/api/csat, /api/metrics) e logs estruturados sem PII.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { OluraStore } from './db.mjs';
import { OluraEngine, createInitialTasks, detectSensitiveData, inferContexto } from './olura-engine.mjs';
import { buildRoutineGraph } from './graph-engine.mjs';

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
const PORT = Number(process.env.OLURA_PORT || process.env.PORT || 3030);
const MAX_BODY_BYTES = Number(process.env.OLURA_MAX_BODY_BYTES || 16 * 1024);
const MAX_MESSAGE_CHARS = 1200;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = Number(process.env.OLURA_RATE_LIMIT_MAX || 30);
const DATA_DIR = path.resolve(process.env.OLURA_DATA_DIR || path.join(ROOT_DIR, 'data'));
const TRUST_PROXY = process.env.OLURA_TRUST_PROXY === '1';

const STARTED_AT = Date.now();
const rateLimitStore = new Map();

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
  const rawHost = TRUST_PROXY ? req.headers['x-forwarded-host'] || req.headers.host : req.headers.host;
  const host = rawHost ? String(rawHost).split(',')[0].trim() : '';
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
  const store = new OluraStore(DATA_DIR);
  const sessions = new Map();

  function getOrCreateSession(req) {
    const cookies = parseCookies(req.headers.cookie || '');
    let sid = cookies.olura_sid;
    let isNew = false;

    if (!sid || !/^[a-f0-9]{32}$/.test(sid)) {
      sid = crypto.randomBytes(16).toString('hex');
      isNew = true;
    }

    if (!sessions.has(sid)) {
      const saved = store.loadSession(sid);
      if (saved) {
        const eng = new OluraEngine({
          sessionId: `sess-${sid.slice(0, 8)}`,
          initialTasks: saved.tasks.length > 0 ? saved.tasks : createInitialTasks(),
          brainNodes: saved.brainNodes || [],
          pendingSlot: saved.pendingSlot || null,
        });
        eng.auditLogs = saved.auditLogs || [];
        eng.history = Array.isArray(saved.history) ? saved.history : [];
        eng.fallbackCount = saved.fallbackCount || 0;
        eng.pendingConfirmation = saved.pendingConfirmation || null;
        sessions.set(sid, eng);
      } else {
        const eng = new OluraEngine({
          sessionId: `sess-${sid.slice(0, 8)}`,
          initialTasks: createInitialTasks(),
        });
        store.saveSession(sid, eng);
        sessions.set(sid, eng);
      }
    }

    return { sid, isNew, engine: sessions.get(sid) };
  }

  const server = http.createServer(async (req, res) => {
    const reqStart = Date.now();
    const forwardedIp = TRUST_PROXY ? req.headers['x-forwarded-for'] : '';
    const clientIp = forwardedIp
      ? String(forwardedIp).split(',')[0].trim()
      : (req.socket?.remoteAddress || '127.0.0.1').replace(/^::ffff:/, '');

    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);

      // Healthcheck (produção / container / CI)
      if (req.method === 'GET' && url.pathname === '/health') {
        return sendJson(res, 200, {
          status: 'ok',
          service: 'olura-assistente-ia',
          env: APP_ENV,
          storage: 'sqlite',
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
      const isHttps = req.headers['x-forwarded-proto'] === 'https' || process.env.OLURA_COOKIE_SECURE === '1';
      const cookieHeaders = isNew
        ? { 'Set-Cookie': `olura_sid=${sid}; HttpOnly; SameSite=Strict; Path=/${isHttps ? '; Secure' : ''}` }
        : {};

      if (req.method === 'GET' && url.pathname === '/api/state') {
        return sendJson(
          res,
          200,
          {
            env: APP_ENV,
            ready: Boolean(process.env.GROQ_API_KEY && process.env.GEMINI_API_KEY),
            tasks: engine.tasks,
            brainNodes: engine.brainNodes,
            graph: buildRoutineGraph(engine.tasks, engine.brainNodes),
            auditLogs: engine.auditLogs.slice(-20),
          },
          cookieHeaders
        );
      }

      if (req.method === 'GET' && url.pathname === '/api/metrics') {
        return sendJson(res, 200, store.getMetrics(sid), cookieHeaders);
      }

      if (req.method === 'GET' && url.pathname === '/api/graph') {
        return sendJson(
          res,
          200,
          {
            graph: buildRoutineGraph(engine.tasks, engine.brainNodes),
            brainNodes: engine.brainNodes,
          },
          cookieHeaders
        );
      }

      if (req.method === 'POST' && url.pathname === '/api/brain') {
        const parsed = await readJsonBody(req);
        const text = typeof parsed.text === 'string' ? parsed.text.trim() : '';
        if (!text || text.length > 500) {
          return sendJson(
            res,
            400,
            { error: 'Envie uma ideia com 1 a 500 caracteres para o Segundo Cérebro.' },
            cookieHeaders
          );
        }
        if (detectSensitiveData(text)) {
          return sendJson(
            res,
            400,
            { error: 'Bloqueado pela LGPD (RN01): não armazene CPF, senhas ou dados bancários no Segundo Cérebro.' },
            cookieHeaders
          );
        }
        const node = engine.addBrainIdea(text, Array.isArray(parsed.tags) ? parsed.tags : []);
        store.saveSession(sid, engine);
        logEvent('info', 'brain_idea_captured', { session: engine.sessionId, id: node.id });
        return sendJson(
          res,
          201,
          {
            ok: true,
            node,
            brainNodes: engine.brainNodes,
            graph: buildRoutineGraph(engine.tasks, engine.brainNodes),
          },
          cookieHeaders
        );
      }

      if (req.method === 'POST' && url.pathname === '/api/brain/convert') {
        const parsed = await readJsonBody(req);
        const ideaId = typeof parsed.ideaId === 'string' ? parsed.ideaId.trim() : '';
        const idea = engine.brainNodes.find((b) => b.id === ideaId && b.status !== 'converted');
        if (!idea) {
          return sendJson(res, 404, { error: 'Ideia não encontrada no Segundo Cérebro.' }, cookieHeaders);
        }
        idea.status = 'converted';
        const nextNum =
          engine.tasks.reduce((max, t) => Math.max(max, Number(String(t.id).replace(/\D/g, '')) || 0), 0) + 1;
        const task = {
          id: `t${nextNum}`,
          titulo: idea.rawInput.slice(0, 120),
          data: 'esta semana',
          horario: null,
          prioridade: 'normal',
          contexto: inferContexto(idea.rawInput),
          status: 'pendente',
        };
        engine.tasks.push(task);
        store.saveSession(sid, engine);
        logEvent('info', 'brain_idea_converted', { session: engine.sessionId, ideaId, taskId: task.id });
        return sendJson(
          res,
          200,
          {
            ok: true,
            task,
            tasks: engine.tasks,
            brainNodes: engine.brainNodes,
            graph: buildRoutineGraph(engine.tasks, engine.brainNodes),
          },
          cookieHeaders
        );
      }

      if (req.method === 'POST' && url.pathname === '/api/brain/delete') {
        const parsed = await readJsonBody(req);
        const ideaId = typeof parsed.ideaId === 'string' ? parsed.ideaId.trim() : '';
        const beforeLen = engine.brainNodes.length;
        engine.brainNodes = engine.brainNodes.filter((b) => b.id !== ideaId);
        if (engine.brainNodes.length === beforeLen) {
          return sendJson(res, 404, { error: 'Ideia não encontrada no Segundo Cérebro.' }, cookieHeaders);
        }
        store.saveSession(sid, engine);
        logEvent('info', 'brain_idea_deleted', { session: engine.sessionId, ideaId });
        return sendJson(
          res,
          200,
          {
            ok: true,
            brainNodes: engine.brainNodes,
            graph: buildRoutineGraph(engine.tasks, engine.brainNodes),
          },
          cookieHeaders
        );
      }

      if (req.method === 'POST' && url.pathname === '/api/csat') {
        const parsed = await readJsonBody(req);
        const score = Number(parsed.score);
        if (!Number.isInteger(score) || score < 1 || score > 5) {
          return sendJson(res, 400, { error: 'Nota CSAT deve ser um número inteiro entre 1 e 5.' }, cookieHeaders);
        }
        let comment = typeof parsed.comment === 'string' ? parsed.comment.trim().slice(0, 280) : '';
        if (comment && detectSensitiveData(comment)) {
          comment = '[removido por LGPD]';
        }
        store.addCsat(sid, score, comment);
        const metrics = store.getMetrics(sid);
        logEvent('info', 'csat_recorded', { session: engine.sessionId, score });
        return sendJson(res, 201, { ok: true, metrics }, cookieHeaders);
      }

      if (req.method === 'POST' && url.pathname === '/api/reset') {
        const parsed = await readJsonBody(req).catch(() => ({}));
        const isHardReset = Boolean(parsed && parsed.hard === true);

        engine.history = [];
        engine.fallbackCount = 0;
        engine.pendingConfirmation = null;
        engine.pendingSlot = null;

        if (isHardReset) {
          engine.tasks = createInitialTasks();
          engine.brainNodes = [];
          engine.auditLogs = [];
          store.resetSession(sid, engine.tasks, true);
        } else {
          store.startNewConversation(sid);
        }

        return sendJson(
          res,
          200,
          {
            ok: true,
            hard: isHardReset,
            tasks: engine.tasks,
            brainNodes: engine.brainNodes,
            graph: buildRoutineGraph(engine.tasks, engine.brainNodes),
          },
          cookieHeaders
        );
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
        store.saveSession(sid, engine);

        logEvent('info', 'chat_turn', {
          session: engine.sessionId,
          intent: result.audit.intent,
          provedor: result.audit.provedor,
          status: result.audit.status,
          latencia_ms: result.audit.latencia_ms,
        });

        return sendJson(
          res,
          200,
          {
            ...result,
            brainNodes: engine.brainNodes,
            graph: buildRoutineGraph(engine.tasks, engine.brainNodes),
          },
          cookieHeaders
        );
      }

      if (req.method === 'GET' && (url.pathname === '/slides' || url.pathname === '/apresentacao')) {
        const slidesPath = path.resolve(ROOT_DIR, 'docs/apresentacao/slides_olura.html');
        if (fs.existsSync(slidesPath)) {
          applySecurityHeaders(res, false);
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          return fs.createReadStream(slidesPath).pipe(res);
        }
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

  server.on('close', () => store.close());
  return server;
}

export function startServer() {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    logEvent('info', 'server_started', { host: HOST, port: PORT, env: APP_ENV, storage: 'sqlite' });
  });

  const shutdown = (signal) => {
    logEvent('info', 'server_shutdown', { signal });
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
