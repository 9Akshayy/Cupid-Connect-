import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  apiFetch,
  getToken,
  setToken,
  isNativeAndroid,
  isOfflineDemoMode,
  setOfflineDemoMode,
} from '../lib/api';
import { tryOfflineLogin } from '../lib/offlineDemo';

const AuthContext = createContext(null);
const CACHED_USER_KEY = 'cupidconnect_cached_session';
const FACE_VAULT_KEY = 'cupidconnect_offline_face_vault';

function cosineSim(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem(CACHED_USER_KEY);
      return saved ? JSON.parse(saved).user : null;
    } catch {
      return null;
    }
  });
  const [femaleProfile, setFemaleProfile] = useState(() => {
    try {
      const saved = localStorage.getItem(CACHED_USER_KEY);
      return saved ? JSON.parse(saved).femaleProfile || null : null;
    } catch {
      return null;
    }
  });
  const [subscription, setSubscription] = useState(() => {
    try {
      const saved = localStorage.getItem(CACHED_USER_KEY);
      return saved ? JSON.parse(saved).subscription || null : null;
    } catch {
      return null;
    }
  });
  const [offlineMode, setOfflineMode] = useState(() => isOfflineDemoMode());
  const [pendingFaceSetup, setPendingFaceSetup] = useState(false);
  const [loading, setLoading] = useState(false); // Never block initial Login screen!
  const [toast, setToast] = useState(null);

  const persistSession = (sessionObj) => {
    if (sessionObj?.user) {
      localStorage.setItem(CACHED_USER_KEY, JSON.stringify(sessionObj));
    } else {
      localStorage.removeItem(CACHED_USER_KEY);
    }
  };

  const notify = useCallback((message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3600);
  }, []);

  const refreshMe = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setUser(null);
      setFemaleProfile(null);
      setSubscription(null);
      persistSession(null);
      return null;
    }
    if (token.startsWith('offline_demo_')) {
      setOfflineMode(true);
      return null;
    }
    try {
      const data = await apiFetch('/api/auth/me', { timeoutMs: 4000 });
      setOfflineDemoMode(false);
      setOfflineMode(false);
      setUser(data.user);
      setFemaleProfile(data.femaleProfile || null);
      setSubscription(data.subscription || null);
      persistSession({
        user: data.user,
        femaleProfile: data.femaleProfile || null,
        subscription: data.subscription || null,
      });
      return data;
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        setToken('');
        setUser(null);
        setFemaleProfile(null);
        setSubscription(null);
        persistSession(null);
      }
      return null;
    }
  }, []);

  useEffect(() => {
    // Background session validation — zero UI spinner delay!
    if (getToken()) {
      refreshMe();
    }
  }, [refreshMe]);

  const login = async (identifier, password) => {
    const cleanId = String(identifier || '').trim();
    const cleanPass = String(password || '');
    if (!cleanId || !cleanPass) {
      throw new Error('Please enter your User ID or Username and password.');
    }

    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { identifier: cleanId, password: cleanPass },
        timeoutMs: 4500,
      });
      setOfflineDemoMode(false);
      setOfflineMode(false);
      setToken(data.token);
      setUser(data.user);
      setFemaleProfile(data.femaleProfile || null);
      setSubscription(data.subscription || null);
      persistSession({
        user: data.user,
        femaleProfile: data.femaleProfile || null,
        subscription: data.subscription || null,
      });
      notify(`Welcome back, ${data.user.full_name.split(' ')[0]}!`, 'success');
      return data.user;
    } catch (err) {
      // On standalone Android APK where local PC server isn't reachable, fall back cleanly
      if (err.isNetworkError && isNativeAndroid()) {
        const demo = tryOfflineLogin(cleanId, cleanPass);
        if (demo) {
          setOfflineDemoMode(true);
          setOfflineMode(true);
          setToken(demo.token);
          setUser(demo.user);
          setFemaleProfile(demo.femaleProfile);
          setSubscription(demo.subscription);
          persistSession(demo);
          notify(`Logged in (Offline Demo Mode)`, 'info');
          return demo.user;
        }
        throw new Error('Server unreachable. Check Wi-Fi / Server URL, or use demo: arjun / Pass@123');
      }
      throw err;
    }
  };

  const register = async (formData) => {
    try {
      const data = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: formData,
        timeoutMs: 8000,
      });
      setOfflineDemoMode(false);
      setOfflineMode(false);
      setToken(data.token);
      await refreshMe();
      setPendingFaceSetup(true);
      notify(data.message, 'success');
      return data.user;
    } catch (err) {
      if (err.isNetworkError && isNativeAndroid()) {
        const name = formData.get('fullName') || 'Guest';
        const gender = formData.get('gender') || 'male';
        const username = formData.get('username') || 'guest';
        const pubId = gender === 'female' ? 'F10099' : 'M10099';
        const offlineUser = {
          id: 999,
          public_id: pubId,
          username,
          role: gender,
          full_name: name,
          age: 26,
          gender,
          city: formData.get('city') || 'Mumbai',
          photo_url: gender === 'female' ? '/avatars/female_1.jpg' : '/avatars/male_1.jpg',
          face_login_enabled: false,
        };
        setOfflineDemoMode(true);
        setOfflineMode(true);
        setToken(`offline_demo_${pubId}`);
        setUser(offlineUser);
        setSubscription(null);
        persistSession({ user: offlineUser, subscription: null, femaleProfile: null });
        setPendingFaceSetup(true);
        notify(`Account created in Offline Demo (${pubId})`, 'success');
        return offlineUser;
      }
      throw err;
    }
  };

  const enrollFace = async (descriptor) => {
    // Always store local copy in vault for seamless offline APK Face Login too
    if (user) {
      try {
        const vault = JSON.parse(localStorage.getItem(FACE_VAULT_KEY) || '{}');
        vault[user.public_id] = { descriptor, user, subscription, femaleProfile };
        localStorage.setItem(FACE_VAULT_KEY, JSON.stringify(vault));
      } catch {}
    }

    if (!offlineMode && !getToken().startsWith('offline_demo_')) {
      await apiFetch('/api/auth/face/enroll', { method: 'POST', body: { descriptor } });
    }
    const updated = { ...user, face_login_enabled: true };
    setUser(updated);
    persistSession({ user: updated, femaleProfile, subscription });
  };

  const disableFaceLogin = async () => {
    if (user) {
      try {
        const vault = JSON.parse(localStorage.getItem(FACE_VAULT_KEY) || '{}');
        delete vault[user.public_id];
        localStorage.setItem(FACE_VAULT_KEY, JSON.stringify(vault));
      } catch {}
    }
    if (!offlineMode && !getToken().startsWith('offline_demo_')) {
      await apiFetch('/api/auth/face', { method: 'DELETE' });
    }
    const updated = { ...user, face_login_enabled: false };
    setUser(updated);
    persistSession({ user: updated, femaleProfile, subscription });
    notify('Face Login disabled.', 'info');
  };

  const faceLogin = async (descriptor, identifier = '') => {
    try {
      const data = await apiFetch('/api/auth/face/login', {
        method: 'POST',
        body: { descriptor, identifier },
        timeoutMs: 4500,
      });
      setOfflineDemoMode(false);
      setOfflineMode(false);
      setToken(data.token);
      setUser(data.user);
      setFemaleProfile(data.femaleProfile || null);
      setSubscription(data.subscription || null);
      persistSession({ user: data.user, femaleProfile: data.femaleProfile || null, subscription: data.subscription || null });
      notify(`Face Login successful!`, 'success');
      return data;
    } catch (err) {
      // Fallback to local vault on offline Android APK
      if (err.isNetworkError || isNativeAndroid()) {
        const vault = JSON.parse(localStorage.getItem(FACE_VAULT_KEY) || '{}');
        const entries = Object.values(vault);
        let best = null;
        let bestScore = -1;
        for (const e of entries) {
          const score = cosineSim(descriptor, e.descriptor);
          if (score > bestScore) { bestScore = score; best = e; }
        }
        if (best && bestScore >= 0.88) {
          setOfflineDemoMode(true);
          setOfflineMode(true);
          setToken(`offline_demo_${best.user.public_id}`);
          setUser(best.user);
          setFemaleProfile(best.femaleProfile || null);
          setSubscription(best.subscription || null);
          persistSession(best);
          notify('Face Login successful (Offline Demo)!', 'success');
          return best;
        }
        if (entries.length === 0) {
          throw new Error('No Face Login saved on this device yet. Log in with password first to enable it.');
        }
      }
      throw err;
    }
  };

  const logout = () => {
    setToken('');
    setOfflineDemoMode(false);
    setOfflineMode(false);
    setUser(null);
    setFemaleProfile(null);
    setSubscription(null);
    persistSession(null);
  };

  const updateWalletBalance = useCallback((newBalance) => {
    setUser((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, wallet_balance: Number(Number(newBalance).toFixed(2)) };
      persistSession({ user: updated, femaleProfile, subscription });
      return updated;
    });
  }, [femaleProfile, subscription]);

  const activateOfflineSubscription = (plan) => {
    const sub = {
      id: Date.now(),
      plan_name_snapshot: plan.name,
      planName: plan.name,
      price_paid_inr: plan.priceInr,
      total_seconds: plan.includedHours * 3600,
      remaining_seconds: plan.includedHours * 3600,
      expires_at: new Date(Date.now() + plan.durationDays * 86400000).toISOString(),
      status: 'active',
    };
    setSubscription(sub);
    persistSession({ user, femaleProfile, subscription: sub });
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        femaleProfile,
        setFemaleProfile,
        subscription,
        setSubscription,
        offlineMode,
        pendingFaceSetup,
        setPendingFaceSetup,
        loading,
        login,
        faceLogin,
        enrollFace,
        disableFaceLogin,
        register,
        logout,
        refreshMe,
        notify,
        updateWalletBalance,
        activateOfflineSubscription,
      }}
    >
      {children}
      {toast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[130] w-[calc(100%-32px)] max-w-[390px] pointer-events-none">
          <div
            className={`pointer-events-auto rounded-2xl px-4 py-2.5 text-center text-xs font-bold shadow-2xl transition-all ${
              toast.type === 'error'
                ? 'bg-rose-600 text-white'
                : toast.type === 'success'
                ? 'bg-emerald-600 text-white'
                : 'bg-[#24145E] text-white'
            }`}
          >
            {toast.message}
          </div>
        </div>
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
