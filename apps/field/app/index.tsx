import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import { Card, colors, getSupabase, useProfile } from '@nri/mobile';
import { cap, shortDay } from '../src/format';
import { usePhotoQueue } from '../src/useQueue';

interface Job {
  id: string;
  type: string;
  status: string;
  due_on: string;
  property: { title: string | null; address_line: string; area: string | null } | null;
}
interface Repair {
  id: string;
  category: string;
  description: string;
  urgent: boolean;
  status: string;
  created_at: string;
  property: { title: string | null; address_line: string; area: string | null; manager_id: string | null } | null;
}

const REPAIR_STEP: Record<string, string> = {
  reported: 'Needs a quote',
  quoting: 'Quote in progress',
  awaiting_approval: 'Waiting for owner',
  approved: 'Approved: book the vendor',
  in_progress: 'Work in progress',
};

export default function Today() {
  const me = useProfile();
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [repairs, setRepairs] = useState<Repair[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const waiting = usePhotoQueue();

  const load = useCallback(async () => {
    const db = getSupabase();
    const [j, r] = await Promise.all([
      db
        .from('jobs')
        .select('id, type, status, due_on, property:properties(title, address_line, area)')
        .eq('assignee_id', me.id)
        .in('status', ['scheduled', 'in_progress'])
        .order('due_on'),
      db
        .from('repair_requests')
        .select('id, category, description, urgent, status, created_at, property:properties(title, address_line, area, manager_id)')
        .in('status', ['reported', 'quoting', 'awaiting_approval', 'approved', 'in_progress'])
        .order('urgent', { ascending: false })
        .order('created_at'),
    ]);
    setJobs((j.data as unknown as Job[]) ?? []);
    setRepairs(((r.data as unknown as Repair[]) ?? []).filter((x) => x.property?.manager_id === me.id));
  }, [me.id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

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
      {waiting > 0 ? (
        <Card tone="warn">
          <Text>
            {waiting} photo{waiting === 1 ? '' : 's'} waiting to upload. They go up by themselves when there is signal.
          </Text>
        </Card>
      ) : null}
      <Link href="/chat" asChild>
        <Pressable accessibilityRole="button">
          <Text style={s.link}>Owner messages</Text>
        </Pressable>
      </Link>
      <Text style={s.section}>Repairs at your homes</Text>
      {repairs === null ? (
        <Text style={s.muted}>Loading…</Text>
      ) : repairs.length === 0 ? (
        <Text style={s.muted}>No open repairs.</Text>
      ) : (
        repairs.map((r) => {
          const hours = Math.floor((Date.now() - Date.parse(r.created_at)) / 36e5);
          const late = r.status === 'reported' || r.status === 'quoting' ? hours >= 36 : false;
          return (
            <Link key={r.id} href={`/repair/${r.id}`} asChild>
              <Pressable accessibilityRole="button">
                <Card tone={r.urgent || late ? 'warn' : undefined}>
                  <Text style={s.title}>
                    {r.urgent ? 'Urgent · ' : ''}
                    {cap(r.category)} · {REPAIR_STEP[r.status] ?? cap(r.status)}
                  </Text>
                  <Text style={s.muted}>
                    {r.property?.title ?? r.property?.address_line}
                    {r.property?.area ? `, ${r.property.area}` : ''}
                  </Text>
                  <Text numberOfLines={2}>{r.description}</Text>
                  {late ? <Text style={s.warn}>Reported {hours} hours ago: owners expect a quote within 48.</Text> : null}
                </Card>
              </Pressable>
            </Link>
          );
        })
      )}

      <Text style={s.section}>Your jobs</Text>
      {jobs === null ? (
        <Text style={s.muted}>Loading…</Text>
      ) : jobs.length === 0 ? (
        <Text style={s.muted}>No jobs assigned.</Text>
      ) : (
        jobs.map((j) => {
          const body = (
            <Card tone={j.due_on < today ? 'warn' : undefined}>
              <Text style={s.title}>
                {cap(j.type)} · {j.due_on < today ? `overdue since ${shortDay(j.due_on)}` : `due ${shortDay(j.due_on)}`}
              </Text>
              <Text style={s.muted}>
                {j.property?.title ?? j.property?.address_line}
                {j.property?.area ? `, ${j.property.area}` : ''}
              </Text>
            </Card>
          );
          return j.type === 'showing' ? (
            <Pressable key={j.id}>{body}</Pressable>
          ) : (
            <Link key={j.id} href={j.type === 'vendor_job' ? `/job/${j.id}` : `/inspection/${j.id}`} asChild>
              <Pressable accessibilityRole="button">{body}</Pressable>
            </Link>
          );
        })
      )}

      <Pressable onPress={() => getSupabase().auth.signOut()}>
        <Text style={s.link}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 16, gap: 10 },
  section: { fontSize: 18, fontWeight: '600', marginTop: 8 },
  title: { fontSize: 15, fontWeight: '600' },
  muted: { color: colors.muted },
  warn: { color: colors.warn },
  link: { color: colors.accent, textAlign: 'center', marginTop: 24 },
});
