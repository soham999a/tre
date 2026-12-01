#!/usr/bin/env node
/**
 * Local Data Ops helper service.
 *
 * Why this exists: the browser UI is a static Vite app. A browser cannot
 * schedule downloads or rewrite local replay files, so this tiny local-only
 * Node service exposes status + refresh endpoints that the UI can call.
 *
 * It uses only Node built-ins. It binds 127.0.0.1 so it is not reachable from
 * the network. It never touches broker credentials, accounts or order APIs.
 *
 * Endpoints:
 *   GET  /healthz
 *   GET  /api/data-ops/status   -> latest public/data/data-ops-status.json
 *   GET  /api/data-ops/log      -> tail of data/data-ops/last-run.log
 *   POST /api/data-ops/run      -> run scripts/data-ops.py (body: {"rebuild":true})
 */

import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATUS_FILE = path.join(ROOT, 'public', 'data', 'data-ops-status.json');
const LOG_FILE = path.join(ROOT, 'data', 'data-ops', 'last-run.log');
const RUNNER = path.join(ROOT, 'scripts', 'data-ops.py');
const PORT = Number(process.env.DATA_OPS_PORT || 3100);
const HOST = process.env.DATA_OPS_HOST || '127.0.0.1';
const PYTHON = process.env.DATA_OPS_PYTHON || process.env.PYTHON || 'python';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let currentRun = null;
let lastResult = null;

function send(res, code, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readStatus() {
  try {
    const text = await readFile(STATUS_FILE, 'utf8');
    return JSON.parse(text);
  } catch (error) {
    return {
      state: 'unknown',
      stale: true,
      note: 'No status file yet. Run the Data Ops refresh from this panel.',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function readLog() {
  try {
    const info = await stat(LOG_FILE);
    const maxBytes = 32 * 1024;
    const text = await readFile(LOG_FILE, 'utf8');
    const trimmed = text.length > maxBytes ? text.slice(-maxBytes) : text;
    return { exists: true, bytes: info.size, log: trimmed, truncated: text.length > maxBytes };
  } catch {
    return { exists: false, bytes: 0, log: '', truncated: false };
  }
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 10_000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function runDataOps({ rebuild }) {
  return new Promise((resolve) => {
    const args = [RUNNER];
    if (rebuild) args.push('--rebuild');
    args.push('--reason', rebuild ? 'ui-refresh-rebuild' : 'ui-refresh-check');

    const child = spawn(PYTHON, args, { cwd: ROOT, windowsHide: true });
    let stdout = '';
    let stderr = '';
    const startedAt = Date.now();

    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

    const timer = setTimeout(() => {
      child.kill();
      stderr += '\nKilled after 20 minutes.';
    }, 20 * 60 * 1000);

    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ ok: false, exitCode: null, durationMs: Date.now() - startedAt, error: `Could not start ${PYTHON}: ${error.message}`, stdout, stderr });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, exitCode: code, durationMs: Date.now() - startedAt, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  try {
    if (req.method === 'GET' && url.pathname === '/healthz') {
      return send(res, 200, { ok: true, service: 'data-ops', busy: Boolean(currentRun), port: PORT });
    }

    if (req.method === 'GET' && url.pathname === '/api/data-ops/status') {
      const status = await readStatus();
      return send(res, 200, { ...status, busy: Boolean(currentRun), lastResult });
    }

    if (req.method === 'GET' && url.pathname === '/api/data-ops/log') {
      return send(res, 200, await readLog());
    }

    if (req.method === 'POST' && url.pathname === '/api/data-ops/run') {
      if (currentRun) {
        return send(res, 409, { ok: false, error: 'A Data Ops run is already in progress.', startedAt: currentRun.startedAt });
      }
      const body = await readBody(req);
      const rebuild = Boolean(body.rebuild);
      currentRun = { startedAt: new Date().toISOString(), rebuild };
      console.log(`[data-ops] run started rebuild=${rebuild}`);

      // Let the UI poll status while the run proceeds.
      send(res, 202, { ok: true, state: 'running', startedAt: currentRun.startedAt, rebuild });

      runDataOps({ rebuild }).then(async (result) => {
        lastResult = result;
        currentRun = null;
        console.log(`[data-ops] run finished ok=${result.ok} exit=${result.exitCode} in ${result.durationMs}ms`);
        // Give the runner a moment to flush the status file.
        await sleep(150);
      });
      return;
    }

    return send(res, 404, { ok: false, error: 'Not found' });
  } catch (error) {
    return send(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[data-ops] local helper on http://${HOST}:${PORT}`);
  console.log('[data-ops] offline research only: no broker, no orders, no live feed.');
});
