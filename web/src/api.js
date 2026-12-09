const BASE = import.meta.env.VITE_API_URL || '';
const KEY = 'cc_staff_session';

export const session = {
  get() {
    try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
  },
  set(v) {
    try { v ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY); } catch { /* private mode */ }
  },
};

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || body?.error || `Request failed (${status})`);
    this.status = status;
    this.body = body;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

/** Customer (member) session — kept separate from the staff session. */
const MEMBER_KEY = 'cc_member_session';
export const memberSession = {
  get() {
    try { return JSON.parse(localStorage.getItem(MEMBER_KEY)); } catch { return null; }
  },
  set(v) {
    try { v ? localStorage.setItem(MEMBER_KEY, JSON.stringify(v)) : localStorage.removeItem(MEMBER_KEY); } catch { /* private mode */ }
  },
};

// Only these mean "your session is gone". Other 401s (wrong current password, bad sign-in code)
// must not sign the person out.
const SESSION_ENDED = ['session_revoked', 'invalid_token', 'unauthenticated'];
const sessionEnded = (res, data) => res.status === 401 && SESSION_ENDED.includes(data?.error);

let onMemberUnauthorized = () => {};
export const setMemberUnauthorizedHandler = (fn) => { onMemberUnauthorized = fn; };

const FRIENDLY = {
  invalid_credentials: 'Email or password is incorrect.',
  email_taken: 'An account with this email already exists. Try signing in.',
  invalid_code: 'That activation code is not valid or has expired.',
  session_revoked: 'Please sign in again.',
};

export async function memberApi(path, { method = 'GET', body } = {}) {
  const token = memberSession.get()?.token;
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, { message: 'No connection. Check your internet and try again.' });
  }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (token && sessionEnded(res, data)) onMemberUnauthorized();
  if (!res.ok) throw new ApiError(res.status, { ...data, message: data?.message || FRIENDLY[data?.error] });
  return data;
}

export async function api(path, { method = 'GET', body, allowStatus = [] } = {}) {
  const token = session.get()?.token;
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (token && sessionEnded(res, data)) onUnauthorized();
  if (!res.ok && !allowStatus.includes(res.status)) throw new ApiError(res.status, data);
  return data;
}

/**
 * Subscribe to the server's real-time event stream (SSE over fetch so we can send
 * the Authorization header). Reconnects automatically. Returns an unsubscribe fn.
 */
export function subscribeEvents(onEvent) {
  let stopped = false;
  let controller;
  const run = async () => {
    while (!stopped) {
      try {
        controller = new AbortController();
        const res = await fetch(`${BASE}/api/events`, {
          headers: { Authorization: `Bearer ${session.get()?.token}` },
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`events ${res.status}`);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const line = chunk.split('\n').find((l) => l.startsWith('data: '));
            if (line) { try { onEvent(JSON.parse(line.slice(6))); } catch { /* ignore */ } }
          }
        }
      } catch { /* network drop — retry below */ }
      if (!stopped) {
        onEvent({ type: 'resync' });
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  };
  run();
  return () => { stopped = true; controller?.abort(); };
}
