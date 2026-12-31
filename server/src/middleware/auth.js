import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db/index.js';

export function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      publicId: user.public_id,
      role: user.role,
      username: user.username,
    },
    config.jwtSecret,
    { expiresIn: '7d' }
  );
}

export async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const payload = jwt.verify(token, config.jwtSecret);
    const result = await query(
      `SELECT id, public_id, username, role, full_name, date_of_birth, gender, city, photo_url, bio, status, wallet_balance, created_at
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
