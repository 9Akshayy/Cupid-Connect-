/**
 * Lightweight Web Audio API ringtone & ringback synthesizer
 * - Zero external audio assets required
 * - Automatically unlocks on user gesture
 * - Triggers vibration on Android & browser Notifications when tab is hidden
 * - Guaranteed clean stop on accept / reject / cancel / disconnect / unmount
 */

let audioCtx = null;
let ringInterval = null;
let vibeInterval = null;
let isVibrating = false;
let titleInterval = null;
let activeNotification = null;
let originalTitle = typeof document !== 'undefined' ? document.title : 'CupidConnect';

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx || audioCtx.state === 'closed') {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockRingAudio() {
  try {
    getAudioContext();
  } catch {}
}

function playToneBurst(freqs, startOffset, durationSec, volume = 0.08, type = 'sine') {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime + startOffset;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.03);
  gain.gain.setValueAtTime(volume, Math.max(now + 0.04, now + durationSec - 0.06));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  gain.connect(ctx.destination);

  for (const f of freqs) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f, now);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }
}

export function startIncomingRing(callerName = 'Someone', callType = 'video') {
  stopRinging();

  const playCycle = () => {
    try {
      // Pleasant dual-chime melodic incoming ring
      playToneBurst([523.25, 659.25], 0, 0.35, 0.09, 'sine');
      playToneBurst([659.25, 783.99], 0.38, 0.4, 0.09, 'sine');
      playToneBurst([523.25, 659.25], 0.85, 0.35, 0.08, 'sine');
    } catch {}
  };

  playCycle();
  ringInterval = setInterval(playCycle, 2400);

  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    try {
      isVibrating = true;
      navigator.vibrate([350, 200, 350]);
      vibeInterval = setInterval(() => {
        try { navigator.vibrate([350, 200, 350]); } catch {}
      }, 2400);
    } catch {}
  }

  // Flash browser tab title so user notices even while multitasking
  if (typeof document !== 'undefined') {
    originalTitle = document.title || 'CupidConnect';
    let toggle = false;
    titleInterval = setInterval(() => {
      toggle = !toggle;
      document.title = toggle
        ? `📞 ${callerName} is Calling You!`
        : originalTitle;
    }, 900);

    // Optional native Browser Notification if permitted and app/tab isn't focused
    if (
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted' &&
      (document.hidden || !document.hasFocus())
    ) {
      try {
        activeNotification = new Notification(`${callerName} is Calling You`, {
          body: `Incoming private ${callType} call on CupidConnect. Tap to answer.`,
          icon: '/logo.jpg',
          tag: 'cupidconnect-incoming-call',
          requireInteraction: true,
        });
        activeNotification.onclick = () => {
          window.focus();
          activeNotification?.close();
        };
      } catch {}
    }
  }
}

export function startOutgoingRingback() {
  stopRinging();

  const playCycle = () => {
    try {
      // Soft standard ringback pulse (440 + 480 Hz)
      playToneBurst([440, 480], 0, 1.0, 0.04, 'sine');
    } catch {}
  };

  playCycle();
  ringInterval = setInterval(playCycle, 3200);
}

export function stopRinging() {
  if (ringInterval) {
    clearInterval(ringInterval);
    ringInterval = null;
  }
  if (vibeInterval) {
    clearInterval(vibeInterval);
    vibeInterval = null;
  }
  if (titleInterval) {
    clearInterval(titleInterval);
    titleInterval = null;
    if (typeof document !== 'undefined') {
      document.title = originalTitle || 'CupidConnect';
    }
  }
  if (isVibrating && typeof navigator !== 'undefined' && navigator.vibrate) {
    isVibrating = false;
    try { navigator.vibrate(0); } catch {}
  }
  if (activeNotification) {
    try { activeNotification.close(); } catch {}
    activeNotification = null;
  }
}

export function requestNotificationPermissionQuietly() {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  } catch {}
}
