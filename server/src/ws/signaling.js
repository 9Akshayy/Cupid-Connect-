import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { WebSocketServer } from 'ws';
import { config } from '../config.js';
import { query, withTransaction } from '../db/index.js';
import { formatSeconds, getSetting } from '../utils/helpers.js';
import { dispatchIncomingCallPush, attachNotificationBroadcaster, createNotification } from '../services/notifications.js';
import { verifySessionActive } from '../middleware/auth.js';
import { logger } from '../utils/logger.js';

/**
 * Disaster recovery: cleans up any call_sessions left stuck in ringing/connecting/connected
 * when the server restarts or terminates unexpectedly (prevents ghost calls & double billing).
 */
export async function recoverOrphanedCalls() {
  try {
    const failedRes = await query(
      `UPDATE call_sessions
       SET status = 'failed', ended_at = NOW(), end_reason = 'server_restart'
       WHERE status IN ('ringing', 'connecting')
       RETURNING id`
    );
    const activeRes = await query(
      `UPDATE call_sessions
       SET status = 'completed', ended_at = NOW(), end_reason = 'server_restart'
       WHERE status = 'connected'
       RETURNING id`
    );
    return failedRes.rows.length + activeRes.rows.length;
  } catch (err) {
    logger.warn('recover_orphaned_calls_error', { message: err?.message });
    return 0;
  }
}

function signCallSessionToken(userId, callUuid, side) {
  return jwt.sign({ typ: 'call_session', sub: Number(userId), callUuid, side }, config.jwtSecret, { expiresIn: '2h' });
}

function verifyCallSessionToken(token, expectedUserId, expectedCallUuid) {
  if (!token) return true; // Allows verified WS owner JWT when token isn't supplied by older clients
  try {
    const p = jwt.verify(token, config.jwtSecret);
    return p.typ === 'call_session' && Number(p.sub) === Number(expectedUserId) && p.callUuid === expectedCallUuid;
  } catch {
    return false;
  }
}

/**
 * WebRTC Signaling & Server-Authoritative Live ₹30/min Billing Engine
 * - Handles presence, incoming calls, accept/reject/cancel, SDP/ICE relay
 * - Charges male caller wallet & accrues host earnings ONLY while connected
 * - Unanswered, missed, and rejected calls deduct ₹0
 */
