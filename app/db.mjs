/**
 * Persistência relacional nativa em SQLite (Node.js 22 node:sqlite — zero dependências)
 * Queries 100% parametrizadas (anti-SQL Injection) e expiração automática LGPD (TTL).
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export class OluraStore {
  constructor(dataDir) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.dbPath = path.join(dataDir, 'olura.db');
    this.db = new DatabaseSync(this.dbPath);
    this.closed = false;

    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS sessions (
        sid TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        fallback_count INTEGER NOT NULL DEFAULT 0,
        pending_confirmation TEXT,
        pending_slot TEXT,
        chat_history TEXT NOT NULL DEFAULT '[]'
      );

      CREATE TABLE IF NOT EXISTS tasks (
        sid TEXT NOT NULL,
        id TEXT NOT NULL,
        pos INTEGER NOT NULL,
        titulo TEXT NOT NULL,
        participante TEXT,
        data TEXT,
        horario TEXT,
        prioridade TEXT NOT NULL,
        contexto TEXT NOT NULL DEFAULT 'trabalho',
        status TEXT NOT NULL,
        PRIMARY KEY (sid, id),
        FOREIGN KEY (sid) REFERENCES sessions(sid) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        log_id INTEGER PRIMARY KEY AUTOINCREMENT,
        sid TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        session_id TEXT NOT NULL,
        intent TEXT,
        provedor TEXT,
        modelo TEXT,
        latencia_ms INTEGER,
        status TEXT,
        acao_executada TEXT,
        justificativa_decisao TEXT,
        FOREIGN KEY (sid) REFERENCES sessions(sid) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS csat_ratings (
        rating_id INTEGER PRIMARY KEY AUTOINCREMENT,
        sid TEXT NOT NULL,
        score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),
        comment TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS brain_nodes (
        sid TEXT NOT NULL,
        id TEXT NOT NULL,
        pos INTEGER NOT NULL,
        label TEXT NOT NULL,
        raw_input TEXT NOT NULL,
        tags TEXT NOT NULL DEFAULT '[]',
        viability_score INTEGER NOT NULL DEFAULT 80,
        status TEXT NOT NULL DEFAULT 'captured',
        created_at TEXT NOT NULL,
        PRIMARY KEY (sid, id),
        FOREIGN KEY (sid) REFERENCES sessions(sid) ON DELETE CASCADE
      );
    `);

    const sessionCols = this.db.prepare('PRAGMA table_info(sessions)').all();
    if (!sessionCols.some((c) => c.name === 'chat_history')) {
      this.db.exec("ALTER TABLE sessions ADD COLUMN chat_history TEXT NOT NULL DEFAULT '[]'");
    }
    const taskCols = this.db.prepare('PRAGMA table_info(tasks)').all();
    if (!taskCols.some((c) => c.name === 'participante')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN participante TEXT');
    }

    this.purgeExpiredSessions(7);
  }

  purgeExpiredSessions(days = 7) {
    const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
    this.db.prepare('DELETE FROM sessions WHERE updated_at < ?').run(cutoff);
  }

  loadSession(sid) {
    const row = this.db
      .prepare('SELECT sid, fallback_count, pending_confirmation, pending_slot, chat_history FROM sessions WHERE sid = ?')
      .get(sid);

    if (!row) return null;

    const tasks = this.db
      .prepare(
        'SELECT id, titulo, participante, data, horario, prioridade, contexto, status FROM tasks WHERE sid = ? ORDER BY pos ASC'
      )
      .all(sid);

    const brainRows = this.db
      .prepare(
        'SELECT id, label, raw_input, tags, viability_score, status, created_at FROM brain_nodes WHERE sid = ? ORDER BY pos ASC'
      )
      .all(sid);

    const brainNodes = brainRows.map((b) => {
      let tags = [];
      try {
        tags = b.tags ? JSON.parse(b.tags) : [];
      } catch {
        tags = [];
      }
      return {
        id: b.id,
        label: b.label,
        rawInput: b.raw_input,
        tags: Array.isArray(tags) ? tags : [],
        viabilityScore: Number(b.viability_score ?? 80),
        status: b.status || 'captured',
        createdAt: b.created_at,
      };
    });

    const auditLogs = this.db
      .prepare(
        `SELECT timestamp, session_id, intent, provedor, modelo, latencia_ms, status, acao_executada, justificativa_decisao
         FROM (
           SELECT * FROM audit_logs WHERE sid = ? ORDER BY log_id DESC LIMIT 50
         )
         ORDER BY log_id ASC`
      )
      .all(sid);

    let pendingConfirmation = null;
    let pendingSlot = null;
    let history = [];
    try {
      pendingConfirmation = row.pending_confirmation ? JSON.parse(row.pending_confirmation) : null;
    } catch {
      pendingConfirmation = null;
    }
    try {
      pendingSlot = row.pending_slot ? JSON.parse(row.pending_slot) : null;
    } catch {
      pendingSlot = null;
    }
    try {
      const parsedHist = row.chat_history ? JSON.parse(row.chat_history) : [];
      history = Array.isArray(parsedHist) ? parsedHist : [];
    } catch {
      history = [];
    }

    return {
      tasks,
      brainNodes,
      auditLogs,
      history,
      fallbackCount: Number(row.fallback_count || 0),
      pendingConfirmation,
      pendingSlot,
    };
  }

  saveSession(sid, engine) {
    const now = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO sessions (sid, created_at, updated_at, fallback_count, pending_confirmation, pending_slot, chat_history)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(sid) DO UPDATE SET
             updated_at = excluded.updated_at,
             fallback_count = excluded.fallback_count,
             pending_confirmation = excluded.pending_confirmation,
             pending_slot = excluded.pending_slot,
             chat_history = excluded.chat_history`
        )
        .run(
          sid,
          now,
          now,
          Number(engine.fallbackCount || 0),
          JSON.stringify(engine.pendingConfirmation || null),
          JSON.stringify(engine.pendingSlot || null),
          JSON.stringify(Array.isArray(engine.history) ? engine.history.slice(-12) : [])
        );

      this.db.prepare('DELETE FROM tasks WHERE sid = ?').run(sid);
      const insertTask = this.db.prepare(
        `INSERT INTO tasks (sid, id, pos, titulo, participante, data, horario, prioridade, contexto, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const tasks = Array.isArray(engine.tasks) ? engine.tasks : [];
      tasks.forEach((t, idx) => {
        insertTask.run(
          sid,
          String(t.id),
          idx,
          String(t.titulo || 'Nova tarefa'),
          t.participante ?? null,
          t.data ?? null,
          t.horario ?? null,
          String(t.prioridade || 'normal'),
          String(t.contexto || 'trabalho'),
          String(t.status || 'pendente')
        );
      });

      this.db.prepare('DELETE FROM brain_nodes WHERE sid = ?').run(sid);
      const insertBrain = this.db.prepare(
        `INSERT INTO brain_nodes (sid, id, pos, label, raw_input, tags, viability_score, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const brainNodes = Array.isArray(engine.brainNodes) ? engine.brainNodes : [];
      brainNodes.forEach((b, idx) => {
        insertBrain.run(
          sid,
          String(b.id),
          idx,
          String(b.label || ''),
          String(b.rawInput || b.label || ''),
          JSON.stringify(Array.isArray(b.tags) ? b.tags : []),
          Number(b.viabilityScore ?? 80),
          String(b.status || 'captured'),
          String(b.createdAt || now)
        );
      });

      this.db.prepare('DELETE FROM audit_logs WHERE sid = ?').run(sid);
      const insertLog = this.db.prepare(
        `INSERT INTO audit_logs (sid, timestamp, session_id, intent, provedor, modelo, latencia_ms, status, acao_executada, justificativa_decisao)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const logs = Array.isArray(engine.auditLogs) ? engine.auditLogs.slice(-50) : [];
      for (const log of logs) {
        insertLog.run(
          sid,
          String(log.timestamp || now),
          String(log.session_id || engine.sessionId || ''),
          log.intent ?? null,
          log.provedor ?? null,
          log.modelo ?? null,
          Number(log.latencia_ms || 0),
          log.status ?? null,
          log.acao_executada ?? null,
          log.justificativa_decisao ?? null
        );
      }

      this.db.exec('COMMIT');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  startNewConversation(sid) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO sessions (sid, created_at, updated_at, fallback_count, pending_confirmation, pending_slot, chat_history)
         VALUES (?, ?, ?, 0, 'null', 'null', '[]')
         ON CONFLICT(sid) DO UPDATE SET
           updated_at = excluded.updated_at,
           fallback_count = 0,
           pending_confirmation = 'null',
           pending_slot = 'null',
           chat_history = '[]'`
      )
      .run(sid, now, now);
  }

  resetSession(sid, initialTasks, clearBrain = false) {
    const now = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO sessions (sid, created_at, updated_at, fallback_count, pending_confirmation, pending_slot, chat_history)
           VALUES (?, ?, ?, 0, 'null', 'null', '[]')
           ON CONFLICT(sid) DO UPDATE SET
             updated_at = excluded.updated_at,
             fallback_count = 0,
             pending_confirmation = 'null',
             pending_slot = 'null',
             chat_history = '[]'`
        )
        .run(sid, now, now);

      this.db.prepare('DELETE FROM audit_logs WHERE sid = ?').run(sid);
      if (clearBrain) {
        this.db.prepare('DELETE FROM brain_nodes WHERE sid = ?').run(sid);
      }
      this.db.prepare('DELETE FROM tasks WHERE sid = ?').run(sid);

      const insertTask = this.db.prepare(
        `INSERT INTO tasks (sid, id, pos, titulo, participante, data, horario, prioridade, contexto, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      (initialTasks || []).forEach((t, idx) => {
        insertTask.run(
          sid,
          String(t.id),
          idx,
          String(t.titulo || 'Nova tarefa'),
          t.participante ?? null,
          t.data ?? null,
          t.horario ?? null,
          String(t.prioridade || 'normal'),
          String(t.contexto || 'trabalho'),
          String(t.status || 'pendente')
        );
      });

      this.db.exec('COMMIT');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  addCsat(sid, score, comment = '') {
    const cleanScore = Number(score);
    if (!Number.isInteger(cleanScore) || cleanScore < 1 || cleanScore > 5) {
      throw new Error('INVALID_CSAT_SCORE');
    }
    this.db
      .prepare('INSERT INTO csat_ratings (sid, score, comment, created_at) VALUES (?, ?, ?, ?)')
      .run(sid, cleanScore, String(comment || '').slice(0, 280), new Date().toISOString());
  }

  getMetrics(sid) {
    const sessionLogs = this.db
      .prepare('SELECT intent, provedor, latencia_ms, status FROM audit_logs WHERE sid = ?')
      .all(sid);

    const totalSession = sessionLogs.length;
    const sumLatencySession = sessionLogs.reduce((acc, l) => acc + Number(l.latencia_ms || 0), 0);
    const fallbackSession = sessionLogs.filter((l) => l.status === 'fallback').length;
    const fcrSession = sessionLogs.filter((l) => l.intent !== 'ajuda_fallback' && l.status !== 'handoff').length;

    const byProvider = { groq: 0, gemini: 0, regra_fixa: 0 };
    for (const l of sessionLogs) {
      const p = String(l.provedor || '');
      if (/^regra_fixa/i.test(p)) {
        byProvider.regra_fixa += 1;
      } else if (/gemini/i.test(p)) {
        byProvider.gemini += 1;
      } else if (/groq/i.test(p)) {
        byProvider.groq += 1;
      } else {
        byProvider.regra_fixa += 1;
      }
    }

    const globalRow = this.db
      .prepare(
        `SELECT
           COUNT(*) AS total_turns,
           AVG(latencia_ms) AS avg_latency_ms,
           SUM(CASE WHEN status = 'fallback' THEN 1 ELSE 0 END) AS fallback_count
         FROM audit_logs`
      )
      .get();

    const csatRow = this.db
      .prepare('SELECT COUNT(*) AS csat_count, AVG(score) AS csat_avg FROM csat_ratings')
      .get();

    const totalGlobal = Number(globalRow?.total_turns || 0);
    const csatCount = Number(csatRow?.csat_count || 0);

    return {
      session: {
        total_turns: totalSession,
        avg_latency_ms: totalSession ? Math.round(sumLatencySession / totalSession) : 0,
        fallback_rate_pct: totalSession ? Number(((fallbackSession / totalSession) * 100).toFixed(1)) : 0,
        fcr_rate_pct: totalSession ? Number(((fcrSession / totalSession) * 100).toFixed(1)) : 0,
        by_provider: byProvider,
      },
      global: {
        total_turns: totalGlobal,
        avg_latency_ms: totalGlobal ? Math.round(Number(globalRow.avg_latency_ms || 0)) : 0,
        fallback_rate_pct: totalGlobal
          ? Number(((Number(globalRow.fallback_count || 0) / totalGlobal) * 100).toFixed(1))
          : 0,
        csat_avg: csatCount ? Number(Number(csatRow.csat_avg).toFixed(1)) : 0,
        csat_count: csatCount,
      },
    };
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.db.close();
    } catch {
      // ignore if already closed
    }
  }
}
