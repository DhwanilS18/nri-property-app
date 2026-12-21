import { useCallback, useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { getSupabase } from './supabase';
import { signedUrl } from './upload';
import { Button, Card, ErrorText, colors } from './ui';

interface Row {
  checklist_item_id: string;
  position: number;
  room: string;
  item: string;
  in_condition: string | null;
  in_note: string | null;
  in_photo: string | null;
  out_condition: string | null;
  out_note: string | null;
  out_photo: string | null;
  tenancy_id: string;
}
interface Deduction {
  id: string;
  description: string;
  amount_inr: number;
  status: 'proposed' | 'approved' | 'declined';
  checklist_item_id: string | null;
}
interface Settlement {
  deposit_inr: number;
  approved_inr: number;
  pending_inr: number;
  refund_inr: number;
}

const inr = (n: number) => `₹${Number(n).toLocaleString('en-IN')}`;
const CONDITION: Record<string, string> = { ok: 'Fine', issue: 'Needs attention', not_applicable: 'Not applicable' };

/**
 * O8: each move-out photo next to its move-in photo, with the deposit
 * deductions. Owners approve or decline; tenants see the outcome.
 */
export function MoveOutReport({ jobId, canDecide }: { jobId: string; canDecide: boolean }) {
  const [rows, setRows] = useState<(Row & { inUrl: string | null; outUrl: string | null })[] | null>(null);
  const [deductions, setDeductions] = useState<Deduction[]>([]);
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getSupabase();
    const { data } = await db.from('move_comparison').select('*').eq('move_out_job_id', jobId).order('position');
    const list = (data as Row[]) ?? [];
    setRows(
      await Promise.all(
        list.map(async (r) => ({
          ...r,
          inUrl: r.in_photo ? await signedUrl('photos', r.in_photo, 3600) : null,
          outUrl: r.out_photo ? await signedUrl('photos', r.out_photo, 3600) : null,
        })),
      ),
    );
    const tenancy = list[0]?.tenancy_id;
    if (!tenancy) return;
    const [d, st] = await Promise.all([
      db.from('deductions').select('id, description, amount_inr, status, checklist_item_id').eq('tenancy_id', tenancy).order('created_at'),
      db.from('deposit_settlement').select('*').eq('tenancy_id', tenancy).single(),
    ]);
    setDeductions((d.data as Deduction[]) ?? []);
    setSettlement(st.data as Settlement);
  }, [jobId]);

  useEffect(() => {
    load();
  }, [load]);

  const decide = async (id: string, decision: 'approved' | 'declined') => {
    setError(null);
    setBusy(id + decision);
    const { error: err } = await getSupabase().rpc('decide_deduction', { p_deduction: id, p_decision: decision });
    setBusy(null);
    if (err) setError(err.message);
    else load();
  };

  if (rows === null) return <Text>Loading…</Text>;
  if (rows.length === 0) return <Text style={s.muted}>The move-out report is not ready yet.</Text>;

  return (
    <View style={s.wrap}>
      {settlement && (
        <Card tone="info">
          <Text style={s.bold}>Deposit</Text>
          <Text>
            {inr(settlement.deposit_inr)} held · {inr(settlement.approved_inr)} deducted · {inr(settlement.refund_inr)} to return
          </Text>
          {settlement.pending_inr > 0 && <Text style={s.warn}>{inr(settlement.pending_inr)} waiting for the owner's decision</Text>}
        </Card>
      )}

      {deductions.length > 0 && (
        <Card>
          <Text style={s.bold}>Deductions</Text>
          {deductions.map((d) => (
            <View key={d.id} style={s.deduction}>
              <View style={s.line}>
                <Text style={{ flex: 1 }}>{d.description}</Text>
                <Text style={s.bold}>{inr(d.amount_inr)}</Text>
              </View>
              {d.status === 'proposed' && canDecide ? (
                <View style={s.line}>
                  <View style={{ flex: 1 }}>
                    <Button label="Approve" onPress={() => decide(d.id, 'approved')} busy={busy === d.id + 'approved'} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button label="Waive" kind="secondary" onPress={() => decide(d.id, 'declined')} busy={busy === d.id + 'declined'} />
                  </View>
                </View>
              ) : (
                <Text style={d.status === 'approved' ? s.warn : s.muted}>
                  {d.status === 'proposed' ? 'Waiting for the owner' : d.status === 'approved' ? 'Deducted' : 'Waived'}
                </Text>
              )}
            </View>
          ))}
          <ErrorText>{error}</ErrorText>
        </Card>
      )}

      {rows.map((r) => (
        <Card key={r.checklist_item_id} tone={r.out_condition === 'issue' ? 'warn' : undefined}>
          <Text style={s.bold}>{r.room}</Text>
          <Text style={s.muted}>{r.item}</Text>
          <View style={s.pair}>
            <Side label="Move-in" url={r.inUrl} condition={r.in_condition} note={r.in_note} />
            <Side label="Move-out" url={r.outUrl} condition={r.out_condition} note={r.out_note} />
          </View>
        </Card>
      ))}
    </View>
  );
}

function Side({ label, url, condition, note }: { label: string; url: string | null; condition: string | null; note: string | null }) {
  return (
    <View style={s.side}>
      <Text style={s.small}>{label}</Text>
      {url ? (
        <Image source={{ uri: url }} style={s.photo} accessibilityLabel={`${label} photo`} />
      ) : (
        <View style={[s.photo, s.nophoto]}>
          <Text style={s.small}>No photo</Text>
        </View>
      )}
      <Text style={condition === 'issue' ? s.warn : s.small}>{condition ? CONDITION[condition] ?? condition : '–'}</Text>
      {note ? <Text style={s.small}>{note}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 12 },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  warn: { color: colors.warn, fontWeight: '600' },
  small: { fontSize: 12, color: colors.muted },
  line: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  deduction: { gap: 8, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  pair: { flexDirection: 'row', gap: 10 },
  side: { flex: 1, gap: 4 },
  photo: { width: '100%', aspectRatio: 1, borderRadius: 8, backgroundColor: '#eee' },
  nophoto: { alignItems: 'center', justifyContent: 'center' },
});
