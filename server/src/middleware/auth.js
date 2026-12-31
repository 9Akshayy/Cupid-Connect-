import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db/index.js';

export function signToken(user, sessionId = null) {
  const payload = {
    sub: user.id,
    publicId: user.public_id,
    role: user.role,
    username: user.username,
  };
  if (sessionId) payload.sid = sessionId;
  return jwt.sign(payload, config.jwtSecret, { expiresIn: '7d' });
}

export async function createUserSession(userId, req) {
  const sessionId = crypto.randomUUID();
  const ua = String(req?.headers?.['user-agent'] || '').slice(0, 110);
  const label = /Android/i.test(ua)
    ? 'Android App'
    : /iPhone|iPad/i.test(ua)
    ? 'iOS Device'
    : /Chrome/i.test(ua)
    ? 'Chrome Browser'
    : /Edg/i.test(ua)
    ? 'Edge Browser'
    : ua
    ? ua.slice(0, 48)
    : 'Web / Mobile Device';
  const ip = String(req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || req?.socket?.remoteAddress || '').slice(0, 64);

  await query(
    `INSERT INTO user_sessions (session_id, user_id, device_label, ip_address)
     VALUES ($1, $2, $3, $4)`,
    [sessionId, Number(userId), label, ip]
  );
  return sessionId;
}

export async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const payload = jwt.verify(token, config.jwtSecret);

    // Check multi-device session revocation if session ID is attached
    if (payload.sid) {
      const sRes = await query(
        `SELECT revoked_at FROM user_sessions WHERE session_id = $1 AND user_id = $2`,
        [payload.sid, payload.sub]
      );
      if (!sRes.rows[0] || sRes.rows[0].revoked_at) {
        return res.status(401).json({ error: 'This session has been logged out. Please sign in again.' });
      }
      // Best-effort heartbeat update (non-blocking)
      query(`UPDATE user_sessions SET last_seen_at = NOW() WHERE session_id = $1`, [payload.sid]).catch(() => {});
    }

    const result = await query(
      `SELECT id, public_id, username, role, full_name, date_of_birth, gender, city, photo_url, bio, status, wallet_balance, allow_calls, created_at
       FROM users WHERE id = $1`,
      [payload.sub]
    );
    const user = result.rows[0];
    if (!user || user.status === 'deleted') {
      return res.status(401).json({ error: 'Account not found or deleted' });
    }
    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'Account is suspended. Contact platform support.' });
    }
    if (user.status === 'inactive') {
      return res.status(403).json({ error: 'Account is deactivated. Contact platform support.' });
    }
    req.user = user;
    req.sessionId = payload.sid || null;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions for this action' });
    }
    next();
  };
}
