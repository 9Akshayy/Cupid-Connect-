import express from 'express';
import http from 'http';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { config, hasTurnRelay } from './config.js';
import { initDb, closeDb, getDbMode } from './db/index.js';
import { seedDatabase } from './db/seed.js';
import { attachSignalingServer, recoverOrphanedCalls } from './ws/signaling.js';
import { isPushConfigured } from './services/notifications.js';
import { logger } from './utils/logger.js';

import authRoutes from './routes/auth.js';
import profileRoutes from './routes/profiles.js';
import subscriptionRoutes from './routes/subscriptions.js';
import walletRoutes from './routes/wallet.js';
import callRoutes from './routes/calls.js';
import femaleRoutes from './routes/female.js';
import adminRoutes from './routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  })
);
const allowedOrigins = new Set([
  ...config.corsOrigins,
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
]);
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || config.nodeEnv !== 'production' || config.corsOrigins.length === 0 || allowedOrigins.has(origin)) {
        return cb(null, true);
      }
      if (/^http:\/\/localhost(:\d+)?$|^http:\/\/127\.0\.0\.1(:\d+)?$|^https:\/\/.*\.onrender\.com$/.test(origin)) {
        return cb(null, true);
      }
      return cb(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
  })
);
let totalApiErrors = 0;
let totalRequests = 0;
let slowRequests = 0;
let status5xx = 0;
const latencyRing = [];

app.set('getApiErrorCount', () => totalApiErrors);
app.set('getPerfMetrics', () => {
  const sorted = [...latencyRing].sort((a, b) => a - b);
  const avg = sorted.length ? Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length) : 0;
  const p95 = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] : 0;
  return { totalRequests, slowRequests, status5xx, avgLatencyMs: avg, p95LatencyMs: p95 };
});

// Request latency & error monitoring middleware (never logs bodies/tokens/PII)
app.use((req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => {
    if (req.path === '/api/health') return;
    const ms = Date.now() - t0;
    totalRequests++;
    if (ms > 500) slowRequests++;
    if (res.statusCode >= 500) status5xx++;
    latencyRing.push(ms);
    if (latencyRing.length > 500) latencyRing.shift();
  });
  next();
});

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));

fs.mkdirSync(config.uploadsDir, { recursive: true });
app.use('/uploads', express.static(config.uploadsDir));

// Health & Lightweight Production Monitoring Endpoint (no private user data exposed)
app.get('/api/health', (_req, res) => {
  const mem = process.memoryUsage();
  const callMetrics = app.get('getCallMetrics')?.() || {};
  const perf = app.get('getPerfMetrics')?.() || {};
  res.json({
    ok: true,
    service: 'cupidconnect-api',
    env: config.nodeEnv,
    dbMode: getDbMode(),
    paymentMode: config.isRazorpayLive ? 'razorpay_live' : 'sandbox_hmac_verified',
    hasTurnRelay: hasTurnRelay(),
    pushConfigured: isPushConfigured(),
    uptimeSec: Math.round(process.uptime()),
    memoryMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
    liveCalls: app.get('getLiveCallCount')?.() || 0,
    connectedSockets: app.get('getConnectedSocketCount')?.() || 0,
    apiErrors: totalApiErrors,
    perf,
    callsAttempted: callMetrics.attempted || 0,
    callsFailed: callMetrics.failed || 0,
    timestamp: new Date().toISOString(),
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/profiles', profileRoutes);
app.use('/api/subscriptions', subscriptionRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/calls', callRoutes);
app.use('/api/female', femaleRoutes);
app.use('/api/admin', adminRoutes);

// Serve built frontend in production if present
const webDist = path.resolve(__dirname, '../../web/dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws') || req.path.startsWith('/uploads')) {
      return next();
    }
    res.sendFile(path.join(webDist, 'index.html'));
  });
}

// Global error handler
app.use((err, req, res, _next) => {
  totalApiErrors++;
  logger.error('api_error', { path: req.path, method: req.method, message: err?.message || String(err) });
  if (err.code === 'LIMIT_FILE_SIZE' || /Only JPG|Invalid|CORS/i.test(err.message || '')) {
    return res.status(400).json({ error: err.message || 'Invalid upload or request' });
  }
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

async function bootstrap() {
  await initDb();
  await seedDatabase();
  const recovered = await recoverOrphanedCalls();
  if (recovered > 0) {
    logger.warn('orphaned_calls_recovered', { count: recovered });
  }

  const server = http.createServer(app);
  const wss = attachSignalingServer(server, app);

  const shutdown = async (signal) => {
    logger.info('server_shutdown_start', { signal });
    try { wss.close(); } catch {}
    server.close(async () => {
      await closeDb();
      logger.info('server_shutdown_complete', { signal });
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    totalApiErrors++;
    logger.error('unhandled_rejection', { message: reason?.message || String(reason) });
  });
  process.on('uncaughtException', (err) => {
    totalApiErrors++;
    logger.error('uncaught_exception', { message: err?.message || String(err) });
  });

  server.listen(config.port, '0.0.0.0', () => {
    console.log(`\n✨ CupidConnect Platform Server running on http://0.0.0.0:${config.port}`);
    console.log(`   DB Engine: ${getDbMode() === 'postgres' ? 'PostgreSQL (DATABASE_URL)' : 'Embedded PostgreSQL (PGlite)'}`);
    console.log(`   Payments:  ${config.isRazorpayLive ? 'Razorpay Live' : 'HMAC-Verified Sandbox Mode'}`);
    console.log(`   TURN:      ${hasTurnRelay() ? 'Configured' : 'STUN-only (set TURN_URLS for 4G/5G NAT)'}`);
    console.log(`   Push FCM:  ${isPushConfigured() ? 'Configured' : 'In-App/Web Only (set FCM_SERVER_KEY for closed-app push)'}`);
    console.log(`   WebSocket: ws://localhost:${config.port}/ws\n`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start CupidConnect server:', err);
  process.exit(1);
});
