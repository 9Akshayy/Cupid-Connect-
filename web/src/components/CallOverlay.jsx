import React, { useEffect, useRef } from 'react';
import {
  Phone,
  PhoneOff,
  Mic,
  MicOff,
  Video,
  VideoOff,
  SwitchCamera,
  Volume2,
  VolumeX,
  IndianRupee,
  RefreshCw,
} from 'lucide-react';
import { useCall } from '../context/CallContext';
import { useAuth } from '../context/AuthContext';
import { formatINR } from '../lib/api';

export default function CallOverlay() {
  const { user } = useAuth();
  const {
    callState,
    localStream,
    remoteStream,
    micMuted,
    cameraOff,
    speakerMuted,
    mediaNotice,
    networkInfo,
    qualityInfo,
    acceptCall,
    rejectCall,
    cancelOrEndCall,
    retryCamera,
    toggleMic,
    toggleCamera,
    toggleSpeaker,
    switchCamera,
  } = useCall();

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
      localVideoRef.current.play?.().catch(() => {});
    }
  }, [localStream, callState?.status]);

  const remoteTrackCount = remoteStream?.getTracks()?.length || 0;
  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      if (remoteVideoRef.current.srcObject !== remoteStream) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
      remoteVideoRef.current.play?.().catch(() => {});
    }
    if (remoteAudioRef.current && remoteStream) {
      if (remoteAudioRef.current.srcObject !== remoteStream) {
        remoteAudioRef.current.srcObject = remoteStream;
      }
      remoteAudioRef.current.play?.().catch(() => {});
    }
  }, [remoteStream, remoteTrackCount, callState?.status]);

  useEffect(() => {
    const onVis = () => {
      if (!document.hidden) {
        localVideoRef.current?.play?.().catch(() => {});
        remoteVideoRef.current?.play?.().catch(() => {});
        remoteAudioRef.current?.play?.().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  if (!callState) return null;

  const isIncomingRinging = callState.direction === 'incoming' && callState.status === 'ringing';
  const isConnecting = callState.status === 'connecting';
  const isConnected = callState.status === 'connected';
  const isReconnecting = isConnected && (callState.iceStatus === 'reconnecting' || callState.iceStatus === 'failed');
  const isVideo = callState.callType === 'video';
  const hasRemoteVideo = isVideo && remoteStream?.getVideoTracks()?.length > 0;
  const hasLocalVideo = isVideo && localStream?.getVideoTracks()?.length > 0 && !cameraOff;
  const peerName = callState.peer?.name || 'Someone';

  const qualityTag = qualityInfo?.label
    ? ` • ${qualityInfo.label}${qualityInfo.rttMs !== null ? ` ${qualityInfo.rttMs}ms` : ''}`
    : '';

  const statusPillText = isConnected
    ? isReconnecting
      ? `Reconnecting... • ${networkInfo?.online ? networkInfo.label : 'Offline'}`
      : `Connected • ${networkInfo?.online ? networkInfo.label : 'Offline'}${qualityTag}`
    : isConnecting
    ? `Connecting live ${isVideo ? 'video' : 'audio'}...`
    : isIncomingRinging
    ? `Incoming ${isVideo ? 'Video' : 'Audio'} Call`
    : 'Ringing...';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 backdrop-blur-md">
      <div className="relative h-full w-full max-w-[430px] flex flex-col justify-between bg-[#1B102E] text-white overflow-hidden shadow-2xl">
        {/* Always-present dedicated audio element for echo-free remote playback */}
        <audio ref={remoteAudioRef} autoPlay playsInline muted={speakerMuted} />

        {/* Full-screen remote video (muted so dedicated <audio> is single output!) */}
        {(isConnected || isConnecting) && hasRemoteVideo ? (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <img
            src={callState.peer?.photoUrl || '/avatars/female_1.jpg'}
            onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/avatars/female_1.jpg'; }}
            alt={peerName}
            className="absolute inset-0 h-full w-full object-cover object-top"
          />
        )}

        <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/75 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-96 bg-gradient-to-t from-black/95 via-black/60 to-transparent" />

        {/* Top Bar: Honest status pill + timer | Local PiP */}
        <div className="relative z-10 flex items-start justify-between p-4 pt-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full bg-black/60 px-3.5 py-1.5 text-sm font-bold tabular-nums backdrop-blur-md">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  isConnected && !isReconnecting
                    ? 'bg-emerald-400 animate-pulse'
                    : isConnecting || isReconnecting
                    ? 'bg-amber-400 animate-ping'
                    : 'bg-pink-400 animate-pulse'
                }`}
              />
              <span>{isConnected ? callState.durationFormatted || '00:00:00' : isConnecting ? 'Connecting...' : 'Ringing'}</span>
            </div>
            <div className="block w-fit rounded-full bg-black/50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-purple-100 backdrop-blur-md">
              {statusPillText}
            </div>
          </div>

          <div className="h-32 w-24 overflow-hidden rounded-2xl border-2 border-white/85 bg-[#2E1065] shadow-2xl shrink-0">
            {hasLocalVideo ? (
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className="h-full w-full object-cover scale-x-[-1]"
              />
            ) : (
              <img
                src={user?.photo_url || '/avatars/male_1.jpg'}
                onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/avatars/male_1.jpg'; }}
                alt={user?.full_name}
                className="h-full w-full object-cover object-top"
              />
            )}
          </div>
        </div>

        {/* Bottom Stack: Caller Banner (above buttons so caller's face stays unobstructed!) + Controls */}
        <div className="relative z-10 px-4 pb-8 space-y-4">
          {!isConnected && (
            <div className="flex flex-col items-center text-center px-2 pb-1">
              <div className="relative mb-2.5">
                <span className="absolute -inset-2.5 rounded-full border-2 border-pink-400/70 ring-pulse" />
                <div className="rounded-full bg-purple-900/85 border border-white/30 px-4 py-1 text-xs font-bold backdrop-blur">
                  {isConnecting
                    ? `Connecting ${isVideo ? 'Video' : 'Audio'} with ${peerName}...`
                    : isIncomingRinging
                    ? `Incoming ${isVideo ? 'Video' : 'Audio'} Call`
                    : `Calling ${peerName}...`}
                </div>
              </div>
              <h2 className="text-[26px] font-extrabold drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)] leading-tight">
                {isIncomingRinging ? `${peerName} is Calling You` : peerName}
              </h2>
              <p className="text-xs font-semibold text-purple-100 mt-1 drop-shadow">
                {callState.peer?.publicId} • {callState.peer?.city || 'Mumbai'}
              </p>
              {isConnecting && (
                <p className="mt-2 rounded-full bg-black/60 px-3 py-1 text-[11px] font-medium text-amber-200">
                  Billing starts only after live connection succeeds
                </p>
              )}
            </div>
          )}
          {isConnected && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {user?.role === 'male' ? (
                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center gap-1 rounded-full bg-rose-600/85 px-3 py-1.5 text-xs font-bold text-white backdrop-blur-md tabular-nums">
                    <IndianRupee className="h-3.5 w-3.5" />
                    <span>{Number(callState.chargedInr || 0).toFixed(2)}</span>
                    <span className="text-[10px] opacity-85">@ ₹{callState.ratePerMinute || 30}/m</span>
                  </div>
                  <div className="inline-flex items-center rounded-full bg-black/60 px-3 py-1.5 text-xs font-bold text-[#FDE047] backdrop-blur-md tabular-nums">
                    Wallet: {formatINR(callState.walletBalance ?? user?.wallet_balance ?? 0)}
                  </div>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1 rounded-full bg-emerald-600/85 px-3.5 py-1.5 text-xs font-bold text-white backdrop-blur-md">
                  <IndianRupee className="h-3.5 w-3.5" /> Earned: {formatINR(callState.earnedInr || 0)}
                </div>
              )}

              {mediaNotice && (
                <button
                  onClick={retryCamera}
                  className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-3 py-1 text-[10px] font-bold text-white shadow"
                >
                  <RefreshCw className="h-3 w-3" /> Enable Cam
                </button>
              )}
            </div>
          )}

          {(!networkInfo?.online || isReconnecting || qualityInfo?.tier === 'weak') && (
            <div className="rounded-xl bg-amber-600/90 border border-amber-300/40 px-3 py-1.5 text-[11px] font-bold text-white text-center backdrop-blur">
              {!networkInfo?.online
                ? 'No Wi-Fi / Mobile Data detected — reconnecting...'
                : isReconnecting
                ? 'Weak connection — attempting automatic reconnect...'
                : `Weak network (${qualityInfo.lossPct}% loss • ${qualityInfo.jitterMs}ms jitter) — adjusting video quality...`}
            </div>
          )}

          {mediaNotice && (
            <div className="rounded-xl bg-black/55 border border-white/15 px-3 py-1.5 text-[11px] text-amber-200 text-center backdrop-blur">
              {mediaNotice}
            </div>
          )}

          {isIncomingRinging ? (
            <div className="flex flex-col items-center gap-3 pt-1">
              <p className="text-xs bg-black/60 px-4 py-1.5 rounded-full">
                {user?.role === 'female' ? (
                  <>Earn <strong>{formatINR(callState.ratePerMinute || 30)}/min</strong> once connected</>
                ) : (
                  <>Call rate <strong>{formatINR(callState.ratePerMinute || 30)}/min</strong> once connected</>
                )}
              </p>
              <div className="flex items-center gap-12">
                <div className="flex flex-col items-center gap-1.5">
                  <button
                    onClick={rejectCall}
                    aria-label="Reject Call"
                    className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600 text-white shadow-2xl active:scale-95 transition"
                  >
                    <PhoneOff className="h-7 w-7" />
                  </button>
                  <span className="text-xs font-bold text-rose-200">Reject Call</span>
                </div>
                <div className="flex flex-col items-center gap-1.5">
                  <button
                    onClick={acceptCall}
                    aria-label="Accept Call"
                    className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-2xl active:scale-95 transition animate-bounce"
                  >
                    <Phone className="h-7 w-7" />
                  </button>
                  <span className="text-xs font-bold text-emerald-200">Accept Call</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className={`grid ${isVideo ? 'grid-cols-4' : 'grid-cols-2 max-w-[220px] mx-auto'} gap-2 text-center`}>
                <button onClick={toggleMic} aria-label={micMuted ? 'Unmute Microphone' : 'Mute Microphone'} className="flex flex-col items-center gap-1.5">
                  <div className={`flex h-12 w-12 items-center justify-center rounded-full backdrop-blur-md transition ${micMuted ? 'bg-rose-500' : 'bg-white/20 hover:bg-white/30'}`}>
                    {micMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                  </div>
                  <span className="text-[11px] font-semibold">{micMuted ? 'Unmute' : 'Mute'}</span>
                </button>
                {isVideo && (
                  <>
                    <button onClick={toggleCamera} aria-label={cameraOff ? 'Turn Camera On' : 'Turn Camera Off'} className="flex flex-col items-center gap-1.5">
                      <div className={`flex h-12 w-12 items-center justify-center rounded-full backdrop-blur-md transition ${cameraOff ? 'bg-rose-500' : 'bg-white/20 hover:bg-white/30'}`}>
                        {cameraOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
                      </div>
                      <span className="text-[11px] font-semibold">{cameraOff ? 'Cam On' : 'Camera'}</span>
                    </button>
                    <button onClick={switchCamera} aria-label="Switch Camera" className="flex flex-col items-center gap-1.5">
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/20 hover:bg-white/30 backdrop-blur-md transition">
                        <SwitchCamera className="h-5 w-5" />
                      </div>
                      <span className="text-[11px] font-semibold">Switch</span>
                    </button>
                  </>
                )}
                <button onClick={toggleSpeaker} aria-label={speakerMuted ? 'Unmute Speaker' : 'Mute Speaker'} className="flex flex-col items-center gap-1.5">
                  <div className={`flex h-12 w-12 items-center justify-center rounded-full backdrop-blur-md transition ${speakerMuted ? 'bg-amber-500' : 'bg-white/20 hover:bg-white/30'}`}>
                    {speakerMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
                  </div>
                  <span className="text-[11px] font-semibold">{speakerMuted ? 'Muted' : 'Speaker'}</span>
                </button>
              </div>
              <div className="flex flex-col items-center gap-1">
                <button
                  onClick={cancelOrEndCall}
                  aria-label="End Call"
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-[#EF4444] text-white shadow-[0_8px_28px_rgba(239,68,68,0.55)] active:scale-95 transition"
                >
                  <PhoneOff className="h-7 w-7" />
                </button>
                <span className="text-[11px] font-bold text-rose-100">
                  {callState.status === 'ringing' ? 'Cancel Call' : 'End Call'}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
