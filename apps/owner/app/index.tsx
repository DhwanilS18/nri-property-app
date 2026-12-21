import { Link, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Card, PendingSignatures, colors, getSupabase, useProfile } from '@nri/mobile';
import { STATUS_LABEL, type OwnerVerification, type PropertyRow } from '../src/types';

export default function Home() {
  const profile = useProfile();
  const [verification, setVerification] = useState<OwnerVerification | null>(null);
  const [homes, setHomes] = useState<PropertyRow[] | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [unread, setUnread] = useState(0);
  const [shortlists, setShortlists] = useState<{ property_id: string }[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const db = getSupabase();
    const [v, p, w, u, sl] = await Promise.all([
      db.from('owner_verification').select('*').eq('owner_id', profile.id).maybeSingle(),
      db
        .from('properties')
        .select('*, manager:profiles!properties_manager_id_fkey(full_name, phone)')
        .eq('owner_id', profile.id)
        .order('created_at', { ascending: false }),
      db.from('quotes').select('*', { count: 'exact', head: true }).eq('status', 'sent'),
      db.from('notifications').select('*', { count: 'exact', head: true }).is('read_at', null),
      db.from('shortlist').select('property_id').eq('status', 'shortlisted'),
    ]);
    setShortlists((sl.data as { property_id: string }[]) ?? []);
    setUnread(u.count ?? 0);
    setWaiting(w.count ?? 0);
    setVerification(v.data as OwnerVerification | null);
    setHomes((p.data as unknown as PropertyRow[]) ?? []);
  }, [profile.id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <ScrollView contentContainerStyle={s.page} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <Text style={s.hello}>Hello{verification?.full_name ? `, ${verification.full_name.split(' ')[0]}` : ''}</Text>

      {verification && verification.status !== 'verified' && (
        <Pressable onPress={() => router.push('/verify')} accessibilityRole="button">
          <Card tone={verification.verification_note ? 'warn' : 'info'}>
            <Text style={s.cardTitle}>
              {verification.status === 'in_review' ? 'We are checking your documents' : 'Finish your details'}
            </Text>
            <Text style={s.muted}>
              {verification.verification_note
                ? `Please fix this: ${verification.verification_note}`
                : verification.status === 'in_review'
                  ? 'Your ID and PAN are with our office. This usually takes a day.'
                  : 'Add your name, country and time zone, and upload your ID and PAN.'}
            </Text>
          </Card>
        </Pressable>
      )}

      {waiting > 0 && (
        <Pressable onPress={() => router.push('/approvals')} accessibilityRole="button">
          <Card tone="warn">
            <Text style={s.cardTitle}>
              {waiting === 1 ? '1 repair is waiting for your approval' : `${waiting} repairs are waiting for your approval`}
            </Text>
            <Text style={s.muted}>Nothing starts until you approve.</Text>
          </Card>
        </Pressable>
      )}

      {[...new Set(shortlists.map((x) => x.property_id))].map((pid) => (
        <Pressable key={pid} onPress={() => router.push(`/shortlist/${pid}`)} accessibilityRole="button">
          <Card tone="warn">
            <Text style={s.cardTitle}>A tenant is waiting for your approval</Text>
            <Text style={s.muted}>
              {homes?.find((h) => h.id === pid)?.title ?? homes?.find((h) => h.id === pid)?.address_line ?? 'Your home'}: ID and background checks done.
            </Text>
          </Card>
        </Pressable>
      ))}
      <PendingSignatures refreshKey={refreshing} />

      <Text style={s.section}>My homes</Text>
      {homes === null ? (
        <Text style={s.muted}>Loading…</Text>
      ) : homes.length === 0 ? (
        <Card>
          <Text>You haven't added a home yet. It takes about 5 minutes.</Text>
        </Card>
      ) : (
        homes.map((h) => (
          <Link key={h.id} href={`/property/${h.id}`} asChild>
            <Pressable accessibilityRole="button">
              <Card>
                <Text style={s.cardTitle}>{h.title ?? h.address_line}</Text>
                <Text style={s.muted}>
                  {[h.area, h.city].filter(Boolean).join(', ')}
                </Text>
                <View style={s.row}>
                  <Text style={s.badge}>{STATUS_LABEL[h.status] ?? h.status}</Text>
                  <Text style={s.muted}>
                    {h.manager?.full_name ? `Manager: ${h.manager.full_name}` : 'Manager being assigned'}
                  </Text>
                </View>
              </Card>
            </Pressable>
          </Link>
        ))
      )}

      <Button label="Add a property" onPress={() => router.push('/property/new')} />
      <Button label={unread > 0 ? `Updates (${unread} new)` : 'Updates'} kind="secondary" onPress={() => router.push('/inbox')} />
      <Button label="Message your manager" kind="secondary" onPress={() => router.push('/chat')} />
      <Button label="Invoices" kind="secondary" onPress={() => router.push('/invoices')} />
      <Pressable onPress={() => getSupabase().auth.signOut()}>
        <Text style={s.link}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12 },
  hello: { fontSize: 26, fontWeight: '700' },
  section: { fontSize: 18, fontWeight: '600', marginTop: 8 },
  cardTitle: { fontSize: 16, fontWeight: '600' },
  muted: { color: colors.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  badge: {
    backgroundColor: colors.accentSoft,
    color: colors.accent,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
    fontSize: 12,
  },
  link: { color: colors.accent, textAlign: 'center', marginTop: 16 },
});
