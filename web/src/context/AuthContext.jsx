import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiFetch, getToken, setToken } from '../lib/api';

const AuthContext = createContext(null);
const CACHED_USER_KEY = 'cupidconnect_cached_session';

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
  const [pendingFaceSetup, setPendingFaceSetup] = useState(false);
  const [loading, setLoading] = useState(false); // Never block initial Login screen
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
    try {
      const data = await apiFetch('/api/auth/me', { timeoutMs: 6000 });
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
    // Clear any legacy offline token from earlier builds
    const existing = getToken();
    if (existing && existing.startsWith('offline_demo_')) {
      setToken('');
      setUser(null);
      persistSession(null);
      return;
    }
    if (existing) {
      refreshMe();
    }
  }, [refreshMe]);

  const login = async (identifier, password) => {
    const cleanId = String(identifier || '').trim();
    const cleanPass = String(password || '');
    if (!cleanId || !cleanPass) {
      throw new Error('Please enter your User ID or Username and password.');
    }

    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { identifier: cleanId, password: cleanPass },
      timeoutMs: 6000,
    });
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
  };

  const register = async (formData) => {
    const data = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: formData,
      timeoutMs: 12000,
    });
    setToken(data.token);
    await refreshMe();
    setPendingFaceSetup(true);
    notify(data.message, 'success');
    return data.user;
  };

  const enrollFace = async (descriptor) => {
    await apiFetch('/api/auth/face/enroll', { method: 'POST', body: { descriptor } });
    const updated = { ...user, face_login_enabled: true };
    setUser(updated);
    persistSession({ user: updated, femaleProfile, subscription });
  };

  const disableFaceLogin = async () => {
    try {
      await apiFetch('/api/auth/face', { method: 'DELETE' });
      const updated = { ...user, face_login_enabled: false };
      setUser(updated);
      persistSession({ user: updated, femaleProfile, subscription });
      notify('Face Login disabled.', 'info');
    } catch (err) {
      notify(err.message || 'Could not disable Face Login.', 'error');
    }
  };

  const faceLogin = async (descriptor, identifier = '') => {
    const data = await apiFetch('/api/auth/face/login', {
      method: 'POST',
      body: { descriptor, identifier },
      timeoutMs: 6000,
    });
    setToken(data.token);
    setUser(data.user);
    setFemaleProfile(data.femaleProfile || null);
    setSubscription(data.subscription || null);
    persistSession({
      user: data.user,
      femaleProfile: data.femaleProfile || null,
      subscription: data.subscription || null,
    });
    notify('Face Login successful!', 'success');
    return data;
  };

  const logout = useCallback(() => {
    setToken('');
    setUser(null);
    setFemaleProfile(null);
    setSubscription(null);
    persistSession(null);
  }, []);

  const updateWalletBalance = useCallback(
    (newBalance) => {
      setUser((prev) => {
        if (!prev) return prev;
        const updated = { ...prev, wallet_balance: Number(Number(newBalance).toFixed(2)) };
        persistSession({ user: updated, femaleProfile, subscription });
        return updated;
      });
    },
    [femaleProfile, subscription]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        femaleProfile,
        setFemaleProfile,
        subscription,
        setSubscription,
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
