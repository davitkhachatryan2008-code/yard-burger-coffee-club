import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, Vibration } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Crypto from 'expo-crypto';
import { api } from '../api';
import { Button, ErrorText, styles, colors, fmtDate, fmtTime } from '../ui';

// Staff mode: scan -> verify -> Confirm free coffee. Same server checks as the web dashboard.
export default function StaffScanScreen({ user, onSignOut }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [phase, setPhase] = useState('scan'); // scan | checking | result | redeeming
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const qr = useRef('');
  const idem = useRef(null);
  const lock = useRef(false);
  const [tz, setTz] = useState(undefined); // show times in the restaurant's time zone
  useEffect(() => { api('/api/config').then((c) => setTz(c.timezone)).catch(() => {}); }, []);

  const reset = () => { setPhase('scan'); setResult(null); setError(null); lock.current = false; };

  const onScanned = async ({ data }) => {
    if (lock.current) return;
    lock.current = true;
    qr.current = data; idem.current = Crypto.randomUUID();
    setPhase('checking'); setError(null);
    try {
      const r = await api('/api/scan/lookup', { method: 'POST', body: { qr: data } });
      setResult(r); setPhase('result');
      Vibration.vibrate(r.ok ? 40 : [0, 80, 80, 80]);
    } catch (e) { setError(e); setPhase('result'); }
  };

  const redeem = async () => {
    setPhase('redeeming'); setError(null);
    try {
      const r = await api('/api/scan/redeem', { method: 'POST', body: { qr: qr.current, idempotencyKey: idem.current }, allowStatus: [409] });
      setResult(r); setPhase('result');
      if (r.result === 'redeemed') { Vibration.vibrate(40); setTimeout(reset, 3500); }
    } catch (e) { setError(e); setPhase('result'); } // same idempotency key => safe to retry
  };

  if (!permission) return <View style={styles.screen} />;
  if (!permission.granted) {
    return (
      <SafeAreaView style={[styles.screen, styles.pad, { justifyContent: 'center' }]}>
        <Text style={styles.h2}>Camera access needed</Text>
        <Text style={[styles.body, { marginBottom: 20 }]}>The camera is used to scan members' QR codes.</Text>
        <Button title="Allow camera" onPress={requestPermission} />
        <Button title="Sign out" kind="plain" onPress={onSignOut} />
      </SafeAreaView>
    );
  }

  const tone = !result ? null : result.result === 'redeemed' ? 'ok' : result.ok ? 'ready' : 'bad';
  const bg = tone === 'ok' ? colors.okBg : tone === 'bad' ? colors.badBg : '#fff';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
      <View style={s.header}>
        <Text style={s.headerText}>☕ Staff · {user.name}</Text>
        <Text style={s.headerLink} onPress={onSignOut}>Sign out</Text>
      </View>
      {phase === 'scan' || phase === 'checking' ? (
        <View style={{ flex: 1 }}>
          <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={phase === 'scan' ? onScanned : undefined} />
          <View style={s.frame} pointerEvents="none" />
          <Text style={s.hint}>{phase === 'checking' ? 'Checking…' : 'Point at the member’s QR code'}</Text>
        </View>
      ) : (
        <View style={[s.panel, { backgroundColor: bg }]}>
          <Text style={[s.icon, { color: tone === 'bad' ? colors.bad : colors.ok }]}>{tone === 'ok' ? '✓' : tone === 'ready' ? '☕' : '✕'}</Text>
          <Text style={styles.h1}>{result?.member?.name || (error ? 'Error' : 'Unknown card')}</Text>
          <Text style={[styles.body, { fontSize: 18, fontWeight: '600', color: tone === 'bad' ? colors.bad : tone === 'ok' ? colors.ok : colors.ink }]}>
            {result?.message}
          </Text>
          {result?.membership && <Text style={[styles.body, { marginTop: 10 }]}>Valid until {fmtDate(result.membership.expiresAt, tz)}</Text>}
          {result?.card && <Text style={styles.muted}>{result.card.kind === 'app' ? 'App QR' : 'Physical card'} · {result.card.cardNumber}</Text>}
          {result?.redemption && <Text style={styles.muted}>Redeemed {fmtTime(result.redemption.at, tz)} by {result.redemption.staffName}</Text>}
          <View style={{ marginTop: 'auto' }}>
            <ErrorText error={error} />
            {result?.result === 'eligible' && <Button title="Confirm free coffee" onPress={redeem} loading={phase === 'redeeming'} />}
            <Button title={result?.result === 'eligible' ? 'Cancel' : 'Scan next'} kind="plain" onPress={reset} />
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.ink },
  headerText: { color: '#f3e9df', fontWeight: '700' },
  headerLink: { color: '#f3e9df', textDecorationLine: 'underline' },
  frame: { position: 'absolute', top: '22%', left: '15%', right: '15%', aspectRatio: 1, borderWidth: 3, borderColor: '#fff', borderRadius: 24 },
  hint: { position: 'absolute', bottom: 48, alignSelf: 'center', color: '#fff', fontSize: 17, fontWeight: '600', backgroundColor: 'rgba(0,0,0,.5)', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, overflow: 'hidden' },
  panel: { flex: 1, padding: 24 },
  icon: { fontSize: 64, fontWeight: '800', marginBottom: 8 },
});
