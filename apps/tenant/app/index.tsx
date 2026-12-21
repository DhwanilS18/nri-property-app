import { Link, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import { Button, Card, ErrorText, Field, PendingSignatures, colors, getSupabase, useProfile } from '@nri/mobile';
import { REPAIR_STATUS } from '../src/status';

interface Tenancy {
  id: string;
  property_id: string;
  rent_inr: number;
  rent_due_day: number;
  end_on: string;
  status: string;
  property: { title: string | null; address_line: string; area: string | null } | null;
}
interface Repair {
  id: string;
  category: string;
  status: string;
  created_at: string;
}



export default function Home() {
  const me = useProfile();
  const [tenancy, setTenancy] = useState<Tenancy | null | undefined>(undefined);
  const [repairs, setRepairs] = useState<Repair[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [application, setApplication] = useState<{ id: string; status: string } | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [moveOut, setMoveOut] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getSupabase();
    const { data } = await db
      .from('tenancies')
      .select('id, property_id, rent_inr, rent_due_day, end_on, status, property:properties(title, address_line, area)')
      .eq('tenant_id', me.id)
      .in('status', ['draft', 'signed', 'active', 'notice'])
      .order('start_on', { ascending: false })
      .limit(1);
    const t = ((data as unknown as Tenancy[]) ?? [])[0] ?? null;
    setTenancy(t);
    const { data: apps } = await db
      .from('applications')
      .select('id, status')
      .eq('applicant_id', me.id)
      .in('status', ['applied', 'screening', 'shortlisted', 'approved'])
      .order('created_at', { ascending: false })
      .limit(1);
    setApplication(apps?.[0] ?? null);
    const { data: mo } = await db
      .from('jobs')
      .select('id')
      .eq('type', 'move_out')
      .eq('status', 'done')
      .order('completed_at', { ascending: false })
      .limit(1);
    setMoveOut(mo?.[0]?.id ?? null);
    if (t) {
      const { data: r } = await db
        .from('repair_requests')
        .select('id, category, status, created_at')
        .eq('property_id', t.property_id)
        .order('created_at', { ascending: false })
        .limit(20);
      setRepairs((r as Repair[]) ?? []);
    }
  }, [me.id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (tenancy === undefined) return <Text style={{ padding: 20 }}>Loading…</Text>;
  const join = async () => {
    setCodeError(null);
    setJoining(true);
    const { error } = await getSupabase().rpc('accept_invite', { p_code: code.trim() });
    setJoining(false);
    if (error) setCodeError(error.message);
    else router.push('/apply');
  };

  if (tenancy === null) {
    return (
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        {moveOut && (
          <Pressable onPress={() => router.push(`/moveout/${moveOut}`)} accessibilityRole="button">
            <Card tone="info">
              <Text style={s.bold}>Move-out report and deposit</Text>
              <Text>See the photos and what comes back from your deposit.</Text>
            </Card>
          </Pressable>
        )}
        {application ? (
          <Pressable onPress={() => router.push('/apply')} accessibilityRole="button">
            <Card tone="info">
              <Text style={s.bold}>Your application</Text>
              <Text>Tap to see where it is or update your details.</Text>
            </Card>
          </Pressable>
        ) : (
          <Card tone="info">
            <Text style={s.bold}>Welcome</Text>
            <Text>Enter the invite code your property manager sent you to apply for the home.</Text>
            <Field label="Invite code" value={code} onChangeText={setCode} autoCapitalize="characters" placeholder="AB12CD34" />
            <ErrorText>{codeError}</ErrorText>
            <Button label="Apply" onPress={join} busy={joining} disabled={code.trim().length < 6} />
          </Card>
        )}
        <Pressable onPress={() => getSupabase().auth.signOut()}>
          <Text style={s.link}>Sign out</Text>
        </Pressable>
      </ScrollView>
    );
  }

  const open = repairs.filter((r) => !['done', 'cancelled', 'declined'].includes(r.status));
  const past = repairs.filter((r) => ['done', 'cancelled', 'declined'].includes(r.status));

  return (
    <ScrollView
      contentContainerStyle={s.page}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
    >
      <PendingSignatures refreshKey={refreshing} />
      {moveOut && (
        <Pressable onPress={() => router.push(`/moveout/${moveOut}`)} accessibilityRole="button">
          <Card tone="info">
            <Text style={s.bold}>Move-out report and deposit</Text>
            <Text>See the photos and what comes back from your deposit.</Text>
          </Card>
        </Pressable>
      )}
      <Card>
        <Text style={s.title}>{tenancy.property?.title ?? tenancy.property?.address_line ?? 'Your new home'}</Text>
        <Text style={s.muted}>{tenancy.property?.area}</Text>
        <Text>
          Rent ₹{Number(tenancy.rent_inr).toLocaleString('en-IN')} by the {ordinal(tenancy.rent_due_day)} of each month
        </Text>
        <Text style={s.muted}>
          Agreement ends {new Date(tenancy.end_on).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
        </Text>
      </Card>

      {tenancy.status === 'draft' ? (
        <Text style={s.muted}>Once the agreement is signed and police registration is done, your manager hands over the keys.</Text>
      ) : (
        <>
          <Button label="Report a problem" onPress={() => router.push('/repair/new')} />
          {tenancy.status !== 'signed' && (
            <Button label="Rent: add payment proof" kind="secondary" onPress={() => router.push('/rent')} />
          )}
        </>
      )}

      <Text style={s.section}>Open repairs</Text>
      {open.length === 0 ? <Text style={s.muted}>Nothing open.</Text> : open.map((r) => <RepairRow key={r.id} r={r} />)}
      {past.length > 0 && (
        <>
          <Text style={s.section}>Past repairs</Text>
          {past.map((r) => (
            <RepairRow key={r.id} r={r} />
          ))}
        </>
      )}
      {tenancy.status === 'active' && (
        <Pressable onPress={() => router.push('/notice')} accessibilityRole="button">
          <Text style={s.link}>Moving out? Give notice</Text>
        </Pressable>
      )}
      {tenancy.status === 'notice' && <Text style={s.muted}>You have given notice. Your manager will book the move-out check with you.</Text>}
      <Pressable onPress={() => getSupabase().auth.signOut()}>
        <Text style={s.link}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}

function RepairRow({ r }: { r: Repair }) {
  return (
    <Link href={`/repair/${r.id}`} asChild>
      <Pressable accessibilityRole="button">
        <Card>
          <Text style={s.bold}>{r.category.charAt(0).toUpperCase() + r.category.slice(1)}</Text>
          <Text style={s.muted}>
            {REPAIR_STATUS[r.status] ?? r.status} · reported{' '}
            {new Date(r.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
          </Text>
        </Card>
      </Pressable>
    </Link>
  );
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

const s = StyleSheet.create({
  page: { padding: 20, gap: 12 },
  title: { fontSize: 18, fontWeight: '600' },
  section: { fontSize: 17, fontWeight: '600', marginTop: 8 },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  link: { color: colors.accent, textAlign: 'center', marginTop: 16 },
});
