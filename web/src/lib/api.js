const TOKEN_KEY = 'cupidconnect_auth_token';
const SERVER_URL_KEY = 'cupidconnect_server_url';
const OFFLINE_MODE_KEY = 'cupidconnect_offline_mode';
const REQUEST_TIMEOUT_MS = 4500;

export function isNativeAndroid() {
  return Boolean(window.Capacitor?.isNativePlatform?.());
}

export function getApiBaseUrl() {
  const custom = localStorage.getItem(SERVER_URL_KEY);
  if (custom && custom.trim()) return custom.trim().replace(/\/+$/, '');
  if (import.meta.env.VITE_API_BASE_URL) {
    return String(import.meta.env.VITE_API_BASE_URL).trim().replace(/\/+$/, '');
  }
  if (isNativeAndroid()) {
    return 'http://192.168.1.8:4000';
  }
  return '';
}

export function setApiBaseUrl(url) {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  if (clean) localStorage.setItem(SERVER_URL_KEY, clean);
  else localStorage.removeItem(SERVER_URL_KEY);
}

export function isOfflineDemoMode() {
  return localStorage.getItem(OFFLINE_MODE_KEY) === 'true';
}

export function setOfflineDemoMode(enabled) {
  if (enabled) localStorage.setItem(OFFLINE_MODE_KEY, 'true');
  else localStorage.removeItem(OFFLINE_MODE_KEY);
}

export function getWsBaseUrl() {
  const base = getApiBaseUrl();
  if (base) {
    return base.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}`;
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch(path, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;

  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const fullUrl = path.startsWith('http') ? path : `${getApiBaseUrl()}${path}`;
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs || REQUEST_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(fullUrl, {
      ...options,
      headers,
      signal: controller.signal,
      body: isFormData ? options.body : options.body ? JSON.stringify(options.body) : undefined,
    });

    if (res.headers.get('content-type')?.includes('text/csv')) {
      if (!res.ok) throw new Error('Export failed');
      return res.text();
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      const tErr = new Error('Server connection timed out. Please check Wi-Fi or Server URL.');
      tErr.isNetworkError = true;
      throw tErr;
    }
    if (err instanceof TypeError || /Failed to fetch|NetworkError/i.test(err.message || '')) {
      const nErr = new Error('Cannot reach backend server right now.');
      nErr.isNetworkError = true;
      throw nErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function formatINR(value) {
  const num = Number(value || 0);
  return `₹${num.toLocaleString('en-IN', { maximumFractionDigits: num % 1 === 0 ? 0 : 2 })}`;
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds || 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function formatShortDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
