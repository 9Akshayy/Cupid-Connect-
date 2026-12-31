import { query } from '../db/index.js';
import { logger } from '../utils/logger.js';

let livePushFn = null;
export function attachNotificationBroadcaster(fn) {
  livePushFn = fn;
}

/**
 * Centralised Notification Service
 * - Stores persistent in-app notifications (read/unread, category, optional expiry)
 * - Broadcasts real-time `notification:new` over WebSocket if connected
 * - Dispatches real FCM push when FCM_SERVER_KEY is configured
 */
export function isPushConfigured() {
  return Boolean(process.env.FCM_SERVER_KEY);
}

export async function createNotification({ userId, category = 'system', title, body, expiresHours = 720 }) {
  try {
    const expiresAt = expiresHours > 0 ? new Date(Date.now() + expiresHours * 3600_000).toISOString() : null;
    const res = await query(
      `INSERT INTO notifications (user_id, category, title, body, expires_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, user_id, category, title, body, is_read, expires_at, created_at`,
      [Number(userId), category, String(title).slice(0, 140), String(body).slice(0, 500), expiresAt]
    );
    const notif = res.rows[0];
    if (livePushFn && notif) {
      livePushFn(Number(userId), { type: 'notification:new', notification: notif });
    }
    return notif;
  } catch (err) {
    logger.warn('notification_create_failed', { category, err: err?.message });
    return null;
  }
}

export async function dispatchIncomingCallPush({ receiverUserId, callerName, callerPublicId, callUuid, callType }) {
  if (!isPushConfigured()) {
    return { delivered: false, reason: 'fcm_not_configured' };
  }
  try {
    const tokRes = await query(
      `SELECT token, platform FROM push_tokens WHERE user_id = $1`,
      [Number(receiverUserId)]
    );
    if (tokRes.rows.length === 0) {
      return { delivered: false, reason: 'no_registered_tokens' };
    }

    let deliveredCount = 0;
    for (const row of tokRes.rows) {
      const resp = await fetch('https://fcm.googleapis.com/fcm/send', {
        method: 'POST',
        headers: {
          Authorization: `key=${process.env.FCM_SERVER_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: row.token,
          priority: 'high',
          notification: {
            title: `${callerName} is Calling You`,
            body: `Incoming ${callType} call (${callerPublicId}) — tap to answer.`,
          },
          data: {
            type: 'incoming_call',
            callUuid,
            callType,
            callerPublicId,
            callerName,
          },
        }),
      });
      if (resp.ok) deliveredCount++;
      else logger.warn('push_delivery_failed', { platform: row.platform, status: resp.status });
    }
    return { delivered: deliveredCount > 0, deliveredCount };
  } catch (err) {
    logger.warn('push_dispatch_error', { err: err?.message });
    return { delivered: false, reason: 'push_error' };
  }
}
