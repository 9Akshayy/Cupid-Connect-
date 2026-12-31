import React, { createContext, useContext, useState, useRef, useEffect, useCallback } from 'react';
import { apiFetch, getToken, getWsBaseUrl } from '../lib/api';
import {
  unlockRingAudio,
  startIncomingRing,
  startOutgoingRingback,
  stopRinging,
} from '../lib/ringtone';
import { useAuth } from './AuthContext';

const CallContext = createContext(null);

export function CallProvider({ children }) {
  const { user, refreshMe, logout, updateWalletBalance, notify } = useAuth();
  const logoutRef = useRef(logout);
  useEffect(() => { logoutRef.current = logout; }, [logout]);
  const wsRef = useRef(null);
  const pcRef = useRef(null);
  const pcPromiseRef = useRef(null);
  const pendingCandidatesRef = useRef([]);
  const callTypeRef = useRef('video');
  const callStateRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const initiatingRef = useRef(false);
  const isCallerRef = useRef(false);
  const callSessionTokenRef = useRef('');
  const mediaConnectedSentRef = useRef(false);
  const iceFailTimerRef = useRef(null);
  const statsTimerRef = useRef(null);
  const prevPacketsRef = useRef({ rx: 0, lost: 0 });

  const [wsConnected, setWsConnected] = useState(false);
  const [callState, setCallState] = useState(null);
  const [lastCallEndedAt, setLastCallEndedAt] = useState(0);
  const [notifBump, setNotifBump] = useState(0);
  const [qualityInfo, setQualityInfo] = useState({ label: '', tier: 'good', rttMs: null, lossPct: 0, jitterMs: 0 });
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [facingMode, setFacingMode] = useState('user');
  const [mediaNotice, setMediaNotice] = useState('');
  const [subscriptionPrompt, setSubscriptionPrompt] = useState(null);
  const [presenceMap, setPresenceMap] = useState({});

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  const readNetworkInfo = () => {
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    const conn = typeof navigator !== 'undefined' ? (navigator.connection || navigator.mozConnection || navigator.webkitConnection) : null;
    const rawType = conn?.type || conn?.effectiveType || '';
    const label = !online
      ? 'Offline'
      : rawType === 'wifi'
      ? 'Wi-Fi'
      : rawType === 'cellular'
      ? 'Mobile Data'
      : rawType
      ? rawType.toUpperCase()
      : 'Online';
    return { online, label };
  };
  const [networkInfo, setNetworkInfo] = useState(() => readNetworkInfo());

  const applyAdaptiveBitrate = useCallback(async (pc, overrideTier = null) => {
    if (!pc || typeof pc.getSenders !== 'function') return;
    const conn = typeof navigator !== 'undefined' ? (navigator.connection || navigator.mozConnection || navigator.webkitConnection) : null;
    const eff = conn?.effectiveType || '4g';
    const maxBitrate =
      overrideTier === 'weak' || eff === 'slow-2g' || eff === '2g'
        ? 180_000
        : overrideTier === 'fair' || eff === '3g'
        ? 480_000
        : 1_500_000;
    const maxFramerate =
      overrideTier === 'weak' || eff === 'slow-2g' || eff === '2g'
        ? 15
        : overrideTier === 'fair' || eff === '3g'
        ? 24
        : 30;
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind !== 'video' || !sender.getParameters || !sender.setParameters) continue;
      try {
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
        params.encodings[0].maxBitrate = maxBitrate;
        params.encodings[0].maxFramerate = maxFramerate;
        await sender.setParameters(params);
      } catch {}
    }
  }, []);

  useEffect(() => {
    const sync = () => {
      setNetworkInfo(readNetworkInfo());
      if (pcRef.current) applyAdaptiveBitrate(pcRef.current);
    };
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    conn?.addEventListener?.('change', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
      conn?.removeEventListener?.('change', sync);
    };
  }, [applyAdaptiveBitrate]);

  const sendWs = useCallback((payload) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const clearIceFailTimer = () => {
    if (iceFailTimerRef.current) {
      clearTimeout(iceFailTimerRef.current);
      iceFailTimerRef.current = null;
    }
  };

  const clearStatsTimer = () => {
    if (statsTimerRef.current) {
      clearInterval(statsTimerRef.current);
      statsTimerRef.current = null;
    }
  };

  const cleanupMedia = useCallback(() => {
    stopRinging();
    clearIceFailTimer();
    clearStatsTimer();
    prevPacketsRef.current = { rx: 0, lost: 0 };
    callSessionTokenRef.current = '';
    setQualityInfo({ label: '', tier: 'good', rttMs: null, lossPct: 0, jitterMs: 0 });
    initiatingRef.current = false;
    isCallerRef.current = false;
    mediaConnectedSentRef.current = false;
    pcPromiseRef.current = null;
    pendingCandidatesRef.current = [];
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setMicMuted(false);
    setCameraOff(false);
    setSpeakerMuted(false);
    setMediaNotice('');
  }, []);

  const acquireLocalMedia = useCallback(async (callType, requestedFacing = 'user') => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg = 'Camera/mic requires HTTPS or localhost. Allow access and retry.';
      setMediaNotice(msg);
      notify(msg, 'error');
      return null;
    }
    try {
      const constraints = {
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video:
          callType === 'video'
            ? { facingMode: { ideal: requestedFacing }, width: { ideal: 720 }, height: { ideal: 1280 } }
            : false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      localStreamRef.current = stream;
      setLocalStream(stream);
      setMediaNotice('');
      return stream;
    } catch (err) {
      if (callType === 'video') {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          localStreamRef.current = audioOnly;
          setLocalStream(audioOnly);
          setCameraOff(true);
          const msg = 'Camera unavailable or denied — connected with microphone audio.';
          setMediaNotice(msg);
          notify(msg, 'info');
          return audioOnly;
        } catch {}
      }
      const msg =
        err?.name === 'NotAllowedError'
          ? 'Camera & microphone permission denied. Tap Enable Cam to retry.'
          : 'No camera/mic detected — receiving peer stream only.';
      setMediaNotice(msg);
      notify(msg, 'error');
      return null;
    }
  }, [notify]);

  const flushIceCandidates = useCallback(async (pc) => {
    if (!pc.remoteDescription) return;
    const queued = pendingCandidatesRef.current.splice(0, pendingCandidatesRef.current.length);
    for (const c of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {}
    }
  }, []);

  const triggerIceRestart = useCallback(
    async (pc, callUuid) => {
      if (!pc || !isCallerRef.current || wsRef.current?.readyState !== WebSocket.OPEN) return;
      try {
        const restartOffer = await pc.createOffer({ iceRestart: true });
        await pc.setLocalDescription(restartOffer);
        sendWs({ type: 'webrtc:offer', callUuid, callSessionToken: callSessionTokenRef.current, sdp: restartOffer });
      } catch {}
    },
    [sendWs]
  );

  // Single idempotent PeerConnection creator
  const ensurePeerConnection = useCallback(
    async (callUuid, callType) => {
      if (pcRef.current) return pcRef.current;
      if (pcPromiseRef.current) return pcPromiseRef.current;

      const resolvedType = callType || callTypeRef.current || 'video';
      callTypeRef.current = resolvedType;

      pcPromiseRef.current = (async () => {
        let iceServers = [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun.cloudflare.com:3478' },
        ];
        try {
          const cfg = await apiFetch('/api/calls/ice-config');
          if (cfg.iceServers?.length) iceServers = cfg.iceServers;
        } catch (err) {
          console.warn('[WebRTC] ICE config fetch failed, using STUN fallback:', err?.message);
        }

        const pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 4, iceTransportPolicy: 'all' });
        pcRef.current = pc;

        const remote = new MediaStream();
        remoteStreamRef.current = remote;
        setRemoteStream(remote);

        pc.ontrack = (event) => {
          const inbound = event.streams?.[0];
          if (inbound) {
            inbound.getTracks().forEach((track) => {
              if (!remote.getTracks().some((t) => t.id === track.id)) {
                remote.addTrack(track);
              }
            });
          } else if (event.track && !remote.getTracks().some((t) => t.id === event.track.id)) {
            remote.addTrack(event.track);
          }
          setRemoteStream(new MediaStream(remote.getTracks()));
        };

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            sendWs({ type: 'webrtc:ice-candidate', callUuid, callSessionToken: callSessionTokenRef.current, candidate: event.candidate });
          }
        };

        const updateConnState = async () => {
          const connSt = pc.connectionState;
          const iceSt = pc.iceConnectionState;
          const combined = connSt === 'connected' || iceSt === 'connected' || iceSt === 'completed'
            ? 'connected'
            : connSt === 'failed' || iceSt === 'failed'
            ? 'failed'
            : iceSt === 'disconnected' || connSt === 'disconnected'
            ? 'reconnecting'
            : 'connecting';

          setCallState((prev) => (prev ? { ...prev, iceStatus: combined } : prev));

          // Confirm genuine media link to server ONLY when WebRTC actually connects!
          if (combined === 'connected') {
            clearIceFailTimer();
            applyAdaptiveBitrate(pc);
            if (!statsTimerRef.current) {
              statsTimerRef.current = setInterval(async () => {
                if (!pcRef.current || pcRef.current.connectionState !== 'connected') return;
                try {
                  const st = await pcRef.current.getStats();
                  let rttMs = null;
                  let height = 0;
                  let rxTotal = 0;
                  let lostTotal = 0;
                  let jitterMs = 0;
                  st.forEach((s) => {
                    if (s.type === 'candidate-pair' && s.state === 'succeeded' && s.currentRoundTripTime !== undefined) {
                      rttMs = Math.round(s.currentRoundTripTime * 1000);
                    }
                    if (s.type === 'inbound-rtp') {
                      if (s.kind === 'video' && s.frameHeight) height = s.frameHeight;
                      rxTotal += Number(s.packetsReceived || 0);
                      lostTotal += Number(s.packetsLost || 0);
                      if (s.jitter) jitterMs = Math.max(jitterMs, Math.round(s.jitter * 1000));
                    }
                  });
                  const dRx = Math.max(0, rxTotal - prevPacketsRef.current.rx);
                  const dLost = Math.max(0, lostTotal - prevPacketsRef.current.lost);
                  prevPacketsRef.current = { rx: rxTotal, lost: lostTotal };
                  const lossPct = dRx + dLost > 0 ? Math.round((dLost / (dRx + dLost)) * 100) : 0;
                  const tier = lossPct > 6 || (rttMs !== null && rttMs > 320) ? 'weak' : lossPct > 2 || (rttMs !== null && rttMs > 160) ? 'fair' : 'good';
                  if (tier !== 'good') {
                    applyAdaptiveBitrate(pcRef.current, tier);
                  } else {
                    applyAdaptiveBitrate(pcRef.current, 'good');
                  }
                  const label = callTypeRef.current === 'audio' ? 'Audio' : height >= 720 ? 'HD' : height > 0 ? 'SD' : 'Live';
                  setQualityInfo({ label, tier, rttMs, lossPct, jitterMs });
                } catch {}
              }, 4000);
            }
            if (!mediaConnectedSentRef.current) {
              mediaConnectedSentRef.current = true;
              sendWs({ type: 'webrtc:connected', callUuid });
            }
            return;
          }

          // Auto ICE restart if mobile network drops or switches Wi-Fi <-> 4G/5G
          if (combined === 'reconnecting' || combined === 'failed') {
            if (combined === 'failed') {
              triggerIceRestart(pc, callUuid);
            }
            if (!iceFailTimerRef.current) {
              iceFailTimerRef.current = setTimeout(() => {
                const latest = pcRef.current;
                if (latest && (latest.iceConnectionState === 'failed' || latest.connectionState === 'failed')) {
                  sendWs({ type: 'webrtc:failed', callUuid });
                }
              }, 8000);
            }
          }
        };
        pc.onconnectionstatechange = updateConnState;
        pc.oniceconnectionstatechange = updateConnState;

        const stream = await acquireLocalMedia(resolvedType, facingMode);
        if (stream) {
          stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        } else {
          try {
            pc.addTransceiver('audio', { direction: 'recvonly' });
            if (resolvedType === 'video') {
              pc.addTransceiver('video', { direction: 'recvonly' });
            }
          } catch {}
        }

        return pc;
      })().catch((err) => {
        pcPromiseRef.current = null;
        throw err;
      });

      return pcPromiseRef.current;
    },
    [acquireLocalMedia, applyAdaptiveBitrate, facingMode, sendWs, triggerIceRestart]
  );

  // Authenticated WebSocket lifecycle
  useEffect(() => {
    if (!user || !getToken()) {
      stopRinging();
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
      return;
    }

    let closedByCleanup = false;
    let reconnectTimer = null;
    let pingTimer = null;

    const connect = () => {
      const token = getToken();
      if (!token) return;
      const ws = new WebSocket(`${getWsBaseUrl()}/ws?token=${encodeURIComponent(token)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        // If reconnected mid-call (Wi-Fi <-> 4G handoff), retry ICE automatically!
        const active = callStateRef.current;
        const pc = pcRef.current;
        if (active && pc && (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed')) {
          triggerIceRestart(pc, active.callUuid);
        }
        clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
      };
      ws.onerror = () => {
        setWsConnected(false);
      };
      ws.onclose = () => {
        clearInterval(pingTimer);
        setWsConnected(false);
        if (!closedByCleanup) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };

      ws.onmessage = async (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'presence:update') {
          setPresenceMap((prev) => ({ ...prev, [msg.userId]: msg.isOnline }));
          return;
        }

        if (msg.type === 'notification:new') {
          setNotifBump((n) => n + 1);
          if (msg.notification?.title) notify(msg.notification.title, 'info');
          return;
        }

        if (msg.type === 'profile:updated') {
          refreshMe();
          return;
        }

        if (msg.type === 'session:revoked') {
          closedByCleanup = true;
          clearTimeout(reconnectTimer);
          clearInterval(pingTimer);
          cleanupMedia();
          notify(msg.message || 'Your session was signed out from another device.', 'error');
          logoutRef.current?.();
          return;
        }

        if (msg.type === 'call:subscription_required') {
          initiatingRef.current = false;
          stopRinging();
          setSubscriptionPrompt({
            reason: msg.reason,
            message: msg.message,
            ratePerMinute: msg.ratePerMinute || 30,
            walletBalance: msg.walletBalance ?? 0,
            pendingCall: null,
          });
          return;
        }

        if (msg.type === 'call:error') {
          initiatingRef.current = false;
          stopRinging();
          notify(msg.error || 'Call could not be connected', 'error');
          return;
        }

        if (msg.type === 'call:status_note' && msg.note) {
          notify(msg.note, 'info');
          return;
        }

        if (msg.type === 'call:ringing') {
          initiatingRef.current = false;
          callTypeRef.current = msg.callType;
          callSessionTokenRef.current = msg.callSessionToken || '';
          startOutgoingRingback();
          setCallState({
            callUuid: msg.callUuid,
            direction: 'outgoing',
            status: 'ringing',
            callType: msg.callType,
            peer: msg.peer,
            connectedSeconds: 0,
            durationFormatted: '00:00:00',
            ratePerMinute: msg.ratePerMinute || 30,
            walletBalance: msg.walletBalance ?? Number(user?.wallet_balance || 0),
            chargedInr: 0,
            remainingSeconds: msg.remainingSeconds,
            remainingFormatted: msg.remainingFormatted,
            iceStatus: 'ringing',
          });
          return;
        }

        if (msg.type === 'call:incoming') {
          callTypeRef.current = msg.callType;
          callSessionTokenRef.current = msg.callSessionToken || '';
          startIncomingRing(msg.peer?.name || 'Someone', msg.callType);
          setCallState({
            callUuid: msg.callUuid,
            direction: 'incoming',
            status: 'ringing',
            callType: msg.callType,
            peer: msg.peer,
            connectedSeconds: 0,
            durationFormatted: '00:00:00',
            earnedInr: 0,
            ratePerMinute: msg.ratePerMinute || 30,
            iceStatus: 'ringing',
          });
          return;
        }

        // Accepted by receiver -> stop ringing & begin HONEST 'connecting' WebRTC handshake
        if (msg.type === 'call:accepted') {
          stopRinging();
          callTypeRef.current = msg.callType;
          mediaConnectedSentRef.current = false;
          setCallState((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'connecting',
                  iceStatus: 'connecting',
                  ratePerMinute: msg.ratePerMinute ?? prev.ratePerMinute ?? 30,
                  walletBalance: msg.walletBalance ?? prev.walletBalance,
                  chargedInr: 0,
                  remainingSeconds: msg.remainingSeconds ?? prev.remainingSeconds,
                  remainingFormatted: msg.remainingFormatted ?? prev.remainingFormatted,
                }
              : prev
          );
          const pc = await ensurePeerConnection(msg.callUuid, msg.callType);
          isCallerRef.current = msg.role === 'caller';
          if (msg.role === 'caller') {
            try {
              const offer = await pc.createOffer({
                offerToReceiveAudio: true,
                offerToReceiveVideo: msg.callType === 'video',
              });
              await pc.setLocalDescription(offer);
              sendWs({ type: 'webrtc:offer', callUuid: msg.callUuid, callSessionToken: callSessionTokenRef.current, sdp: offer });
            } catch (err) {
              console.error('[WebRTC] Create offer error:', err);
              sendWs({ type: 'webrtc:failed', callUuid: msg.callUuid });
            }
          }
          return;
        }

        // Server confirmed REAL WebRTC media connection established — NOW show Connected & start timer!
        if (msg.type === 'call:media_connected') {
          stopRinging();
          setCallState((prev) =>
            prev && prev.callUuid === msg.callUuid
              ? {
                  ...prev,
                  status: 'connected',
                  iceStatus: 'connected',
                  ratePerMinute: msg.ratePerMinute ?? prev.ratePerMinute,
                  walletBalance: msg.walletBalance ?? prev.walletBalance,
                }
              : prev
          );
          return;
        }

        if (msg.type === 'call:handled_elsewhere') {
          cleanupMedia();
          setCallState(null);
          notify('Call answered on another device.', 'info');
          return;
        }

        if (msg.type === 'webrtc:offer') {
          try {
            const pc = await ensurePeerConnection(msg.callUuid, callTypeRef.current);
            if (pc.signalingState !== 'stable') {
              await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
            }
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            await flushIceCandidates(pc);
            if (pc.signalingState === 'have-remote-offer') {
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              sendWs({ type: 'webrtc:answer', callUuid: msg.callUuid, callSessionToken: callSessionTokenRef.current, sdp: answer });
            }
          } catch (err) {
            console.error('[WebRTC] Offer handle error:', err);
          }
          return;
        }

        if (msg.type === 'webrtc:answer') {
          try {
            const pc = pcRef.current || (await pcPromiseRef.current);
            if (pc && pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
              await flushIceCandidates(pc);
            }
          } catch (err) {
            console.error('[WebRTC] Answer handle error:', err);
          }
          return;
        }

        if (msg.type === 'webrtc:ice-candidate') {
          if (!msg.candidate) return;
          const pc = pcRef.current;
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
            } catch {}
          } else {
            pendingCandidatesRef.current.push(msg.candidate);
          }
          return;
        }

        if (msg.type === 'call:tick') {
          setCallState((prev) =>
            prev && prev.callUuid === msg.callUuid
              ? {
                  ...prev,
                  status: 'connected',
                  connectedSeconds: msg.connectedSeconds,
                  durationFormatted: msg.durationFormatted,
                  ratePerMinute: msg.ratePerMinute ?? prev.ratePerMinute,
                  chargedInr: msg.chargedInr ?? prev.chargedInr,
                  walletBalance: msg.walletBalance ?? prev.walletBalance,
                  remainingSeconds: msg.remainingSeconds ?? prev.remainingSeconds,
                  remainingFormatted: msg.remainingFormatted ?? prev.remainingFormatted,
                  earnedInr: msg.earnedInr ?? prev.earnedInr,
                }
              : prev
          );
          return;
        }

        if (msg.type === 'call:ended') {
          cleanupMedia();
          setCallState(null);
          setLastCallEndedAt(Date.now());
          if (user.role === 'male' && msg.walletBalance !== undefined) {
            updateWalletBalance(msg.walletBalance);
          }
          refreshMe();

          if (msg.endReason === 'insufficient_balance' || msg.endReason === 'hours_exhausted') {
            notify('Wallet balance finished! Recharge (₹30/min) to continue calling.', 'error');
            setSubscriptionPrompt({
              reason: 'INSUFFICIENT_BALANCE',
              message: 'Your Call Wallet reached ₹0. Add money (₹30/min) to continue talking.',
              ratePerMinute: msg.ratePerMinute || 30,
              walletBalance: 0,
              pendingCall: null,
            });
          } else if (msg.status === 'failed') {
            notify('Call connection failed — ₹0 charged. Please check internet and retry.', 'error');
          } else if (msg.status === 'rejected') {
            notify('Call declined — ₹0 charged.', 'info');
          } else if (msg.status === 'missed') {
            notify('Call unanswered — ₹0 charged.', 'info');
          } else if (msg.status === 'cancelled') {
            notify('Call cancelled — ₹0 charged.', 'info');
          } else if (msg.connectedSeconds > 0) {
            notify(
              user.role === 'female'
                ? `Call ended (${msg.durationFormatted}). Earned ₹${Number(msg.femaleEarnedInr || 0).toFixed(2)}`
                : `Call ended (${msg.durationFormatted}). Charged ₹${Number(msg.chargedInr || 0).toFixed(2)} • Wallet: ₹${Number(msg.walletBalance || 0).toFixed(2)}`,
              'success'
            );
          }
        }
      };
    };

    connect();

    return () => {
      closedByCleanup = true;
      clearTimeout(reconnectTimer);
      clearInterval(pingTimer);
      cleanupMedia();
      wsRef.current?.close();
    };
  }, [user?.id, user?.role, cleanupMedia, ensurePeerConnection, flushIceCandidates, notify, refreshMe, sendWs, updateWalletBalance, triggerIceRestart]);

  const startCall = useCallback(
    async (target, callType = 'video') => {
      unlockRingAudio();
      if (callStateRef.current || initiatingRef.current) {
        notify('A call is already in progress.', 'info');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        notify('No internet connection. Turn on Wi-Fi or Mobile Data to start a live call.', 'error');
        return;
      }
      const effConn = typeof navigator !== 'undefined' ? (navigator.connection?.effectiveType || '') : '';
      if (effConn === 'slow-2g' && callType === 'video') {
        notify('Very weak network detected — adjusting video quality automatically.', 'info');
      }
      initiatingRef.current = true;
      const isFemaleCaller = user?.role === 'female';
      const rate = Number(target.ratePerMinute || 30);
      try {
        const payload = isFemaleCaller
          ? { targetUserId: target.id, maleUserId: target.id, callType }
          : { femaleUserId: target.id, targetUserId: target.id, callType };
        const check = await apiFetch('/api/calls/preflight', {
          method: 'POST',
          body: payload,
        });
        if (!check.allowed) {
          initiatingRef.current = false;
          if (
            !isFemaleCaller &&
            (check.reason === 'INSUFFICIENT_BALANCE' ||
              check.reason === 'SUBSCRIPTION_REQUIRED' ||
              check.reason === 'SUBSCRIPTION_EXPIRED' ||
              check.reason === 'HOURS_EXHAUSTED')
          ) {
            setSubscriptionPrompt({
              reason: check.reason,
              ratePerMinute: check.ratePerMinute || rate,
              walletBalance: check.walletBalance ?? Number(user?.wallet_balance || 0),
              message: check.message,
              pendingCall: { host: target, callType },
            });
            return;
          }
          notify(check.message || 'Unable to start call right now', 'error');
          return;
        }
        const sent = sendWs({ type: 'call:initiate', ...payload });
        if (!sent) {
          initiatingRef.current = false;
          notify('Connecting to live call server... please try again in a moment.', 'error');
        }
      } catch (err) {
        initiatingRef.current = false;
        notify(err.message || 'Call check failed', 'error');
      }
    },
    [notify, sendWs, user?.role, user?.wallet_balance]
  );

  const acceptCall = () => {
    if (!callState) return;
    unlockRingAudio();
    stopRinging();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      notify('No internet connection. Turn on Wi-Fi or Mobile Data to accept this call.', 'error');
      return;
    }
    sendWs({ type: 'call:accept', callUuid: callState.callUuid, callSessionToken: callSessionTokenRef.current });
  };

  const rejectCall = () => {
    if (!callState) return;
    stopRinging();
    sendWs({ type: 'call:reject', callUuid: callState.callUuid });
  };

  const cancelOrEndCall = () => {
    if (!callState) return;
    stopRinging();
    if (callState.status === 'ringing' && callState.direction === 'outgoing') {
      sendWs({ type: 'call:cancel', callUuid: callState.callUuid });
    } else {
      sendWs({ type: 'call:end', callUuid: callState.callUuid });
    }
  };

  const retryCamera = async () => {
    if (!callState || !pcRef.current) return;
    const stream = await acquireLocalMedia(callState.callType, facingMode);
    if (!stream) return;
    stream.getTracks().forEach((track) => {
      const existing = pcRef.current.getSenders().find((s) => s.track?.kind === track.kind);
      if (existing) existing.replaceTrack(track);
      else pcRef.current.addTrack(track, stream);
    });
    setCameraOff(false);
    notify('Live camera/microphone connected!', 'success');
  };

  const toggleMic = () => {
    const next = !micMuted;
    localStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMicMuted(next);
  };

  const toggleCamera = () => {
    const next = !cameraOff;
    localStreamRef.current?.getVideoTracks().forEach((t) => (t.enabled = !next));
    setCameraOff(next);
  };

  const toggleSpeaker = () => setSpeakerMuted((s) => !s);

  const switchCamera = async () => {
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    if (!localStreamRef.current || !pcRef.current) return;
    const oldVideoTracks = [...localStreamRef.current.getVideoTracks()];
    if (oldVideoTracks.length === 0) return;

    try {
      oldVideoTracks.forEach((t) => t.stop());
      let newStream;
      try {
        newStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: nextFacing } } });
      } catch {
        newStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: nextFacing } });
      }
      const newTrack = newStream.getVideoTracks()[0];
      const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && newTrack) await sender.replaceTrack(newTrack);
      oldVideoTracks.forEach((t) => localStreamRef.current.removeTrack(t));
      localStreamRef.current.addTrack(newTrack);
      setFacingMode(nextFacing);
      setCameraOff(false);
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
    } catch {
      try {
        const restore = await navigator.mediaDevices.getUserMedia({ video: { facingMode } });
        const rTrack = restore.getVideoTracks()[0];
        const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
        if (sender && rTrack) await sender.replaceTrack(rTrack);
        oldVideoTracks.forEach((t) => localStreamRef.current.removeTrack(t));
        localStreamRef.current.addTrack(rTrack);
        setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      } catch {}
      notify('Only one camera available on this device', 'info');
    }
  };

  return (
    <CallContext.Provider
      value={{
        wsConnected,
        networkInfo,
        qualityInfo,
        callState,
        lastCallEndedAt,
        notifBump,
        localStream,
        remoteStream,
        micMuted,
        cameraOff,
        speakerMuted,
        mediaNotice,
        presenceMap,
        subscriptionPrompt,
        setSubscriptionPrompt,
        startCall,
        acceptCall,
        rejectCall,
        cancelOrEndCall,
        retryCamera,
        toggleMic,
        toggleCamera,
        toggleSpeaker,
        switchCamera,
      }}
    >
      {children}
    </CallContext.Provider>
  );
}

export function useCall() {
  return useContext(CallContext);
}
