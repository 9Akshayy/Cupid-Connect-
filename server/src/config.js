import dotenv from 'dotenv';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
let jwtSecret = process.env.JWT_SECRET || '';
if (!jwtSecret) {
  if (nodeEnv === 'production') {
    console.warn('[SECURITY] JWT_SECRET is not set in production! Generating ephemeral secret — set JWT_SECRET in Render env vars to keep sessions persistent.');
    jwtSecret = crypto.randomBytes(48).toString('hex');
  } else {
    jwtSecret = 'cupidconnect-dev-only-jwt-secret-9f8e7d6c5b4a';
  }
}

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv,
  jwtSecret,
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  corsOrigins: (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  databaseUrl: process.env.DATABASE_URL || '',
  razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  uploadsDir: path.resolve(__dirname, '../uploads'),
  pgDataDir: path.resolve(__dirname, '../.pgdata'),
  stunUrls: (
    process.env.STUN_URLS ||
    'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302,stun:stun2.l.google.com:19302,stun:stun.cloudflare.com:3478'
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  turnUrls: (process.env.TURN_URLS || process.env.TURN_URL || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  turnUsername: process.env.TURN_USERNAME || '',
  turnCredential: process.env.TURN_CREDENTIAL || '',
  isRazorpayLive: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
};

export function hasTurnRelay() {
  return config.turnUrls.length > 0 && Boolean(config.turnUsername && config.turnCredential);
}

export function getIceServers() {
  const servers = config.stunUrls.map((url) => ({ urls: url }));
  if (hasTurnRelay()) {
    servers.push({
      urls: config.turnUrls,
      username: config.turnUsername,
      credential: config.turnCredential,
    });
  }
  return servers;
}
