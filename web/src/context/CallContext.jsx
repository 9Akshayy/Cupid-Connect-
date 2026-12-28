import React, { createContext, useContext, useState, useRef, useEffect, useCallback } from 'react';
import { apiFetch, getToken, getWsBaseUrl } from '../lib/api';
import { useAuth } from './AuthContext';

const CallContext = createContext(null);

export function CallProvider({ children }) {
  const { user, subscription, offlineMode, refreshMe, updateWalletBalance, notify } = useAuth();
  const wsRef = useRef(null);
  const pcRef = useRef(null);
  const pcPromiseRef = useRef(null);
  const pendingCandidatesRef = useRef([]);
  const callTypeRef = useRef('video');
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);

  const [wsConnected, setWsConnected] = useState(false);
  const [callState, setCallState] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [facingMode, setFacingMode] = useState('user');
  const [mediaNotice, setMediaNotice] = useState('');
  const [subscriptionPrompt, setSubscriptionPrompt] = useState(null);
  const [presenceMap, setPresenceMap] = useState({});
  const isCallerRef = useRef(false);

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

  useEffect(() => {
    const sync = () => setNetworkInfo(readNetworkInfo());
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    conn?.addEventListener?.('change', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
      conn?.removeEventListener?.('change', sync);
    };
  }, []);

  const sendWs = useCallback((payload) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const cleanupMedia = useCallback(() => {
    isCallerRef.current = false;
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
      setMediaNotice('Camera/mic requires HTTPS or localhost in Android Chrome.');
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
      // Fallback: if video camera fails/blocked, still try audio-only so call connects!
      if (callType === 'video') {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          localStreamRef.current = audioOnly;
          setLocalStream(audioOnly);
          setCameraOff(true);
          setMediaNotice('Camera unavailable — connected with microphone audio.');
          return audioOnly;
        } catch {}
      }
      setMediaNotice(
        err?.name === 'NotAllowedError'
          ? 'Please allow camera & microphone permissions to share live video.'
          : 'No camera/mic found — connected in signaling mode.'
      );
      return null;
    }
  }, []);

  const flushIceCandidates = useCallback(async (pc) => {
    if (!pc.remoteDescription) return;
    const queued = pendingCandidatesRef.current.splice(0, pendingCandidatesRef.current.length);
    for (const c of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {}
    }
  }, []);

  // Single idempotent PeerConnection creator (fixes offer/answer race condition!)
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
        } catch {}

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
            sendWs({ type: 'webrtc:ice-candidate', callUuid, candidate: event.candidate });
          }
        };

        const updateConnState = async () => {
          const st = pc.connectionState || pc.iceConnectionState || 'connecting';
          setCallState((prev) => (prev ? { ...prev, iceStatus: st } : prev));
          // Auto ICE restart if mobile network switched Wi-Fi <-> 4G/5G and connection dropped
          if (pc.iceConnectionState === 'failed' && isCallerRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
            try {
              const restartOffer = await pc.createOffer({ iceRestart: true });
              await pc.setLocalDescription(restartOffer);
              sendWs({ type: 'webrtc:offer', callUuid, sdp: restartOffer });
            } catch {}
          }
        };
        pc.onconnectionstatechange = updateConnState;
        pc.oniceconnectionstatechange = updateConnState;

        const stream = await acquireLocalMedia(resolvedType, facingMode);
        if (stream) {
          stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        } else {
          // Ensure SDP includes recvonly transceivers so peer still sends video/audio!
          try {
            pc.addTransceiver('audio', { direction: 'recvonly' });
            if (resolvedType === 'video') {
              pc.addTransceiver('video', { direction: 'recvonly' });
            }
          } catch {}
        }

        return pc;
      })();

      return pcPromiseRef.current;
    },
    [acquireLocalMedia, facingMode, sendWs]
  );

  // Authenticated WebSocket lifecycle
  useEffect(() => {
    if (!user || offlineMode || getToken().startsWith('offline_demo_')) {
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
        clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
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

        if (msg.type === 'call:subscription_required') {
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
          notify(msg.error || 'Call could not be connected', 'error');
          return;
        }

        if (msg.type === 'call:ringing') {
          callTypeRef.current = msg.callType;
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

        if (msg.type === 'call:accepted') {
          callTypeRef.current = msg.callType;
          setCallState((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'connected',
                  iceStatus: 'connecting',
                  ratePerMinute: msg.ratePerMinute ?? prev.ratePerMinute ?? 30,
                  walletBalance: msg.walletBalance ?? prev.walletBalance,
                  chargedInr: msg.chargedInr ?? 0,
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
              sendWs({ type: 'webrtc:offer', callUuid: msg.callUuid, sdp: offer });
            } catch (err) {
              console.error('[WebRTC] Create offer error:', err);
            }
          }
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
              sendWs({ type: 'webrtc:answer', callUuid: msg.callUuid, sdp: answer });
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
  }, [user?.id, user?.role, offlineMode, cleanupMedia, ensurePeerConnection, flushIceCandidates, notify, refreshMe, sendWs]);

  const startCall = useCallback(
    async (host, callType = 'video') => {
      // Live video & audio calls require active Wi-Fi or Mobile Data
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        notify('No internet connection. Turn on Wi-Fi or Mobile Data to start a live call.', 'error');
        return;
      }
      const rate = Number(host.ratePerMinute || 30);
      if (offlineMode) {
        const bal = Number(user?.wallet_balance || 0);
        if (bal < rate) {
          setSubscriptionPrompt({
            reason: 'INSUFFICIENT_BALANCE',
            ratePerMinute: rate,
            walletBalance: bal,
            message: `Calls cost ₹${rate}/minute. Add money (min ₹${rate}) to call ${host.fullName}.`,
            pendingCall: { host, callType },
          });
          return;
        }
        callTypeRef.current = callType;
        setCallState({
          callUuid: `demo-${Date.now()}`,
          direction: 'outgoing',
          status: 'connected',
          callType,
          peer: { id: host.id, publicId: host.publicId, name: host.fullName, photoUrl: host.photoUrl, city: host.city },
          connectedSeconds: 0,
          durationFormatted: '00:00:00',
          ratePerMinute: rate,
          walletBalance: bal,
          chargedInr: 0,
          remainingSeconds: Math.floor((bal / rate) * 60),
          iceStatus: 'demo-preview',
        });
        acquireLocalMedia(callType, facingMode);
        return;
      }
      try {
        const check = await apiFetch('/api/calls/preflight', {
          method: 'POST',
          body: { femaleUserId: host.id, callType },
        });
        if (!check.allowed) {
          if (
            check.reason === 'INSUFFICIENT_BALANCE' ||
            check.reason === 'SUBSCRIPTION_REQUIRED' ||
            check.reason === 'SUBSCRIPTION_EXPIRED' ||
            check.reason === 'HOURS_EXHAUSTED'
          ) {
            setSubscriptionPrompt({
              reason: check.reason,
              ratePerMinute: check.ratePerMinute || rate,
              walletBalance: check.walletBalance ?? Number(user?.wallet_balance || 0),
              message: check.message,
              pendingCall: { host, callType },
            });
            return;
          }
          notify(check.message || 'Unable to start call right now', 'error');
          return;
        }
        const sent = sendWs({ type: 'call:initiate', femaleUserId: host.id, callType });
        if (!sent) notify('Reconnecting live call server... please try again.', 'error');
      } catch (err) {
        notify(err.message || 'Call check failed', 'error');
      }
    },
    [notify, sendWs, offlineMode, user?.wallet_balance, acquireLocalMedia, facingMode]
  );

  const acceptCall = () => {
    if (!callState) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      notify('No internet connection. Turn on Wi-Fi or Mobile Data to accept this call.', 'error');
      return;
    }
    sendWs({ type: 'call:accept', callUuid: callState.callUuid });
  };

  const rejectCall = () => {
    if (!callState) return;
    sendWs({ type: 'call:reject', callUuid: callState.callUuid });
  };

  const cancelOrEndCall = () => {
    if (!callState) return;
    if (String(callState.callUuid).startsWith('demo-')) {
      cleanupMedia();
      setCallState(null);
      notify('Call ended (Demo Preview)', 'info');
      return;
    }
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

    // Android phones often allow only ONE active camera session at a time:
    // stop old track before opening the opposite camera, then replaceTrack cleanly.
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
      // Restore previous camera gracefully if only one camera exists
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
        callState,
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
