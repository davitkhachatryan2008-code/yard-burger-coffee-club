import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, RefreshControl, ScrollView, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import * as WebBrowser from 'expo-web-browser';
import { api } from '../api';
import { Button, Card, ErrorText, styles, colors, fmtDate, fmtTime, fmtMoney } from '../ui';

const POLL_MS = 5000; // keeps "redeemed today" in sync seconds after staff confirm

export default function MemberHome() {
  const [me, setMe] = useState(null);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [buying, setBuying] = useState(false);
  const timer = useRef(null);

  const load = useCallback(async () => {
    try { setMe(await api('/api/me')); setError(null); } catch (e) { setError(e); }
  }, []);

  // Poll while the app is in the foreground.
  useEffect(() => {
    const start = () => { clearInterval(timer.current); load(); timer.current = setInterval(load, POLL_MS); };
    const stop = () => clearInterval(timer.current);
    start();
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? start() : stop()));
    return () => { stop(); sub.remove(); };
  }, [load]);

  const buy = async () => {
    setBuying(true);
    try {
      const { url } = await api('/api/me/checkout', { method: 'POST' });
      await WebBrowser.openBrowserAsync(url);
      await load();
    } catch (e) { setError(e); } finally { setBuying(false); }
  };

  if (!me) {
    return <View style={[styles.screen, styles.pad]}>{error ? <ErrorText error={error} /> : <Text style={styles.muted}>Loading…</Text>}</View>;
  }

  const tz = me.timezone;
  const active = me.state === 'active';
  const redeemed = Boolean(me.redeemedToday);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pad}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
      <Text style={styles.h1}>Hi, {me.member.name.split(' ')[0]}</Text>
      <ErrorText error={error} />

      <Card style={{ alignItems: 'center', paddingVertical: 24 }}>
        <View style={{ backgroundColor: '#fff', padding: 12, borderRadius: 12 }}>
          <QRCode value={me.card.qr} size={230} color={colors.ink} backgroundColor="#fff" ecl="Q" />
        </View>
        <Text style={[styles.muted, { marginTop: 10, letterSpacing: 2 }]}>{me.card.cardNumber}</Text>
        <Text style={[styles.muted, { marginTop: 4, textAlign: 'center' }]}>Show this code at the counter. Your physical card works too.</Text>
      </Card>

      {active ? (
        <Card style={{ backgroundColor: redeemed ? colors.warnBg : colors.okBg, borderColor: 'transparent' }}>
          <Text style={[styles.h2, { color: redeemed ? colors.warn : colors.ok }]}>
            {redeemed ? "Today's coffee: enjoyed ✓" : 'Free coffee available today ☕'}
          </Text>
          <Text style={styles.body}>
            {redeemed ? `Redeemed at ${fmtTime(me.redeemedToday.at, tz)}. Come back tomorrow!` : 'Ask for your free coffee at the counter.'}
          </Text>
        </Card>
      ) : null}

      <Card>
        <Text style={styles.label}>Membership</Text>
        {active ? (
          <>
            <Text style={styles.body}>Active until <Text style={{ fontWeight: '700' }}>{fmtDate(me.current.expiresAt, tz)}</Text></Text>
            {me.upcoming && <Text style={styles.muted}>Renewed through {fmtDate(me.paidThrough, tz)}</Text>}
          </>
        ) : (
          <Text style={styles.body}>
            {me.state === 'expired' ? `Expired on ${fmtDate(me.latest.expiresAt, tz)}.`
              : me.state === 'cancelled' ? 'Your membership was cancelled.'
                : me.state === 'upcoming' ? `Starts ${fmtDate(me.upcoming.startsAt, tz)}.`
                  : 'No active membership yet.'}
          </Text>
        )}
        <Text style={[styles.muted, { marginTop: 8 }]}>
          {fmtMoney(me.price.amountCents, me.price.currency)} one-time · 6 months · 1 free coffee per day
        </Text>
        {me.onlinePurchase ? (
          <Button style={{ marginTop: 14 }} title={active ? 'Renew for 6 more months' : `Buy membership — ${fmtMoney(me.price.amountCents, me.price.currency)}`}
            onPress={buy} loading={buying} kind={active ? 'plain' : 'primary'} />
        ) : !active && (
          <Text style={[styles.body, { marginTop: 12 }]}>Pay at the counter and staff will activate it instantly.</Text>
        )}
      </Card>
    </ScrollView>
  );
}
