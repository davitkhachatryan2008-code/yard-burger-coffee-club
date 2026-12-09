import * as SecureStore from 'expo-secure-store';

// Set per build profile in eas.json, or in mobile/.env for local dev.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/$/, '');

const KEY = 'cc_session';

// Tokens live in the iOS Keychain / Android Keystore, never in plain storage.
export const session = {
  async get() {
    try { const v = await SecureStore.getItemAsync(KEY); return v ? JSON.parse(v) : null; } catch { return null; }
  },
  async set(v) {
    if (v) await SecureStore.setItemAsync(KEY, JSON.stringify(v));
    else await SecureStore.deleteItemAsync(KEY);
  },
};

let token = null;
let onUnauthorized = () => {};
export const setToken = (t) => { token = t; };
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || friendly(body?.error) || `Something went wrong (${status})`);
    this.status = status; this.body = body;
  }
}

function friendly(code) {
  return {
    invalid_credentials: 'Email or password is incorrect.',
    email_taken: 'An account with this email already exists.',
    invalid_code: 'That activation code is not valid or has expired.',
    session_revoked: 'Please sign in again.',
  }[code];
}

export async function api(path, { method = 'GET', body, allowStatus = [] } = {}) {
  let res;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, { message: 'No connection. Check your internet and try again.' });
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && token) onUnauthorized();
  if (!res.ok && !allowStatus.includes(res.status)) throw new ApiError(res.status, data);
  return data;
}
