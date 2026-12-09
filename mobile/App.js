import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { session, setToken, setUnauthorizedHandler } from './src/api';
import { colors } from './src/ui';
import AuthScreen from './src/screens/AuthScreen';
import MemberHome from './src/screens/MemberHome';
import HistoryScreen from './src/screens/HistoryScreen';
import AccountScreen from './src/screens/AccountScreen';
import StaffScanScreen from './src/screens/StaffScanScreen';

export default function App() {
  const [auth, setAuth] = useState(undefined); // undefined = loading, null = signed out

  useEffect(() => {
    session.get().then((s) => { setToken(s?.token || null); setAuth(s); });
  }, []);

  const signIn = useCallback(async (s) => {
    await session.set(s); setToken(s.token); setAuth(s);
  }, []);
  const signOut = useCallback(async () => {
    await session.set(null); setToken(null); setAuth(null);
  }, []);
  useEffect(() => setUnauthorizedHandler(signOut), [signOut]);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {auth === undefined ? (
        <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg }}><ActivityIndicator color={colors.brand} /></View>
      ) : !auth ? (
        <AuthScreen onSignedIn={signIn} />
      ) : auth.kind === 'staff' ? (
        <StaffScanScreen user={auth.user} onSignOut={signOut} />
      ) : (
        <MemberTabs onSignOut={signOut} />
      )}
    </SafeAreaProvider>
  );
}

const TABS = [
  { key: 'card', label: 'My card', icon: '▦' },
  { key: 'history', label: 'History', icon: '☕' },
  { key: 'account', label: 'Account', icon: '◉' },
];

function MemberTabs({ onSignOut }) {
  const [tab, setTab] = useState('card');
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <View style={{ flex: 1 }}>
        {tab === 'card' && <MemberHome />}
        {tab === 'history' && <HistoryScreen />}
        {tab === 'account' && <AccountScreen onSignOut={onSignOut} />}
      </View>
      <SafeAreaView edges={['bottom']} style={s.tabbar}>
        {TABS.map((t) => (
          <Pressable key={t.key} onPress={() => setTab(t.key)} style={s.tab} accessibilityRole="tab" accessibilityState={{ selected: tab === t.key }}>
            <Text style={[s.tabIcon, tab === t.key && s.active]}>{t.icon}</Text>
            <Text style={[s.tabLabel, tab === t.key && s.active]}>{t.label}</Text>
          </Pressable>
        ))}
      </SafeAreaView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  tabbar: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: colors.line },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  tabIcon: { fontSize: 20, color: colors.muted },
  tabLabel: { fontSize: 12, color: colors.muted, marginTop: 2 },
  active: { color: colors.brand, fontWeight: '700' },
});
