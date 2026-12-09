import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api';
import { Button, ErrorText, Field, styles, colors } from '../ui';

// Modes: welcome | login | register | claim | staff
export default function AuthScreen({ onSignedIn }) {
  const [mode, setMode] = useState('welcome');
  const [f, setF] = useState({ name: '', email: '', password: '', code: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF({ ...f, [k]: v });
  const go = (m) => { setError(null); setMode(m); };

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      if (mode === 'staff') {
        const r = await api('/api/auth/staff/login', { method: 'POST', body: { email: f.email, password: f.password } });
        await onSignedIn({ kind: 'staff', token: r.token, user: r.user });
      } else {
        const path = { login: 'login', register: 'register', claim: 'claim' }[mode];
        const body = mode === 'register' ? { name: f.name, email: f.email, password: f.password }
          : mode === 'claim' ? { email: f.email, code: f.code, password: f.password }
            : { email: f.email, password: f.password };
        const r = await api(`/api/auth/member/${path}`, { method: 'POST', body });
        await onSignedIn({ kind: 'member', token: r.token, member: r.member });
      }
    } catch (e) {
      setError(e);
      if (e.body?.error === 'claim_required') setMode('claim');
    } finally { setBusy(false); }
  };

  if (mode === 'welcome') {
    return (
      <SafeAreaView style={[styles.screen, { justifyContent: 'space-between' }]}>
        <View style={{ padding: 28, paddingTop: 60 }}>
          <Text style={{ fontSize: 56 }}>☕</Text>
          <Text style={[styles.h1, { fontSize: 34 }]}>Coffee Club</Text>
          <Text style={[styles.body, { color: colors.muted, fontSize: 18 }]}>One free coffee every day for six months. Show your QR code at the counter.</Text>
        </View>
        <View style={{ padding: 20 }}>
          <Button title="Create account" onPress={() => go('register')} />
          <Button title="Sign in" kind="plain" onPress={() => go('login')} />
          <Button title="I registered at the counter" kind="plain" onPress={() => go('claim')} />
          <Text style={styles.link} onPress={() => go('staff')}>Staff sign in</Text>
        </View>
      </SafeAreaView>
    );
  }

  const titles = { login: 'Sign in', register: 'Create account', claim: 'Set up your app', staff: 'Staff sign in' };
  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
          <Text style={styles.link} onPress={() => go('welcome')}>‹ Back</Text>
          <Text style={styles.h1}>{titles[mode]}</Text>
          {mode === 'claim' && <Text style={[styles.muted, { marginBottom: 16 }]}>Enter the email you gave at the restaurant and the activation code from staff. Your membership and card are already linked.</Text>}
          {mode === 'staff' && <Text style={[styles.muted, { marginBottom: 16 }]}>For restaurant staff: scan members' QR codes.</Text>}
          {mode === 'register' && <Field label="Name" value={f.name} onChangeText={set('name')} autoComplete="name" textContentType="name" />}
          <Field label="Email" value={f.email} onChangeText={set('email')} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="username" />
          {mode === 'claim' && <Field label="Activation code" value={f.code} onChangeText={set('code')} autoCapitalize="characters" placeholder="ABCD-EFGH" />}
          <Field label={mode === 'login' || mode === 'staff' ? 'Password' : 'Choose a password (8+ characters)'} value={f.password} onChangeText={set('password')} secureTextEntry
            textContentType={mode === 'login' || mode === 'staff' ? 'password' : 'newPassword'} />
          <ErrorText error={error} />
          <Button title={titles[mode]} onPress={submit} loading={busy} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
