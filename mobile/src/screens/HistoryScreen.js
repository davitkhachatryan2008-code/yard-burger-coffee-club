import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, Text, View } from 'react-native';
import { api } from '../api';
import { ErrorText, styles, colors, fmtTime } from '../ui';

export default function HistoryScreen() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tz, setTz] = useState(undefined);

  const load = useCallback(async () => {
    try {
      const [h, me] = await Promise.all([api('/api/me/redemptions'), api('/api/me')]);
      setItems(h.redemptions); setTz(me.timezone); setError(null);
    } catch (e) { setError(e); }
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.pad}
      data={items || []}
      keyExtractor={(r) => r.id}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      ListHeaderComponent={<><Text style={styles.h1}>Free coffees</Text><ErrorText error={error} />
        {items && <Text style={[styles.muted, { marginBottom: 12 }]}>{items.length} redeemed</Text>}</>}
      ListEmptyComponent={items && <Text style={styles.muted}>No free coffees yet — your first one is waiting!</Text>}
      renderItem={({ item }) => (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line }}>
          <Text style={styles.body}>
            {new Date(`${item.day}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
          </Text>
          <Text style={styles.muted}>{fmtTime(item.at, tz)} · {item.cardKind === 'app' ? 'App' : 'Card'}</Text>
        </View>
      )}
    />
  );
}
