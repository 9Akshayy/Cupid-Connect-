import { query } from '../db/index.js';
import { logger } from '../utils/logger.js';

/**
 * Service separation layer for incoming-call push notifications.
 * - Tracks device push tokens (`push_tokens` table)
 * - Dispatches real FCM legacy/HTTP push ONLY when FCM_SERVER_KEY is configured in env
 * - Honestly reports `pushConfigured: false` when OS push credentials aren't attached
 */
export function isPushConfigured() {
  return Boolean(process.env.FCM_SERVER_KEY);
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
