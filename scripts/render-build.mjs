import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const serverDir = path.join(rootDir, 'server');
const webDir = path.join(rootDir, 'web');

const isPostInstall = process.argv.includes('--postinstall');
const hasServerDeps = fs.existsSync(path.join(serverDir, 'node_modules', 'express', 'package.json'));
const hasWebDist = fs.existsSync(path.join(webDir, 'dist', 'index.html'));

if (isPostInstall && !process.env.RENDER && hasServerDeps && hasWebDist) {
  console.log('[Build] Dependencies and web/dist already ready locally.');
  process.exit(0);
}

function run(cmd, args, cwd, envOverride = {}) {
  console.log(`\n[Build] (${path.basename(cwd)}) ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...envOverride },
  });
  if (res.status !== 0) {
    console.error(`[Build] Failed: ${cmd} ${args.join(' ')} (exit ${res.status})`);
    process.exit(res.status || 1);
  }
}

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

// 1. Install backend production dependencies (express, pg, pglite, ws, etc.)
if (!fs.existsSync(path.join(serverDir, 'node_modules', 'express', 'package.json')) || !isPostInstall || process.env.RENDER) {
  run(npmCmd, ['install', '--omit=dev', '--no-audit', '--no-fund'], serverDir);
}

// 2. Install frontend build deps (force include devDeps even when NODE_ENV=production on Render)
const webEnv = {
  NODE_ENV: 'development',
  npm_config_production: 'false',
  npm_config_omit: '',
  YARN_PRODUCTION: 'false',
};
if (!fs.existsSync(path.join(webDir, 'dist', 'index.html')) || !isPostInstall || process.env.RENDER) {
  run(npmCmd, ['install', '--include=dev', '--no-audit', '--no-fund'], webDir, webEnv);
  run(npmCmd, ['run', 'build'], webDir, webEnv);
}

console.log('\n[Build] CupidConnect server dependencies and web/dist are ready!\n');
