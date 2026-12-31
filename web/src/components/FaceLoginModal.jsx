import React, { useEffect, useRef, useState } from 'react';
import { ScanFace, X, CheckCircle2, AlertCircle, Camera, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

function extractFaceDescriptor(videoEl) {
  const vw = videoEl.videoWidth || 320;
  const vh = videoEl.videoHeight || 240;
  const cropSize = Math.min(vw, vh) * 0.62;
  const sx = (vw - cropSize) / 2;
  const sy = (vh - cropSize) / 2.2;

  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 8;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(videoEl, sx, sy, cropSize, cropSize, 0, 0, 8, 8);
  const { data } = ctx.getImageData(0, 0, 8, 8);

  const vec = [];
  for (let i = 0; i < data.length; i += 4) {
    // Perceived grayscale luminance
    vec.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
  }
  const mean = vec.reduce((a, b) => a + b, 0) / vec.length;
  const centered = vec.map((v) => v - mean);
  const norm = Math.sqrt(centered.reduce((a, b) => a + b * b, 0)) || 1;
  return centered.map((v) => Number((v / norm).toFixed(4)));
}

export default function FaceLoginModal({
  isOpen,
  mode = 'login', // 'login' | 'enroll'
  identifierHint = '',
  onClose,
  onSuccess,
}) {
  const { faceLogin, enrollFace, notify } = useAuth();
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [status, setStatus] = useState('starting'); // starting | ready | scanning | success | error
  const [message, setMessage] = useState('Starting front camera...');

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const startCamera = async () => {
    setStatus('starting');
    setMessage('Starting front camera...');
    stopCamera();
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('error');
      setMessage('Camera requires HTTPS or localhost. Allow camera access and retry.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'user' }, width: { ideal: 480 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setStatus('ready');
      setMessage(
        mode === 'enroll'
          ? 'Center your face inside the oval to enable Face Login.'
          : 'Look straight into the oval to sign in instantly.'
      );
    } catch {
      setStatus('error');
      setMessage('Camera permission denied or no front camera detected.');
    }
  };

  useEffect(() => {
    if (isOpen) {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [isOpen, mode]);

  if (!isOpen) return null;

  const handleCapture = async () => {
    if (!videoRef.current || status !== 'ready') return;
    setStatus('scanning');
    setMessage(mode === 'enroll' ? 'Saving secure face template...' : 'Matching your face...');

    try {
      const descriptor = extractFaceDescriptor(videoRef.current);
      if (mode === 'enroll') {
        await enrollFace(descriptor);
        setStatus('success');
        setMessage('Face Login enabled! Next time sign in with one tap.');
        notify('Face Login enabled!', 'success');
      } else {
        const res = await faceLogin(descriptor, identifierHint);
        setStatus('success');
        setMessage(`Welcome back, ${res.user.full_name.split(' ')[0]}!`);
      }
      setTimeout(() => {
        stopCamera();
        onSuccess?.();
        onClose();
      }, 650);
    } catch (err) {
      setStatus('ready');
      setMessage(err.message || 'Face scan did not match. Please try again.');
      notify(err.message || 'Face scan failed', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-indigo-950/70 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-[380px] rounded-[30px] bg-white p-6 text-center shadow-2xl">
        <button
          onClick={() => {
            stopCamera();
            onClose();
          }}
          aria-label="Close Face Login modal"
          className="absolute right-4 top-4 rounded-full bg-purple-50 p-1.5 text-purple-700 hover:bg-purple-100"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl cupid-btn-grad text-white shadow-btn">
          <ScanFace className="h-6 w-6" />
        </div>
        <h3 className="mt-3 text-xl font-extrabold text-[#1E1646]">
          {mode === 'enroll' ? 'Enable Face Login' : 'Face Login'}
        </h3>
        <p className="mt-1 text-xs text-slate-500">{message}</p>

        {/* Circular / Oval Camera Viewport */}
        <div className="relative mx-auto my-5 h-56 w-48 overflow-hidden rounded-[50%] border-4 border-purple-200 bg-[#1B102E] shadow-inner">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="h-full w-full object-cover scale-x-[-1]"
          />
          {status === 'scanning' && (
            <div className="absolute inset-0 bg-purple-600/20 border-4 border-pink-400 rounded-[50%] animate-pulse" />
          )}
          {status === 'success' && (
            <div className="absolute inset-0 flex items-center justify-center bg-emerald-600/80">
              <CheckCircle2 className="h-16 w-16 text-white" />
            </div>
          )}
          {status === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#1B102E]/95 p-4 text-white">
              <AlertCircle className="h-10 w-10 text-amber-400 mb-2" />
              <span className="text-[11px] leading-snug">Camera unavailable</span>
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="space-y-2.5">
          {status === 'error' ? (
            <button onClick={startCamera} className="btn-primary w-full py-3 rounded-full">
              <RefreshCw className="h-4 w-4" /> Retry Camera
            </button>
          ) : (
            <button
              onClick={handleCapture}
              disabled={status !== 'ready'}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#5B21B6] via-[#8B2CE2] to-[#EC4899] py-3.5 text-sm font-extrabold text-white shadow-btn disabled:opacity-50 transition active:scale-[0.98]"
            >
              <Camera className="h-4 w-4" />
              {status === 'scanning'
                ? 'Verifying...'
                : mode === 'enroll'
                ? 'Capture & Enable Face Login'
                : 'Scan Face & Login'}
            </button>
          )}

          <button
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="btn-secondary w-full py-2.5 rounded-full text-xs"
          >
            {mode === 'enroll' ? 'Skip for Now' : 'Use Password Instead'}
          </button>
        </div>

        <div className="mt-4 flex items-center justify-center gap-1.5 text-[10px] font-medium text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
          <span>On-device signature only • Raw video is never uploaded</span>
        </div>
      </div>
    </div>
  );
}
