import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const serverDir = path.join(rootDir, 'server');
const webDistIndex = path.join(rootDir, 'web', 'dist', 'index.html');
const expressPkg = path.join(serverDir, 'node_modules', 'express', 'package.json');

// Safety net: if Render skipped the build command or only ran default yarn, install & build automatically
if (!fs.existsSync(expressPkg) || !fs.existsSync(webDistIndex)) {
  console.log('[Start] Missing server/node_modules or web/dist — running automatic setup first...');
  const build = spawnSync(process.execPath, [path.join(__dirname, 'render-build.mjs')], {
    cwd: rootDir,
    stdio: 'inherit',
  });
  if (build.status !== 0) {
    process.exit(build.status || 1);
  }
}

console.log('[Start] Launching CupidConnect server...');
const child = spawn(process.execPath, [path.join(serverDir, 'src', 'index.js')], {
  cwd: serverDir,
  stdio: 'inherit',
  env: process.env,
});

// Forward termination signals cleanly for Render zero-downtime restarts
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => child.kill(sig));
}

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
