import { query } from '../db/index.js';
import { logger } from './logger.js';

/**
 * Fault-isolated immutable audit logger for critical user & admin actions.
 * Never stores secrets, passwords, tokens, or private media content.
 */
export async function logAudit({
  actorUserId = null,
  actorRole = 'system',
  action,
  targetType = '',
  targetId = '',
  metadata = {},
  req = null,
}) {
  try {
    const ip = req
      ? req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || ''
      : '';
    const safeMeta = logger.sanitize(metadata || {});
    await query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, target_type, target_id, metadata_json, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        actorUserId,
        String(actorRole).slice(0, 20),
        String(action).slice(0, 80),
        String(targetType).slice(0, 40),
        String(targetId || '').slice(0, 64),
        JSON.stringify(safeMeta),
        String(ip).slice(0, 64),
      ]
    );
  } catch (err) {
    logger.warn('audit_log_write_failed', { action, err: err?.message });
  }
}
