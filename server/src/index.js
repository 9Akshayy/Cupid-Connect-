import express from 'express';
import http from 'http';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { config } from './config.js';
import { initDb, getDbMode } from './db/index.js';
import { seedDatabase } from './db/seed.js';
import { attachSignalingServer } from './ws/signaling.js';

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
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));

fs.mkdirSync(config.uploadsDir, { recursive: true });
app.use('/uploads', express.static(config.uploadsDir));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'cupidconnect-api',
    dbMode: getDbMode(),
    paymentMode: config.isRazorpayLive ? 'razorpay_live' : 'sandbox_hmac_verified',
    liveCalls: app.get('getLiveCallCount')?.() || 0,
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
app.use((err, _req, res, _next) => {
  console.error('[API Error]', err);
  if (err.code === 'LIMIT_FILE_SIZE' || /Only JPG|Invalid/i.test(err.message || '')) {
    return res.status(400).json({ error: err.message || 'Invalid upload or request' });
  }
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

async function bootstrap() {
  await initDb();
  await seedDatabase();

  const server = http.createServer(app);
  attachSignalingServer(server, app);

  server.listen(config.port, '0.0.0.0', () => {
    console.log(`\n✨ CupidConnect Platform Server running on http://0.0.0.0:${config.port}`);
    console.log(`   DB Engine: ${getDbMode() === 'postgres' ? 'PostgreSQL (DATABASE_URL)' : 'Embedded PostgreSQL (PGlite)'}`);
    console.log(`   Payments:  ${config.isRazorpayLive ? 'Razorpay Live' : 'HMAC-Verified Sandbox Mode'}`);
    console.log(`   WebSocket: ws://localhost:${config.port}/ws\n`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start CupidConnect server:', err);
  process.exit(1);
});
