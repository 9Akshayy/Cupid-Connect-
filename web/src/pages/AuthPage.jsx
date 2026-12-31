import React, { useState } from 'react';
import {
  User,
  UserPlus,
  Lock,
  Eye,
  EyeOff,
  Calendar,
  MapPin,
  Camera,
  ChevronLeft,
  ChevronRight,
  Heart,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Settings,
  ScanFace,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, isNativeAndroid, getApiBaseUrl, setApiBaseUrl } from '../lib/api';
import CupidLogo from '../components/CupidLogo';
import FaceLoginModal from '../components/FaceLoginModal';

export default function AuthPage() {
  const { login, register, notify } = useAuth();
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot'
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [showServerConfig, setShowServerConfig] = useState(() => isNativeAndroid() && !getApiBaseUrl());
  const [serverDraft, setServerDraft] = useState(() => getApiBaseUrl());
  const [showFaceModal, setShowFaceModal] = useState(false);

  // Login — User ID / Username + Password ONLY
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // Registration
  const [reg, setReg] = useState({
    fullName: '',
    username: '',
    password: '',
    confirmPassword: '',
    dateOfBirth: '1997-05-14',
    gender: 'male',
    city: 'Mumbai',
    bio: '',
    securityQuestion: 'What is your favorite city?',
    securityAnswer: '',
    category: 'young_adult',
    upiId: '',
    consentAccepted: false,
  });
  const [agreedTerms, setAgreedTerms] = useState(true);
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');

  // Forgot Password (No OTP / No Email)
  const [forgotStep, setForgotStep] = useState(1);
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotQuestion, setForgotQuestion] = useState('');
  const [forgotDob, setForgotDob] = useState('');
  const [forgotAnswer, setForgotAnswer] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');

  const handleLogin = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setBusy(true);
    try {
      await login(identifier, password);
    } catch (err) {
      setErrorMsg(err.message || 'Login failed. Please check your credentials.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (isNativeAndroid() && !getApiBaseUrl()) {
      setShowServerConfig(true);
      return setErrorMsg('Please enter and save your live HTTPS Render server URL above before registering.');
    }
    if (!/^[a-zA-Z0-9_.-]{3,40}$/.test(reg.username.trim())) {
      return setErrorMsg('Username must be 3–40 characters using only letters, numbers, _, ., or - (no spaces or @).');
    }
    if (!agreedTerms) return setErrorMsg('Please confirm you are 18+ and accept Terms & Privacy Policy.');
    if (reg.password !== reg.confirmPassword) return setErrorMsg('Passwords do not match.');
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(reg).forEach(([k, v]) => fd.append(k, k === 'username' ? String(v).trim() : String(v)));
      if (photoFile) fd.append('photo', photoFile);
      await register(fd);
    } catch (err) {
      setErrorMsg(err.message || 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleLookup = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setBusy(true);
    try {
      const data = await apiFetch('/api/auth/forgot-password/lookup', {
        method: 'POST',
        body: { identifier: forgotIdentifier },
      });
      setForgotQuestion(data.securityQuestion);
      setForgotStep(2);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setBusy(true);
    try {
      const data = await apiFetch('/api/auth/forgot-password/reset', {
        method: 'POST',
        body: {
          identifier: forgotIdentifier,
          dateOfBirth: forgotDob,
          securityAnswer: forgotAnswer,
          newPassword: forgotNewPassword,
        },
      });
      notify(data.message, 'success');
      setMode('login');
      setForgotStep(1);
      setIdentifier(forgotIdentifier);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex justify-center bg-[#EBE5FA]">
      {/* Exact 430px Mobile App Frame matching uploaded Login reference */}
      <div className="relative w-full max-w-[430px] min-h-screen flex flex-col bg-white shadow-[0_0_60px_rgba(91,33,182,0.16)] border-x border-purple-100 overflow-x-hidden">
        {/* LOGIN SCREEN — Exact Match to Uploaded Reference */}
        {mode === 'login' && (
          <div className="flex-1 flex flex-col relative">
            {/* Soft Pink-Lavender Top Backdrop + Couple Banner */}
            <div className="relative bg-gradient-to-b from-[#FDF2F8] via-[#FAF5FF] to-[#E9D5FF] pt-6 pb-2 overflow-hidden">
              {/* Decorative soft hearts */}
              <Heart className="absolute top-24 left-4 h-6 w-6 text-pink-500 fill-pink-500 drop-shadow-sm float-heart" />
              <Heart className="absolute top-20 right-5 h-7 w-7 text-pink-400 fill-pink-400 drop-shadow-sm float-heart" style={{ animationDelay: '0.8s' }} />
              <Heart className="absolute top-36 right-3 h-4 w-4 text-rose-500 fill-rose-500 opacity-85 float-heart" style={{ animationDelay: '1.4s' }} />

              {/* Native Android Server Config Icon (discreet top-right) */}
              {isNativeAndroid() && (
                <button
                  type="button"
                  onClick={() => setShowServerConfig(!showServerConfig)}
                  className="absolute top-4 right-4 z-20 rounded-full bg-white/80 p-2 text-purple-700 shadow-sm hover:bg-white"
                  title="Server URL"
                >
                  <Settings className="h-4 w-4" />
                </button>
              )}

              {/* Brand Logo */}
              <div className="flex justify-center relative z-10 px-4 mb-3">
                <CupidLogo size={46} showTagline />
              </div>

              {/* Couple Hero Photo */}
              <div className="relative mx-auto w-full h-[250px] overflow-hidden">
                <img
                  src="/avatars/couple_hero.jpg"
                  loading="eager"
                  decoding="async"
                  alt="CupidConnect"
                  className="h-full w-full object-cover object-top"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-white/50 to-transparent" />
              </div>
            </div>

            {/* Curved White Login Sheet matching reference */}
            <div className="relative z-10 -mt-7 flex-1 rounded-t-[32px] bg-white px-6 pt-7 pb-6 shadow-[0_-10px_35px_rgba(91,33,182,0.10)] flex flex-col">
              <h1 className="text-center text-[23px] font-extrabold text-[#1E1646] tracking-tight">
                Login to Continue
              </h1>

              {showServerConfig && (
                <div className="mt-3 rounded-2xl bg-purple-50 border border-purple-200 p-3 space-y-2">
                  <div className="text-[11px] font-bold text-purple-800">Live Backend Server URL (HTTPS)</div>
                  <input
                    className="input-field text-xs py-2"
                    value={serverDraft}
                    onChange={(e) => setServerDraft(e.target.value)}
                    placeholder="https://your-service.onrender.com"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const clean = String(serverDraft || '').trim();
                        if (clean && import.meta.env.PROD && isNativeAndroid() && !/^https:\/\//i.test(clean)) {
                          return notify('Release APK requires an HTTPS backend URL (https://...)', 'error');
                        }
                        setApiBaseUrl(clean);
                        setShowServerConfig(false);
                        notify('Server URL saved!', 'success');
                      }}
                      className="btn-primary flex-1 py-1.5 text-xs rounded-xl"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowServerConfig(false)}
                      className="btn-secondary py-1.5 text-xs rounded-xl"
                    >
                      Close
                    </button>
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="mt-4 flex items-center gap-2 rounded-2xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <form onSubmit={handleLogin} className="mt-5 space-y-3.5">
                {/* User ID or Username with crisp vertical divider */}
                <div className="flex items-center rounded-2xl border border-slate-200 bg-white px-3.5 py-3 shadow-sm transition focus-within:border-purple-500 focus-within:ring-2 focus-within:ring-purple-100">
                  <User className="h-5 w-5 text-[#1E1646] shrink-0" strokeWidth={1.8} />
                  <span className="mx-3 h-5 w-px bg-slate-200 shrink-0" />
                  <input
                    className="w-full bg-transparent text-sm text-[#1E1646] placeholder-slate-400 outline-none"
                    placeholder="User ID or Username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={identifier}
                    onChange={(e) => { setIdentifier(e.target.value); setErrorMsg(''); }}
                    required
                  />
                </div>

                {/* Password with vertical divider + eye toggle */}
                <div className="flex items-center rounded-2xl border border-slate-200 bg-white px-3.5 py-3 shadow-sm transition focus-within:border-purple-500 focus-within:ring-2 focus-within:ring-purple-100">
                  <Lock className="h-5 w-5 text-[#1E1646] shrink-0" strokeWidth={1.8} />
                  <span className="mx-3 h-5 w-px bg-slate-200 shrink-0" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    className="w-full bg-transparent text-sm text-[#1E1646] placeholder-slate-400 outline-none"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); setErrorMsg(''); }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    className="ml-2 text-slate-500 hover:text-purple-700 shrink-0"
                    aria-label="Toggle password visibility"
                  >
                    {showPass ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>

                {/* Pill Gradient Login Button matching reference */}
                <button
                  type="submit"
                  disabled={busy}
                  className="mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#5B21B6] via-[#8B2CE2] to-[#EC4899] py-3.5 text-base font-extrabold text-white shadow-[0_10px_28px_rgba(124,58,237,0.35)] transition active:scale-[0.98] disabled:opacity-60"
                >
                  <span>{busy ? 'Logging in...' : 'Login'}</span>
                  {!busy && <ChevronRight className="h-5 w-5" />}
                </button>

                {/* Quick Face Login Option (for already-created accounts) */}
                <button
                  type="button"
                  onClick={() => { setErrorMsg(''); setShowFaceModal(true); }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-purple-200 bg-purple-50/70 py-2.5 text-sm font-bold text-[#3B0764] transition hover:bg-purple-100 active:scale-[0.98]"
                >
                  <ScanFace className="h-5 w-5 text-purple-600" />
                  <span>Login with Face</span>
                </button>
              </form>

              <div className="mt-4 text-center">
                <button
                  type="button"
                  onClick={() => { setErrorMsg(''); setMode('forgot'); }}
                  className="text-[13px] font-bold text-[#3B0764] underline underline-offset-4 hover:text-purple-700"
                >
                  Forgot Password?
                </button>
              </div>

              <div className="my-3.5 flex items-center gap-3 text-xs font-medium text-slate-500">
                <span className="h-px flex-1 bg-slate-200" />
                <span>or</span>
                <span className="h-px flex-1 bg-slate-200" />
              </div>

              <button
                type="button"
                onClick={() => { setErrorMsg(''); setMode('register'); }}
                className="w-full inline-flex items-center justify-center gap-2.5 rounded-full border-[1.5px] border-[#5B21B6]/70 bg-white py-3 text-[15px] font-extrabold text-[#3B0764] transition hover:bg-purple-50 active:scale-[0.98]"
              >
                <UserPlus className="h-5 w-5" />
                <span>Create New Account</span>
              </button>
            </div>
          </div>
        )}

        {/* CREATE ACCOUNT */}
        {mode === 'register' && (
          <div className="flex-1 overflow-y-auto px-5 pt-4 pb-10">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <button onClick={() => { setErrorMsg(''); setMode('login'); }} className="rounded-full p-1.5 hover:bg-purple-50 text-[#1E1646]" aria-label="Back to login">
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <h2 className="text-xl font-extrabold text-[#1E1646]">Create Account</h2>
              </div>
              {isNativeAndroid() && (
                <button
                  type="button"
                  onClick={() => setShowServerConfig(!showServerConfig)}
                  className="rounded-full bg-purple-50 p-2 text-purple-700 hover:bg-purple-100"
                  title="Server URL"
                  aria-label="Configure server URL"
                >
                  <Settings className="h-4 w-4" />
                </button>
              )}
            </div>

            {isNativeAndroid() && (showServerConfig || !getApiBaseUrl()) && (
              <div className="mb-3 rounded-2xl bg-purple-50 border border-purple-200 p-3 space-y-2">
                <div className="text-[11px] font-bold text-purple-800">Live Backend Server URL (HTTPS)</div>
                <input
                  className="input-field text-xs py-2"
                  value={serverDraft}
                  onChange={(e) => setServerDraft(e.target.value)}
                  placeholder="https://your-service.onrender.com"
                  autoCapitalize="none"
                  autoCorrect="off"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const clean = String(serverDraft || '').trim();
                      if (clean && import.meta.env.PROD && isNativeAndroid() && !/^https:\/\//i.test(clean)) {
                        return notify('Release APK requires an HTTPS backend URL (https://...)', 'error');
                      }
                      setApiBaseUrl(clean);
                      setShowServerConfig(false);
                      setErrorMsg('');
                      notify('Server URL saved!', 'success');
                    }}
                    className="btn-primary flex-1 py-1.5 text-xs rounded-xl"
                  >
                    Save URL
                  </button>
                  {getApiBaseUrl() && (
                    <button
                      type="button"
                      onClick={() => setShowServerConfig(false)}
                      className="btn-secondary py-1.5 text-xs rounded-xl"
                    >
                      Close
                    </button>
                  )}
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="mb-3 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleRegister} className="space-y-3">
              <div className="flex flex-col items-center pb-2">
                <label className="relative cursor-pointer">
                  <div className="h-24 w-24 rounded-full bg-purple-50 border-2 border-dashed border-purple-300 flex flex-col items-center justify-center overflow-hidden shadow-sm">
                    {photoPreview ? (
                      <img src={photoPreview} alt="Preview" className="h-full w-full object-cover" />
                    ) : (
                      <>
                        <div className="flex h-10 w-10 items-center justify-center rounded-full cupid-btn-grad text-white">
                          <Camera className="h-5 w-5" />
                        </div>
                        <span className="mt-1 text-[10px] font-bold text-purple-700">Upload Photo</span>
                      </>
                    )}
                  </div>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) { setPhotoFile(f); setPhotoPreview(URL.createObjectURL(f)); }
                    }}
                  />
                </label>
              </div>

              <div className="relative">
                <User className="absolute left-3.5 top-3 h-4 w-4 text-purple-500" />
                <input className="input-field pl-10" required placeholder="Full Name" value={reg.fullName} onChange={(e) => setReg({ ...reg, fullName: e.target.value })} />
              </div>
              <div>
                <div className="relative">
                  <User className="absolute left-3.5 top-3 h-4 w-4 text-purple-500" />
                  <input className="input-field pl-10" required placeholder="Username" autoCapitalize="none" autoCorrect="off" value={reg.username} onChange={(e) => { setReg({ ...reg, username: e.target.value }); setErrorMsg(''); }} />
                </div>
                <p className="text-[10px] text-slate-500 mt-1 pl-1">Use letters, numbers, _, ., or - only (no spaces or @).</p>
              </div>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 h-4 w-4 text-purple-500" />
                <input type={showPass ? 'text' : 'password'} minLength={6} className="input-field pl-10 pr-10" required placeholder="Password" value={reg.password} onChange={(e) => setReg({ ...reg, password: e.target.value })} />
                <button type="button" onClick={() => setShowPass(!showPass)} className="absolute right-3 top-3 text-slate-400">
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 h-4 w-4 text-purple-500" />
                <input type={showConfirmPass ? 'text' : 'password'} minLength={6} className="input-field pl-10 pr-10" required placeholder="Confirm Password" value={reg.confirmPassword} onChange={(e) => setReg({ ...reg, confirmPassword: e.target.value })} />
                <button type="button" onClick={() => setShowConfirmPass(!showConfirmPass)} className="absolute right-3 top-3 text-slate-400">
                  {showConfirmPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <div className="relative">
                <Calendar className="absolute left-3.5 top-3 h-4 w-4 text-purple-500" />
                <input type="date" className="input-field pl-10" required value={reg.dateOfBirth} onChange={(e) => setReg({ ...reg, dateOfBirth: e.target.value })} />
              </div>

              <div className="flex items-center gap-6 px-1 py-1 text-sm font-semibold text-[#1E1646]">
                <span className="text-slate-500">Gender</span>
                {['male', 'female'].map((g) => (
                  <label key={g} className="flex items-center gap-2 cursor-pointer capitalize">
                    <input type="radio" name="gender" checked={reg.gender === g} onChange={() => setReg({ ...reg, gender: g })} className="accent-purple-600 h-4 w-4" />
                    <span>{g}</span>
                  </label>
                ))}
              </div>

              <div className="relative">
                <MapPin className="absolute left-3.5 top-3 h-4 w-4 text-purple-500" />
                <input className="input-field pl-10" required placeholder="City" value={reg.city} onChange={(e) => setReg({ ...reg, city: e.target.value })} />
              </div>

              {reg.gender === 'female' && (
                <div className="rounded-2xl bg-pink-50 border border-pink-200 p-3 space-y-2.5">
                  <div className="text-xs font-bold text-pink-700">Host Details (Earn ₹30/min)</div>
                  <select className="input-field text-xs" value={reg.category} onChange={(e) => setReg({ ...reg, category: e.target.value })}>
                    <option value="young_adult">Young Adult (18–31)</option>
                    <option value="mature">Mature Woman / Aunty (32+)</option>
                  </select>
                  <input className="input-field text-xs" placeholder="UPI ID (name@okaxis)" value={reg.upiId} onChange={(e) => setReg({ ...reg, upiId: e.target.value })} />
                  <textarea rows={2} className="input-field text-xs" placeholder="Short introduction" value={reg.bio} onChange={(e) => setReg({ ...reg, bio: e.target.value })} />
                  <label className="flex items-start gap-2 text-[11px] text-slate-700">
                    <input type="checkbox" required checked={reg.consentAccepted} onChange={(e) => setReg({ ...reg, consentAccepted: e.target.checked })} className="mt-0.5 accent-pink-600" />
                    <span>I give informed consent to host calls after admin ID verification.</span>
                  </label>
                </div>
              )}

              <select className="input-field text-xs" value={reg.securityQuestion} onChange={(e) => setReg({ ...reg, securityQuestion: e.target.value })}>
                <option>What is your favorite city?</option>
                <option>What was your first school name?</option>
                <option>What is your pet's name?</option>
              </select>
              <input className="input-field text-xs" required placeholder="Security Answer (No OTP recovery)" value={reg.securityAnswer} onChange={(e) => setReg({ ...reg, securityAnswer: e.target.value })} />

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer pt-1">
                <input type="checkbox" checked={agreedTerms} onChange={(e) => setAgreedTerms(e.target.checked)} className="accent-purple-600 h-4 w-4" />
                <span>I am <strong>18+ years old</strong> and agree to Terms & Privacy Policy</span>
              </label>

              <button type="submit" disabled={busy} className="btn-primary w-full py-3.5 text-base rounded-full mt-2">
                <CheckCircle2 className="h-4 w-4" />
                {busy ? 'Creating Account...' : 'Register'}
              </button>
            </form>
          </div>
        )}

        {/* FORGOT PASSWORD */}
        {mode === 'forgot' && (
          <div className="flex-1 px-6 py-6">
            <div className="flex items-center gap-2 mb-3">
              <button onClick={() => { setErrorMsg(''); setMode('login'); setForgotStep(1); }} className="rounded-full p-1.5 hover:bg-purple-50 text-[#1E1646]">
                <ChevronLeft className="h-5 w-5" />
              </button>
              <h2 className="text-xl font-extrabold text-[#1E1646] flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-purple-600" /> Password Recovery
              </h2>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              No OTP or email required. Verify with Date of Birth and Security Answer.
            </p>
            {errorMsg && (
              <div className="mb-3 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                {errorMsg}
              </div>
            )}
            {forgotStep === 1 ? (
              <form onSubmit={handleLookup} className="space-y-4">
                <input className="input-field py-3" required value={forgotIdentifier} onChange={(e) => setForgotIdentifier(e.target.value)} placeholder="User ID (M10001) or Username" />
                <button type="submit" disabled={busy} className="btn-primary w-full py-3.5 rounded-full">
                  {busy ? 'Searching...' : 'Continue'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetPassword} className="space-y-3.5">
                <div className="rounded-xl bg-purple-50 border border-purple-200 p-3 text-xs text-purple-900">
                  Question: <strong>{forgotQuestion}</strong>
                </div>
                <input type="date" className="input-field" required value={forgotDob} onChange={(e) => setForgotDob(e.target.value)} />
                <input className="input-field" required placeholder="Security Answer" value={forgotAnswer} onChange={(e) => setForgotAnswer(e.target.value)} />
                <input type="password" minLength={6} className="input-field" required placeholder="New Password" value={forgotNewPassword} onChange={(e) => setForgotNewPassword(e.target.value)} />
                <button type="submit" disabled={busy} className="btn-primary w-full py-3.5 rounded-full">
                  {busy ? 'Updating...' : 'Reset Password'}
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      <FaceLoginModal
        isOpen={showFaceModal}
        mode="login"
        identifierHint={identifier}
        onClose={() => setShowFaceModal(false)}
      />
    </div>
  );
}
