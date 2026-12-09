import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

export const colors = {
  bg: '#f7f3ee', surface: '#ffffff', ink: '#2b1d14', muted: '#7a6a5e', line: '#e8e0d6',
  brand: '#6b3e1f', ok: '#1f7a4a', okBg: '#e5f4ea', bad: '#b3261e', badBg: '#fbe9e7', warnBg: '#fff3d6', warn: '#8a5a00',
};

export function Button({ title, onPress, kind = 'primary', disabled, loading, style }) {
  const s = kind === 'primary' ? styles.btnPrimary : kind === 'danger' ? styles.btnDanger : styles.btnPlain;
  const t = kind === 'primary' ? styles.btnPrimaryText : kind === 'danger' ? styles.btnDangerText : styles.btnPlainText;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled || loading}
      style={({ pressed }) => [styles.btn, s, (disabled || loading) && { opacity: 0.55 }, pressed && { opacity: 0.8 }, style]}>
      {loading ? <ActivityIndicator color={kind === 'primary' ? '#fff' : colors.ink} /> : <Text style={[styles.btnText, t]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...props }) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor="#b0a397" style={styles.input} {...props} />
    </View>
  );
}

export function ErrorText({ error }) {
  if (!error) return null;
  return <Text style={styles.error} accessibilityRole="alert">{error.message || String(error)}</Text>;
}

export function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export const fmtDate = (d, tz) => (d ? new Date(d).toLocaleDateString(undefined, { timeZone: tz, year: 'numeric', month: 'long', day: 'numeric' }) : '—');
export const fmtTime = (d, tz) => (d ? new Date(d).toLocaleTimeString(undefined, { timeZone: tz, hour: 'numeric', minute: '2-digit' }) : '—');
export const fmtMoney = (c, cur = 'usd') => new Intl.NumberFormat(undefined, { style: 'currency', currency: cur.toUpperCase() }).format(c / 100);

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  pad: { padding: 20 },
  h1: { fontSize: 28, fontWeight: '800', color: colors.ink, marginBottom: 6 },
  h2: { fontSize: 20, fontWeight: '700', color: colors.ink, marginBottom: 6 },
  body: { fontSize: 16, color: colors.ink, lineHeight: 22 },
  muted: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, backgroundColor: '#fff', color: colors.ink },
  error: { color: colors.bad, backgroundColor: colors.badBg, padding: 12, borderRadius: 10, marginBottom: 12, overflow: 'hidden' },
  card: { backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.line, padding: 18, marginBottom: 14 },
  btn: { borderRadius: 14, paddingVertical: 15, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  btnText: { fontSize: 16, fontWeight: '700' },
  btnPrimary: { backgroundColor: colors.brand }, btnPrimaryText: { color: '#fff' },
  btnPlain: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.line }, btnPlainText: { color: colors.ink },
  btnDanger: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#efc4bf' }, btnDangerText: { color: colors.bad },
  link: { color: colors.brand, fontWeight: '600', fontSize: 15, textAlign: 'center', paddingVertical: 10 },
});
