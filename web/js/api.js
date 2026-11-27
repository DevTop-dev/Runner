import { lang, t } from './lang.js';

export const native = typeof window !== 'undefined' && !!window.ReactNativeWebView;

const memory = {};
export const store = {
  get(k) { try { const v = localStorage.getItem(`runner.${k}`); return v === null ? memory[k] ?? null : JSON.parse(v); } catch { return memory[k] ?? null; } },
  set(k, v) { memory[k] = v; try { localStorage.setItem(`runner.${k}`, JSON.stringify(v)); } catch { /* privát mód */ } },
  del(k) { delete memory[k]; try { localStorage.removeItem(`runner.${k}`); } catch { /* privát mód */ } },
};

export const session = {
  get token() { return store.get('token'); },
  get user() { return store.get('user'); },
  set({ token, user }) { store.set('token', token); store.set('user', user); },
  clear() { store.del('token'); store.del('user'); },
};

export async function api(path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', 'x-lang': lang, ...(session.token ? { authorization: `Bearer ${session.token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
  } catch { throw new Error(t('offline')); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && session.token) { session.clear(); location.hash = '#/'; }
    throw Object.assign(new Error(data.error || t('errorCode', { status: res.status })), { status: res.status });
  }
  return data;
}

let config = null;
export async function getConfig() {
  if (!config) config = await api('/config').catch(() => null);
  return config || {
    tiles: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Powered by Esri — Esri, Maxar, Earthstar Geographics',
    apkUrl: 'https://github.com/DevTop-dev/Runner/releases/latest/download/Runner.apk',
  };
}
