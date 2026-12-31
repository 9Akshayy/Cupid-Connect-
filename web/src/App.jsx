import React, { useEffect, useState, Suspense, lazy } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CallProvider, useCall } from './context/CallContext';
import { apiFetch, isNativeAndroid, getApiBaseUrl } from './lib/api';
import ErrorBoundary from './components/ErrorBoundary';
import AuthPage from './pages/AuthPage';
import MaleApp from './apps/male/MaleApp';
import CallOverlay from './components/CallOverlay';
import SubscriptionModal from './components/SubscriptionModal';
import FaceLoginModal from './components/FaceLoginModal';
import { CupidMark } from './components/CupidLogo';

// Lazy-load secondary apps so Android mobile Login + Male Dashboard load instantaneously!
const FemaleApp = lazy(() => import('./apps/female/FemaleApp'));
const AdminApp = lazy(() => import('./apps/admin/AdminApp'));

function LoadingFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F6F2FF]">
      <div className="flex flex-col items-center gap-3">
        <CupidMark size={64} className="shadow-xl animate-pulse" />
        <div className="text-lg font-extrabold text-purple-700">
          Cupid<span className="text-pink-500">Connect</span>
        </div>
      </div>
    </div>
  );
}

function PlatformRouter() {
  const { user, loading, pendingFaceSetup, setPendingFaceSetup } = useAuth();
  const { subscriptionPrompt, setSubscriptionPrompt } = useCall();
  const [updateInfo, setUpdateInfo] = useState(null);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [user?.id]);

  useEffect(() => {
    if (isNativeAndroid() && !getApiBaseUrl()) return;
    apiFetch('/api/app/version?clientVersion=1.0.2', { noRetry: true })
      .then((d) => {
        if (d.updateAvailable || d.forceUpdate) setUpdateInfo(d);
      })
      .catch(() => {});
  }, []);

  if (loading) {
    return <LoadingFallback />;
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <Suspense fallback={<LoadingFallback />}>
      {updateInfo && (
        <div className={`w-full px-4 py-2 text-center text-xs font-bold ${updateInfo.forceUpdate ? 'bg-rose-600 text-white' : 'bg-amber-400 text-[#2E1065]'}`}>
          {updateInfo.message}
        </div>
      )}
      {user.role === 'male' && <MaleApp />}
      {user.role === 'female' && <FemaleApp />}
      {user.role === 'admin' && <AdminApp />}

      <CallOverlay />

      {user.role === 'male' && (
        <SubscriptionModal
          isOpen={Boolean(subscriptionPrompt)}
          reason={subscriptionPrompt?.reason}
          message={subscriptionPrompt?.message}
          onClose={() => setSubscriptionPrompt(null)}
        />
      )}

      {/* Offer Face Login enrollment automatically right after creating an account */}
      <FaceLoginModal
        isOpen={Boolean(pendingFaceSetup)}
        mode="enroll"
        onClose={() => setPendingFaceSetup(false)}
      />
    </Suspense>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <CallProvider>
          <PlatformRouter />
        </CallProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
