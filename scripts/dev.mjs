#!/usr/bin/env node
/**
 * Dev launcher: starts the local Data Ops helper and Vite together.
 *
 * The UI keeps working if the helper is down (it falls back to the last
 * published status JSON), but the refresh button needs the helper.
 *
 * Offline research only. No broker, orders, live feed or paid data.
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const children = [];

function start(label, args, options = {}) {
  const child = spawn(process.execPath, args, { cwd: ROOT, stdio: 'inherit', ...options });
  child.on('exit', (code) => {
    if (code !== 0 && code !== null) console.error(`[dev] ${label} exited with code ${code}`);
    if (label === 'vite') shutdown(code ?? 0);
  });
  child.on('error', (error) => {
    console.error(`[dev] ${label} failed: ${error.message}`);
  });
  children.push({ label, child });
  return child;
}

let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const { child } of children) {
    if (!child.killed) {
      try { child.kill(); } catch { /* ignore */ }
    }
  }
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

start('data-ops', [path.join(ROOT, 'scripts', 'data-ops-server.mjs')]);
start('vite', [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '0.0.0.0', '--port', '3000'], { env: { ...process.env } });