export function attachSignalingServer(httpServer, app) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  // userId -> Set<WebSocket>
  const socketsByUser = new Map();
  // callUuid -> active call state
  const activeCalls = new Map();
  // userId -> callUuid
  const userActiveCall = new Map();
  // Synchronous initiation lock to prevent duplicate rapid double-tap calls
  const initiatingUsers = new Set();
  // userId -> pending disconnect grace timer (for Wi-Fi <-> Mobile Data switches)
  const disconnectTimers = new Map();
  // Lightweight operational call telemetry (no private content or PII)
  const metrics = { attempted: 0, connected: 0, failed: 0, rejected: 0, missed: 0, cancelled: 0, recentFailures: [] };

  // Keepalive ping every 20s so Render/mobile proxies never drop active sockets
  const heartbeat = setInterval(() => {
    for (const set of socketsByUser.values()) {
      for (const ws of set) {
        if (ws.isAlive === false) {
          ws.terminate();
          continue;
        }
        ws.isAlive = false;
        try { ws.ping(); } catch {}
      }
    }
  }, 20000);
  wss.on('close', () => clearInterval(heartbeat));

  function sendToSocket(ws, payload) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  function sendToUser(userId, payload) {
    const set = socketsByUser.get(Number(userId));
    if (!set) return false;
    const msg = JSON.stringify(payload);
    let sent = false;
    for (const ws of set) {
      if (ws.readyState === 1) {
        ws.send(msg);
        sent = true;
      }
    }
    return sent;
  }

  function sendToCallSide(call, side, payload) {
    // Prefer the exact tab/device participating in this WebRTC session
    // (prevents duplicate tabs of the same user from colliding on SDP offer/answer!)
    const pinnedWs = side === 'male' ? call.maleWs : call.femaleWs;
    if (sendToSocket(pinnedWs, payload)) return true;
    const fallbackId = side === 'male' ? call.maleUserId : call.femaleUserId;
    return sendToUser(fallbackId, payload);
  }

  function broadcastPresence(userId, isOnline) {
    const msg = JSON.stringify({
      type: 'presence:update',
      userId: Number(userId),
      isOnline: Boolean(isOnline),
    });
    for (const set of socketsByUser.values()) {
      for (const ws of set) {
        if (ws.readyState === 1) ws.send(msg);
      }
    }
  }

  function revokeUserSessionsWs(userId, exceptSessionId = null) {
    const set = socketsByUser.get(Number(userId));
    if (!set) return 0;
    let closed = 0;
    if (set) {
      for (const sock of [...set]) {
        if (exceptSessionId && sock.sessionId === exceptSessionId) continue;
        if (!sock.sessionId && exceptSessionId) continue;
        try {
          if (sock.readyState === 1) {
            sock.send(JSON.stringify({ type: 'session:revoked', message: 'Your session was signed out from another device.' }));
          }
          sock.close(4001, 'Session revoked');
          closed++;
        } catch {}
      }
    }
    return closed;
  }

  function revokeSingleSessionWs(userId, targetSessionId) {
    const set = socketsByUser.get(Number(userId));
    if (!set || !targetSessionId) return 0;
    let closed = 0;
    for (const sock of [...set]) {
      if (sock.sessionId !== targetSessionId) continue;
      try {
        if (sock.readyState === 1) {
          sock.send(JSON.stringify({ type: 'session:revoked', message: 'This device was signed out.' }));
        }
        sock.close(4001, 'Session revoked');
        closed++;
      } catch {}
    }
    return closed;
  }

  app.set('broadcastPresence', broadcastPresence);
  app.set('sendToUser', sendToUser);
  app.set('revokeUserSessionsWs', revokeUserSessionsWs);
  app.set('revokeSingleSessionWs', revokeSingleSessionWs);
  attachNotificationBroadcaster(sendToUser);
  app.set('isUserInCall', (userId) => userActiveCall.has(Number(userId)) || initiatingUsers.has(Number(userId)));
  app.set('isUserSocketOnline', (userId) => Boolean(socketsByUser.get(Number(userId))?.size));
  app.set('getConnectedSocketCount', () => {
    let total = 0;
    for (const set of socketsByUser.values()) total += set.size;
    return total;
  });
  app.set('getCallMetrics', () => ({ ...metrics, recentFailures: metrics.recentFailures.slice(-10) }));
  app.set('getLiveCallCount', () => {
    let n = 0;
    for (const c of activeCalls.values()) {
      if (c.status === 'connected') n++;
    }
    return n;
  });

  async function finalizeCall(callUuid, finalStatus, endReason) {
    const call = activeCalls.get(callUuid);
    if (!call || call.finalized) return;
    call.finalized = true;

    if (call.ringTimer) clearTimeout(call.ringTimer);
    if (call.connectTimer) clearTimeout(call.connectTimer);
    if (call.tickTimer) clearInterval(call.tickTimer);

    activeCalls.delete(callUuid);
    userActiveCall.delete(call.maleUserId);
    userActiveCall.delete(call.femaleUserId);

    if (finalStatus === 'failed') {
      metrics.failed++;
      metrics.recentFailures.push({ ts: new Date().toISOString(), reason: endReason || 'unknown', callType: call.callType });
      if (metrics.recentFailures.length > 20) metrics.recentFailures.shift();
    } else if (finalStatus === 'rejected') metrics.rejected++;
    else if (finalStatus === 'missed') metrics.missed++;
    else if (finalStatus === 'cancelled') metrics.cancelled++;

    const connectedSeconds = Math.max(0, Math.floor(call.connectedSeconds || 0));
    const ratePerMin = Number(call.ratePerMinute || 30);
    const totalCharged =
      connectedSeconds > 0
        ? Number(Math.min(call.startingWalletBalance, (connectedSeconds / 60) * ratePerMin).toFixed(2))
        : 0;
    const earnedInr = totalCharged;
    const remainingBalance = Number(Math.max(0, call.startingWalletBalance - totalCharged).toFixed(2));

    try {
      await withTransaction(async (client) => {
        await client.query(
          `UPDATE call_sessions
           SET status = $1,
               ended_at = NOW(),
               connected_seconds = $2,
               billed_seconds = $2,
               male_charged_inr = $3,
               female_earned_inr = $4,
               end_reason = $5
           WHERE id = $6`,
          [finalStatus, connectedSeconds, totalCharged, earnedInr, endReason || '', call.dbId]
        );

        // Deduct remaining un-flushed charge from male caller's wallet
        const unFlushedInr = Number(Math.max(0, totalCharged - (call.flushedChargedInr || 0)).toFixed(2));
        if (unFlushedInr > 0) {
          await client.query(
            `UPDATE users
             SET wallet_balance = GREATEST(0, wallet_balance - $1), updated_at = NOW()
             WHERE id = $2`,
            [unFlushedInr, call.maleUserId]
          );
        }

        if (totalCharged > 0) {
          await client.query(
            `INSERT INTO ledger_entries (entry_type, user_id, call_session_id, amount_inr, direction, description)
             VALUES ('male_call_debit', $1, $2, $3, 'debit', $4)`,
            [
              call.maleUserId,
              call.dbId,
              totalCharged,
              `Call charge (${formatSeconds(connectedSeconds)} @ ₹${ratePerMin}/min)`,
            ]
          );
        }

        // Credit female host earnings & record transparent ledger entry ONLY for connected duration
        if (earnedInr > 0) {
          await client.query(
            `UPDATE female_profiles
             SET available_balance = available_balance + $1,
                 total_earnings = total_earnings + $1,
                 total_connected_seconds = total_connected_seconds + $2,
                 updated_at = NOW()
             WHERE user_id = $3`,
            [earnedInr, connectedSeconds, call.femaleUserId]
          );

          await client.query(
            `INSERT INTO ledger_entries (entry_type, user_id, call_session_id, amount_inr, direction, description)
             VALUES ('host_call_earning', $1, $2, $3, 'credit', $4)`,
            [
              call.femaleUserId,
              call.dbId,
              earnedInr,
              `Connected ${call.callType} call (${formatSeconds(connectedSeconds)} @ ₹${ratePerMin}/min)`,
            ]
          );
        }
      });
    } catch (err) {
      console.error('[WS] Finalize call error:', err);
    }

    const summary = {
      type: 'call:ended',
      callUuid,
      status: finalStatus,
      endReason: endReason || '',
      connectedSeconds,
      durationFormatted: formatSeconds(connectedSeconds),
      ratePerMinute: ratePerMin,
      chargedInr: totalCharged,
      femaleEarnedInr: earnedInr,
      walletBalance: remainingBalance,
      remainingSeconds: ratePerMin > 0 ? Math.floor((remainingBalance / ratePerMin) * 60) : 0,
      remainingFormatted: formatSeconds(ratePerMin > 0 ? Math.floor((remainingBalance / ratePerMin) * 60) : 0),
    };

    sendToUser(call.maleUserId, { ...summary, femaleEarnedInr: undefined });
    sendToUser(call.femaleUserId, { ...summary, walletBalance: undefined, chargedInr: undefined });

    if (finalStatus === 'missed') {
      createNotification({
        userId: call.receiverId,
        category: 'missed_call',
        title: `Missed ${call.callType} call`,
        body: `You missed an incoming ${call.callType} call. Open Call History to call back.`,
      });
    } else if (finalStatus === 'rejected') {
      createNotification({
        userId: call.initiatorId,
        category: 'call',
        title: `Call Declined`,
        body: `Your ${call.callType} call was declined. ₹0 was charged.`,
      });
    }
  }

  function startBillingTicker(call) {
    call.status = 'connected';
    call.connectedAt = Date.now();
    call.connectedSeconds = 0;
    call.flushedChargedInr = 0;

    call.tickTimer = setInterval(async () => {
      if (call.finalized) {
        clearInterval(call.tickTimer);
        return;
      }

      call.connectedSeconds += 1;
      const chargedInr = Number(
        Math.min(call.startingWalletBalance, (call.connectedSeconds / 60) * call.ratePerMinute).toFixed(2)
      );
      const walletBalance = Number(Math.max(0, call.startingWalletBalance - chargedInr).toFixed(2));
      const remSeconds = call.ratePerMinute > 0 ? Math.floor((walletBalance / call.ratePerMinute) * 60) : 0;

      // Push live ₹30/min tick to both participants
      sendToUser(call.maleUserId, {
        type: 'call:tick',
        callUuid: call.callUuid,
        connectedSeconds: call.connectedSeconds,
        durationFormatted: formatSeconds(call.connectedSeconds),
        ratePerMinute: call.ratePerMinute,
        chargedInr,
        walletBalance,
        remainingSeconds: remSeconds,
        remainingFormatted: formatSeconds(remSeconds),
      });

      sendToUser(call.femaleUserId, {
        type: 'call:tick',
        callUuid: call.callUuid,
        connectedSeconds: call.connectedSeconds,
        durationFormatted: formatSeconds(call.connectedSeconds),
        earnedInr: chargedInr,
        ratePerMinute: call.ratePerMinute,
      });

      // Checkpoint DB every 5 seconds for crash resilience (only advance flushedChargedInr on success!)
      if (call.connectedSeconds % 5 === 0 && !call.checkpointing) {
        const deltaInr = Number(Math.max(0, chargedInr - (call.flushedChargedInr || 0)).toFixed(2));
        call.checkpointing = true;
        try {
          if (deltaInr > 0) {
            await query(
              `UPDATE users
               SET wallet_balance = GREATEST(0, wallet_balance - $1), updated_at = NOW()
               WHERE id = $2`,
              [deltaInr, call.maleUserId]
            );
            call.flushedChargedInr = Number(((call.flushedChargedInr || 0) + deltaInr).toFixed(2));
          }
          if (!call.finalized) {
            await query(
              `UPDATE call_sessions
               SET connected_seconds = $1, billed_seconds = $1, male_charged_inr = $2, female_earned_inr = $2
               WHERE id = $3`,
              [call.connectedSeconds, chargedInr, call.dbId]
            );
          }
        } catch (err) {
          console.error('[WS] Tick checkpoint error:', err);
        } finally {
          call.checkpointing = false;
        }
      }

      // Auto-end call when male wallet hits ₹0
      if (walletBalance <= 0) {
        await finalizeCall(call.callUuid, 'completed', 'insufficient_balance');
        return;
      }

      // Check single-call safety cap
      if (call.connectedSeconds >= call.maxSingleCallSeconds) {
        await finalizeCall(call.callUuid, 'completed', 'max_duration_reached');
      }
    }, 1000);
  }

  wss.on('connection', async (ws, req) => {
    let user = null;
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const token = url.searchParams.get('token');
      if (!token) {
        ws.close(4001, 'Missing auth token');
        return;
      }
      const payload = jwt.verify(token, config.jwtSecret);
      if (payload.sid) {
        const sessionOk = await verifySessionActive(payload.sid, payload.sub);
        if (!sessionOk) {
          ws.close(4001, 'Session revoked or expired');
          return;
        }
      }
      const uRes = await query(
        `SELECT id, public_id, username, role, full_name, photo_url, city, status FROM users WHERE id = $1`,
        [payload.sub]
      );
      user = uRes.rows[0];
      if (!user || user.status !== 'active') {
        ws.close(4003, 'Account unavailable');
        return;
      }
      ws.sessionId = payload.sid || null;
    } catch {
      ws.close(4001, 'Invalid token');
      return;
    }

    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    // Cancel pending disconnect grace timer if user reconnected quickly (e.g. Wi-Fi <-> 4G)
    const pendingTimer = disconnectTimers.get(user.id);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      disconnectTimers.delete(user.id);
    }

    // Re-attach newly reconnected socket if this user currently has an active call (Wi-Fi <-> 4G handoff)
    const activeUuid = userActiveCall.get(user.id);
    if (activeUuid) {
      const activeCall = activeCalls.get(activeUuid);
      if (activeCall) {
        if (activeCall.maleUserId === user.id) activeCall.maleWs = ws;
        if (activeCall.femaleUserId === user.id) activeCall.femaleWs = ws;
      }
    }

    if (!socketsByUser.has(user.id)) {
      socketsByUser.set(user.id, new Set());
    }
    socketsByUser.get(user.id).add(ws);

    ws.send(JSON.stringify({ type: 'connected', userId: user.id, publicId: user.public_id }));

    ws.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }

      try {
        // 0. Client keepalive ping
        if (msg.type === 'ping') {
          ws.isAlive = true;
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          return;
        }

        // 1. Male-to-Female OR Female-to-Male (callback) call initiation
        if (msg.type === 'call:initiate') {
          if (user.role !== 'male' && user.role !== 'female') return;
          const isFemaleCaller = user.role === 'female';
          const targetUserId = Number(isFemaleCaller ? msg.targetUserId || msg.maleUserId : msg.femaleUserId || msg.targetUserId);
          const callType = msg.callType === 'audio' ? 'audio' : 'video';

          if (!targetUserId || targetUserId === user.id) {
            sendToUser(user.id, { type: 'call:error', error: 'Invalid call recipient.' });
            return;
          }
          if (initiatingUsers.has(user.id) || userActiveCall.has(user.id)) {
            sendToUser(user.id, { type: 'call:error', error: 'You are already in a call.' });
            return;
          }
          if (initiatingUsers.has(targetUserId) || userActiveCall.has(targetUserId)) {
            sendToUser(user.id, { type: 'call:error', error: 'This user is currently busy on another call.' });
            return;
          }

          initiatingUsers.add(user.id);
          initiatingUsers.add(targetUserId);
          try {
            const blocked = await query(
              `SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_user_id = $2) OR (blocker_id = $2 AND blocked_user_id = $1)`,
              [user.id, targetUserId]
            );
            if (blocked.rows.length > 0) {
              sendToUser(user.id, { type: 'call:error', error: 'Calling is blocked between these accounts.' });
              return;
            }

            const defaultRate = Number(await getSetting('call_rate_per_minute', '30', query));
            const maxCallMins = Number(await getSetting('max_single_call_minutes', '60', query));
            const rawRingSecs = Number(await getSetting('call_ring_timeout_seconds', '45', query));
            const ringTimeoutMs = Math.min(120, Math.max(15, Number.isFinite(rawRingSecs) ? rawRingSecs : 45)) * 1000;

            let maleUserId, femaleUserId, ratePerMinute, walletBalance, peerInfo;

            if (isFemaleCaller) {
              const fpRes = await query('SELECT approval_status, id_verified, rate_per_minute FROM female_profiles WHERE user_id = $1', [user.id]);
              const fp = fpRes.rows[0];
              if (!fp || fp.approval_status !== 'approved' || !fp.id_verified) {
                sendToUser(user.id, { type: 'call:error', error: 'Your host profile must be approved before calling.' });
                return;
              }
              const mRes = await query(`SELECT id, public_id, full_name, photo_url, city, status, wallet_balance, allow_calls FROM users WHERE id = $1 AND role = 'male'`, [targetUserId]);
              const male = mRes.rows[0];
              if (!male || male.status !== 'active') {
                sendToUser(user.id, { type: 'call:error', error: 'This user is currently unavailable.' });
                return;
              }
              if (male.allow_calls === false) {
                sendToUser(user.id, { type: 'call:error', error: `${male.full_name} has paused incoming calls.` });
                return;
              }
              const priorRes = await query(`SELECT 1 FROM call_sessions WHERE male_user_id = $1 AND female_user_id = $2 LIMIT 1`, [male.id, user.id]);
              if (priorRes.rows.length === 0) {
                sendToUser(user.id, { type: 'call:error', error: 'You can call back users from your call history.' });
                return;
              }
              if (!socketsByUser.get(male.id)?.size) {
                sendToUser(user.id, { type: 'call:error', error: `${male.full_name} is currently offline.` });
                return;
              }
              ratePerMinute = Number(fp.rate_per_minute || defaultRate || 30);
              walletBalance = Number(male.wallet_balance || 0);
              if (walletBalance < ratePerMinute) {
                sendToUser(user.id, { type: 'call:error', error: `${male.full_name} does not have enough wallet balance.` });
                return;
              }
              maleUserId = male.id;
              femaleUserId = user.id;
              peerInfo = { id: male.id, publicId: male.public_id, name: male.full_name, photoUrl: male.photo_url, city: male.city };
            } else {
              const hostRes = await query(
                `SELECT u.id, u.public_id, u.full_name, u.photo_url, u.city, u.status,
                        fp.is_online, fp.approval_status, fp.id_verified, fp.rate_per_minute
                 FROM users u
                 JOIN female_profiles fp ON fp.user_id = u.id
                 WHERE u.id = $1`,
                [targetUserId]
              );
              const host = hostRes.rows[0];
              if (!host || host.status !== 'active' || host.approval_status !== 'approved' || !host.id_verified) {
                sendToUser(user.id, { type: 'call:error', error: 'Host is not available.' });
                return;
              }
              if (!host.is_online) {
                sendToUser(user.id, { type: 'call:error', error: `${host.full_name} is currently offline.` });
                return;
              }
              ratePerMinute = Number(host.rate_per_minute || defaultRate || 30);
              const balRes = await query('SELECT wallet_balance FROM users WHERE id = $1', [user.id]);
              walletBalance = Number(balRes.rows[0]?.wallet_balance || 0);
              if (walletBalance < ratePerMinute) {
                sendToUser(user.id, {
                  type: 'call:subscription_required',
                  reason: 'INSUFFICIENT_BALANCE',
                  ratePerMinute,
                  walletBalance,
                  message: `Calls cost ₹${ratePerMinute}/minute. Recharge your wallet (min ₹${ratePerMinute}) to join this call.`,
                });
                return;
              }
              maleUserId = user.id;
              femaleUserId = host.id;
              peerInfo = { id: host.id, publicId: host.public_id, name: host.full_name, photoUrl: host.photo_url, city: host.city };
            }

            const callUuid = crypto.randomUUID();
            const remainingSeconds = Math.floor((walletBalance / ratePerMinute) * 60);

            const ins = await query(
              `INSERT INTO call_sessions
               (call_uuid, male_user_id, female_user_id, subscription_id, call_type, status, rate_per_minute_snapshot)
               VALUES ($1, $2, $3, NULL, $4, 'ringing', $5)
               RETURNING id`,
              [callUuid, maleUserId, femaleUserId, callType, ratePerMinute]
            );

            metrics.attempted++;
            const call = {
              dbId: ins.rows[0].id,
              callUuid,
              initiatorId: user.id,
              receiverId: targetUserId,
              maleUserId,
              femaleUserId,
              maleWs: isFemaleCaller ? null : ws,
              femaleWs: isFemaleCaller ? ws : null,
              callType,
              status: 'ringing',
              ratePerMinute,
              startingWalletBalance: walletBalance,
              remainingSeconds,
              maxSingleCallSeconds: maxCallMins * 60,
              connectedSeconds: 0,
              flushedChargedInr: 0,
              checkpointing: false,
              finalized: false,
              ringTimer: null,
              connectTimer: null,
              tickTimer: null,
            };

            activeCalls.set(callUuid, call);
            userActiveCall.set(maleUserId, callUuid);
            userActiveCall.set(femaleUserId, callUuid);

            call.ringTimer = setTimeout(() => {
              if (!call.finalized && call.status === 'ringing') {
                finalizeCall(callUuid, 'missed', 'no_answer');
              }
            }, ringTimeoutMs);

            const initiatorToken = signCallSessionToken(user.id, callUuid, 'caller');
            const receiverToken = signCallSessionToken(targetUserId, callUuid, 'callee');

            sendToSocket(ws, {
              type: 'call:ringing',
              callUuid,
              callSessionToken: initiatorToken,
              callType,
              ratePerMinute,
              walletBalance,
              chargedInr: 0,
              remainingSeconds: call.remainingSeconds,
              remainingFormatted: formatSeconds(call.remainingSeconds),
              peer: peerInfo,
            });

            const receiverOnline = sendToUser(targetUserId, {
              type: 'call:incoming',
              callUuid,
              callSessionToken: receiverToken,
              callType,
              ratePerMinute,
              peer: { id: user.id, publicId: user.public_id, name: user.full_name, photoUrl: user.photo_url, city: user.city },
            });

            // Dispatch OS push notification asynchronously (fault-isolated, never delays WS ring)
            dispatchIncomingCallPush({
              receiverUserId: targetUserId,
              callerName: user.full_name,
              callerPublicId: user.public_id,
              callUuid,
              callType,
            }).catch(() => {});

            if (!receiverOnline) {
              sendToUser(user.id, {
                type: 'call:status_note',
                callUuid,
                note: `Ringing ${peerInfo.name}... waiting for app to open.`,
              });
            }
          } finally {
            initiatingUsers.delete(user.id);
            initiatingUsers.delete(targetUserId);
          }
          return;
        }

        // 2. ONLY the intended receiver can accept the incoming call!
        if (msg.type === 'call:accept') {
          const call = activeCalls.get(msg.callUuid);
          if (!call || call.receiverId !== user.id || call.status !== 'ringing') return;
          if (!verifyCallSessionToken(msg.callSessionToken, user.id, call.callUuid)) {
            sendToSocket(ws, { type: 'call:error', error: 'Invalid call session token.' });
            return;
          }

          if (call.ringTimer) clearTimeout(call.ringTimer);
          call.status = 'connecting';
          if (user.id === call.femaleUserId) call.femaleWs = ws;
          else call.maleWs = ws;
          await query(`UPDATE call_sessions SET status = 'connecting' WHERE id = $1`, [call.dbId]);

          // Dismiss incoming ring overlay on any other open tabs/devices of this receiver
          const receiverSockets = socketsByUser.get(user.id);
          if (receiverSockets) {
            for (const otherWs of receiverSockets) {
              if (otherWs !== ws && otherWs.readyState === 1) {
                otherWs.send(JSON.stringify({ type: 'call:handled_elsewhere', callUuid: call.callUuid }));
              }
            }
          }

          call.connectTimer = setTimeout(() => {
            if (!call.finalized && call.status === 'connecting') {
              finalizeCall(call.callUuid, 'failed', 'webrtc_connect_timeout');
            }
          }, 25000);

          const initiatorSide = call.initiatorId === call.maleUserId ? 'male' : 'female';
          const receiverSide = call.receiverId === call.maleUserId ? 'male' : 'female';

          sendToCallSide(call, initiatorSide, {
            type: 'call:accepted',
            callUuid: call.callUuid,
            callType: call.callType,
            status: 'connecting',
            role: 'caller',
            ratePerMinute: call.ratePerMinute,
            walletBalance: call.startingWalletBalance,
            chargedInr: 0,
            remainingSeconds: call.remainingSeconds,
            remainingFormatted: formatSeconds(call.remainingSeconds),
          });
          sendToCallSide(call, receiverSide, {
            type: 'call:accepted',
            callUuid: call.callUuid,
            callType: call.callType,
            status: 'connecting',
            role: 'callee',
            ratePerMinute: call.ratePerMinute,
            walletBalance: call.startingWalletBalance,
            chargedInr: 0,
            remainingSeconds: call.remainingSeconds,
            remainingFormatted: formatSeconds(call.remainingSeconds),
          });
          return;
        }

        // 2b. Confirm genuine WebRTC media connection established (starts billing timer ONLY NOW!)
        if (msg.type === 'webrtc:connected') {
          const call = activeCalls.get(msg.callUuid);
          if (!call || call.finalized) return;
          if (call.maleUserId !== user.id && call.femaleUserId !== user.id) return;
          if (call.status !== 'connecting') return;

          if (call.connectTimer) clearTimeout(call.connectTimer);
          metrics.connected++;
          await query(`UPDATE call_sessions SET status = 'connected', connected_at = NOW() WHERE id = $1`, [call.dbId]);

          sendToCallSide(call, 'male', {
            type: 'call:media_connected',
            callUuid: call.callUuid,
            ratePerMinute: call.ratePerMinute,
            walletBalance: call.startingWalletBalance,
            remainingSeconds: call.remainingSeconds,
            remainingFormatted: formatSeconds(call.remainingSeconds),
          });
          sendToCallSide(call, 'female', {
            type: 'call:media_connected',
            callUuid: call.callUuid,
            ratePerMinute: call.ratePerMinute,
          });

          startBillingTicker(call);
          return;
        }

        // 2c. Honest WebRTC failure handler
        if (msg.type === 'webrtc:failed') {
          const call = activeCalls.get(msg.callUuid);
          if (!call || call.finalized) return;
          if (call.maleUserId !== user.id && call.femaleUserId !== user.id) return;
          await finalizeCall(call.callUuid, call.status === 'connected' ? 'completed' : 'failed', 'webrtc_connection_failed');
          return;
        }

        // 3. ONLY the intended receiver rejects call (₹0)
        if (msg.type === 'call:reject') {
          const call = activeCalls.get(msg.callUuid);
          if (!call || call.receiverId !== user.id || call.status !== 'ringing') return;
          await finalizeCall(call.callUuid, 'rejected', 'receiver_rejected');
          return;
        }

        // 4. ONLY the initiator cancels ringing call (₹0)
        if (msg.type === 'call:cancel') {
          const call = activeCalls.get(msg.callUuid);
          if (!call || call.initiatorId !== user.id || call.status !== 'ringing') return;
          await finalizeCall(call.callUuid, 'cancelled', 'caller_cancelled');
          return;
        }

        // 5. Either side ends connected call
        if (msg.type === 'call:end') {
          const call = activeCalls.get(msg.callUuid);
          if (!call) return;
          if (call.maleUserId !== user.id && call.femaleUserId !== user.id) return;
          const status = call.status === 'connected' ? 'completed' : 'cancelled';
          await finalizeCall(
            call.callUuid,
            status,
            user.id === call.maleUserId ? 'caller_ended' : 'host_ended'
          );
          return;
        }

        // 6. WebRTC Signaling Relay (pinned strictly to the 2 participating sockets!)
        if (
          msg.type === 'webrtc:offer' ||
          msg.type === 'webrtc:answer' ||
          msg.type === 'webrtc:ice-candidate'
        ) {
          const call = activeCalls.get(msg.callUuid);
          if (!call) return;
          if (call.maleUserId !== user.id && call.femaleUserId !== user.id) return;
          if (!verifyCallSessionToken(msg.callSessionToken, user.id, call.callUuid)) {
            sendToSocket(ws, { type: 'call:error', error: 'Unauthorized signaling token.' });
            return;
          }
          const isMaleSender = user.id === call.maleUserId;
          // Ignore stale/duplicate tabs trying to hijack an active call's SDP negotiation
          const expectedWs = isMaleSender ? call.maleWs : call.femaleWs;
          if (expectedWs && expectedWs !== ws && expectedWs.readyState === 1) return;
          const targetSide = isMaleSender ? 'female' : 'male';
          sendToCallSide(call, targetSide, {
            type: msg.type,
            callUuid: call.callUuid,
            sdp: msg.sdp,
            candidate: msg.candidate,
          });
        }
      } catch (err) {
        console.error('[WS] Message error:', err);
      }
    });

    ws.on('close', () => {
      const set = socketsByUser.get(user.id);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          socketsByUser.delete(user.id);
          // Give 10s grace window for brief Wi-Fi <-> Mobile Data handoffs before ending active call
          const activeUuid = userActiveCall.get(user.id);
          if (activeUuid && !disconnectTimers.has(user.id)) {
            const timer = setTimeout(() => {
              disconnectTimers.delete(user.id);
              if (!socketsByUser.has(user.id)) {
                const call = activeCalls.get(activeUuid);
                if (call) {
                  finalizeCall(
                    activeUuid,
                    call.status === 'connected' ? 'completed' : 'cancelled',
                    'peer_disconnected'
                  );
                }
              }
            }, 10000);
            disconnectTimers.set(user.id, timer);
          }
        }
      }
    });
  });

  console.log('[WS] WebRTC Signaling & Live Billing Server ready at /ws');
  return wss;
}
