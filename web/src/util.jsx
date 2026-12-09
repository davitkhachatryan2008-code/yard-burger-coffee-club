import { useCallback, useEffect, useState, createContext, useContext } from 'react';
import { api } from './api.js';

export const ConfigContext = createContext({ timezone: undefined, clubName: 'Coffee Club', priceCents: 2000, currency: 'usd' });
export const useConfig = () => useContext(ConfigContext);

/** Load data and get [data, error, reload]. */
export function useApi(path, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(() => {
    if (!path) return;
    setState((s) => ({ ...s, loading: true }));
    api(path).then(
      (data) => setState({ data, error: null, loading: false }),
      (error) => setState({ data: null, error, loading: false }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(load, [load]);
  return { ...state, reload: load };
}

export function useFormatters() {
  const { timezone, currency } = useConfig();
  return {
    date: (d) => (d ? new Date(d).toLocaleDateString(undefined, { timeZone: timezone, year: 'numeric', month: 'short', day: 'numeric' }) : '—'),
    dateTime: (d) => (d ? new Date(d).toLocaleString(undefined, { timeZone: timezone, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'),
    time: (d) => (d ? new Date(d).toLocaleTimeString(undefined, { timeZone: timezone, hour: 'numeric', minute: '2-digit' }) : '—'),
    money: (c, cur = currency) => new Intl.NumberFormat(undefined, { style: 'currency', currency: cur.toUpperCase() }).format(c / 100),
    day: (s) => (s ? new Date(`${s}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }) : '—'),
  };
}

/** Today's date (YYYY-MM-DD) in the restaurant's time zone. */
export function todayIn(timezone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

const STATE_LABEL = {
  active: 'Active', expired: 'Expired', cancelled: 'Cancelled', none: 'No membership', upcoming: 'Starts later', pending: 'Pending', deactivated: 'Deactivated',
};
export function StateBadge({ state }) {
  return <span className={`badge badge-${state}`}>{STATE_LABEL[state] || state}</span>;
}

export function ErrorNote({ error }) {
  if (!error) return null;
  return <div className="note note-error" role="alert">{error.message}</div>;
}

export const METHOD_LABEL = { cash: 'Cash', card_terminal: 'Card terminal', stripe: 'Online (Stripe)', other: 'Other' };
