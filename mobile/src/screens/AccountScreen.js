import { useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, Text } from 'react-native';
import Constants from 'expo-constants';
import { api } from '../api';
import { Button, Card, ErrorText, Field, styles } from '../ui';

export default function AccountScreen({ onSignOut }) {
  const [me, setMe] = useState(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const privacyUrl = Constants.expoConfig?.extra?.privacyPolicyUrl;

  useEffect(() => {
    api('/api/me').then((r) => { setMe(r.member); setName(r.member.name); setPhone(r.member.phone || ''); }, setError);
  }, []);

  const act = async (key, fn, ok) => {
    setBusy(key); setError(null); setMsg(null);
    try { await fn(); setMsg(ok); } catch (e) { setError(e); } finally { setBusy(null); }
  };

  // Apple and Google both require that users can delete their account from inside the app.
  const confirmDelete = () => Alert.alert(
    'Delete account?',
    'This permanently deletes your account and personal data and deactivates your QR codes. Any remaining membership time will be lost. This cannot be undone.',
    [{ text: 'Cancel', style: 'cancel' }, {
      text: 'Delete', style: 'destructive',
      onPress: () => act('delete', async () => { await api('/api/me', { method: 'DELETE' }); await onSignOut(); }),
    }],
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
      <Text style={styles.h1}>Account</Text>
      {msg && <Text style={[styles.body, { marginBottom: 12 }]}>✓ {msg}</Text>}
      <ErrorText error={error} />
      <Card>
        <Text style={[styles.muted, { marginBottom: 12 }]}>{me?.email}</Text>
        <Field label="Name" value={name} onChangeText={setName} />
        <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        <Button title="Save" kind="plain" loading={busy === 'save'}
          onPress={() => act('save', () => api('/api/me', { method: 'PATCH', body: { name, phone: phone || null } }), 'Saved')} />
      </Card>
      <Card>
        <Field label="Current password" value={pw.current} onChangeText={(v) => setPw({ ...pw, current: v })} secureTextEntry textContentType="password" />
        <Field label="New password" value={pw.next} onChangeText={(v) => setPw({ ...pw, next: v })} secureTextEntry textContentType="newPassword" />
        <Button title="Change password" kind="plain" loading={busy === 'pw'}
          onPress={() => act('pw', async () => { await api('/api/me/password', { method: 'POST', body: { currentPassword: pw.current, newPassword: pw.next } }); setPw({ current: '', next: '' }); }, 'Password changed')} />
      </Card>
      <Button title="Sign out" kind="plain" onPress={onSignOut} />
      {privacyUrl && <Text style={styles.link} onPress={() => Linking.openURL(privacyUrl)}>Privacy policy</Text>}
      <Button title="Delete account" kind="danger" loading={busy === 'delete'} onPress={confirmDelete} style={{ marginTop: 24 }} />
    </ScrollView>
  );
}
