#!/usr/bin/env node
// Усе однією командою без Docker: PostgreSQL + Redis → міграції → web, api, worker.
import { fork, spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const children = [];

function stop(code = 0) {
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 1500);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

const services = fork(path.join(root, 'scripts', 'dev-services.mjs'), {
  cwd: root,
  stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
});
children.push(services);
services.on('exit', (code) => {
  if (code) stop(code);
});

services.on('message', (message) => {
  if (message !== 'ready') return;

  // Клієнт Prisma і міграції (безпечно запускати щоразу).
  for (const args of [['--filter', '@ws/db', 'generate'], ['db:deploy']]) {
    const result = spawnSync(pnpm, args, { cwd: root, stdio: 'inherit' });
    if (result.status !== 0) return stop(result.status ?? 1);
  }

  const dev = spawn(pnpm, ['turbo', 'run', 'dev'], { cwd: root, stdio: 'inherit' });
  children.push(dev);
  dev.on('exit', (code) => stop(code ?? 0));
});
