import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { sendQuote } from '@nri/shared';
import { Button, Card, ErrorText, Field, colors, getSupabase, signedUrl, useProfile } from '@nri/mobile';
import { takeStampedPhoto } from '../../src/capture';
import { flushQueue, queuePhoto } from '../../src/queue';
import { cap, inr } from '../../src/format';

interface Repair {
  id: string;
  property_id: string;
  category: string;
  description: string;
  urgent: boolean;
  status: string;
  created_at: string;
  property: { title: string | null; address_line: string; area: string | null; emergency_limit_inr: number } | null;
}
interface Quote {
  id: string;
  status: string;
  total_inr: number;
  vendor_id: string | null;
  note: string | null;
  sent_at: string | null;
}
interface Vendor {
  id: string;
  name: string;
  trade: string;
}
interface Rate {
  id: string;
  trade: string;
  item: string;
  unit: string;
  rate_inr: number;
}
interface Line {
  key: string;
  rate_card_id: string | null;
  description: string;
  quantity: number;
  unit_rate_inr: number;
}

export default function RepairScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useProfile();
  const [repair, setRepair] = useState<Repair | null>(null);
  const [photos, setPhotos] = useState<{ id: string; url: string | null }[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [question, setQuestion] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [rates, setRates] = useState<Rate[]>([]);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [customText, setCustomText] = useState('');
  const [customAmount, setCustomAmount] = useState('');
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getSupabase();
    const [r, q, ph, v, rc, j] = await Promise.all([
      db
        .from('repair_requests')
        .select('id, property_id, category, description, urgent, status, created_at, property:properties(title, address_line, area, emergency_limit_inr)')
        .eq('id', id)
        .single(),
      db.from('quotes').select('id, status, total_inr, vendor_id, note, sent_at').eq('repair_request_id', id).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(1),
      db.from('photos').select('id, storage_path').eq('repair_request_id', id).order('taken_at'),
      db.from('vendors').select('id, name, trade').eq('active', true).order('name'),
      db.from('rate_card').select('id, trade, item, unit, rate_inr').eq('active', true).order('item'),
      db.from('jobs').select('id').eq('repair_request_id', id).eq('type', 'vendor_job').neq('status', 'cancelled').limit(1),
    ]);
    setRepair(r.data as unknown as Repair);
    const latest = ((q.data as Quote[]) ?? [])[0] ?? null;
    setQuote(latest);
    setVendors((v.data as Vendor[]) ?? []);
    setRates((rc.data as Rate[]) ?? []);
    setJobId(((j.data as { id: string }[]) ?? [])[0]?.id ?? null);
    if (latest) {
      setVendorId(latest.vendor_id);
      setNote(latest.note ?? '');
      if (latest.status === 'question') {
        const { data } = await db.from('approvals').select('note').eq('subject_id', latest.id).eq('decision', 'question').order('decided_at', { ascending: false }).limit(1);
        setQuestion(data?.[0]?.note ?? null);
      }
      if (latest.status === 'draft') {
        const { data } = await db.from('quote_lines').select('rate_card_id, description, quantity, unit_rate_inr').eq('quote_id', latest.id);
        setLines(((data as Omit<Line, 'key'>[]) ?? []).map((l, i) => ({ ...l, key: `d${i}` })));
      }
    }
    const list = (ph.data as { id: string; storage_path: string }[]) ?? [];
    setPhotos(await Promise.all(list.map(async (p) => ({ id: p.id, url: await signedUrl('photos', p.storage_path) }))));
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const vendor = vendors.find((v) => v.id === vendorId) ?? null;
  const shownRates = useMemo(
    () =>
      rates.filter(
        (r) => (!vendor || r.trade === vendor.trade) && (!search || r.item.toLowerCase().includes(search.toLowerCase())),
      ),
    [rates, vendor, search],
  );
  const total = lines.reduce((sum, l) => sum + l.quantity * l.unit_rate_inr, 0);
  const building = !quote || quote.status === 'draft' || quote.status === 'declined';

  const addRate = (r: Rate) =>
    setLines((ls) => {
      const found = ls.find((l) => l.rate_card_id === r.id);
      if (found) return ls.map((l) => (l === found ? { ...l, quantity: l.quantity + 1 } : l));
      return [...ls, { key: `${r.id}-${Date.now()}`, rate_card_id: r.id, description: r.item, quantity: 1, unit_rate_inr: Number(r.rate_inr) }];
    });

  const addCustom = () => {
    const amount = Number(customAmount);
    if (!customText.trim() || !(amount > 0)) return setError('Describe the extra item and give its price.');
    setError(null);
    setLines((ls) => [...ls, { key: `c${Date.now()}`, rate_card_id: null, description: customText.trim(), quantity: 1, unit_rate_inr: amount }]);
    setCustomText('');
    setCustomAmount('');
  };

  const changeQty = (key: string, delta: number) =>
    setLines((ls) => ls.flatMap((l) => (l.key !== key ? [l] : l.quantity + delta <= 0 ? [] : [{ ...l, quantity: l.quantity + delta }])));

  const addProblemPhoto = async () => {
    if (!repair) return;
    setError(null);
    try {
      const shot = await takeStampedPhoto();
      if (!shot) return;
      setBusy('photo');
      await queuePhoto(shot, { property_id: repair.property_id, repair_request_id: repair.id, phase: 'before' });
      await flushQueue();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Photo upload failed.');
    } finally {
      setBusy(null);
    }
  };

  const send = async () => {
    if (!repair) return;
    setError(null);
    if (!vendorId) return setError('Choose the vendor.');
    if (lines.length === 0) return setError('Add at least one item.');
    const db = getSupabase();
    setBusy('send');
    try {
      let quoteId = quote?.status === 'draft' ? quote.id : null;
      if (quoteId) {
        const { error: e1 } = await db.from('quote_lines').delete().eq('quote_id', quoteId);
        if (e1) throw e1;
        const { error: e2 } = await db.from('quotes').update({ vendor_id: vendorId, note: note.trim() || null }).eq('id', quoteId);
        if (e2) throw e2;
      } else {
        const { data, error: e3 } = await db
          .from('quotes')
          .insert({ repair_request_id: repair.id, property_id: repair.property_id, vendor_id: vendorId, note: note.trim() || null, created_by: me.id })
          .select('id')
          .single();
        if (e3) throw e3;
        quoteId = data.id as string;
      }
      const { error: e4 } = await db.from('quote_lines').insert(
        lines.map((l) => ({ quote_id: quoteId, rate_card_id: l.rate_card_id, description: l.description, quantity: l.quantity, unit_rate_inr: l.unit_rate_inr })),
      );
      if (e4) throw e4;
      await sendQuote(db, quoteId!);
      setLines([]);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the quote.');
      await load();
    } finally {
      setBusy(null);
    }
  };

  const answerAndResend = async () => {
    if (!quote) return;
    setError(null);
    setBusy('resend');
    try {
      const db = getSupabase();
      const { error: e1 } = await db.from('quotes').update({ note: note.trim() || null }).eq('id', quote.id);
      if (e1) throw e1;
      await sendQuote(db, quote.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not resend.');
    } finally {
      setBusy(null);
    }
  };

  const startWork = async (urgentWithinLimit: boolean) => {
    if (!repair || !quote) return;
    setError(null);
    setBusy('start');
    const { data, error: err } = await getSupabase()
      .from('jobs')
      .insert({
        property_id: repair.property_id,
        type: 'vendor_job',
        assignee_id: me.id,
        repair_request_id: repair.id,
        vendor_id: quote.vendor_id,
        due_on: new Date().toISOString().slice(0, 10),
        status: urgentWithinLimit ? 'in_progress' : 'scheduled',
      })
      .select('id')
      .single();
    setBusy(null);
    if (err) setError(err.message);
    else router.push(`/job/${data.id}`);
  };

  if (!repair) return <Text style={{ padding: 16 }}>Loading…</Text>;

  const limit = Number(repair.property?.emergency_limit_inr ?? 0);
  const canUseEmergency = repair.urgent && quote?.status === 'sent' && limit > 0 && Number(quote.total_inr) <= limit;

  return (
    <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <Text style={s.muted}>
        {repair.property?.title ?? repair.property?.address_line}
        {repair.property?.area ? `, ${repair.property.area}` : ''}
      </Text>
      <Text style={s.title}>
        {repair.urgent ? 'Urgent · ' : ''}
        {cap(repair.category)}
      </Text>
      <Text>{repair.description}</Text>

      <View style={s.grid}>
        {photos.map((p) => (p.url ? <Image key={p.id} source={{ uri: p.url }} style={s.thumb} accessibilityLabel="Problem photo" /> : null))}
      </View>
      <Button label="Add a photo of the problem" kind="secondary" onPress={addProblemPhoto} busy={busy === 'photo'} />

      {quote && !building && (
        <Card tone={quote.status === 'question' ? 'warn' : 'info'}>
          <Text style={s.bold}>
            Quote {inr(quote.total_inr)}:{' '}
            {quote.status === 'sent'
              ? 'waiting for the owner'
              : quote.status === 'approved'
                ? 'approved by the owner'
                : quote.status === 'question'
                  ? 'the owner asked a question'
                  : cap(quote.status)}
          </Text>
          {question ? <Text>"{question}"</Text> : null}
        </Card>
      )}

      {quote?.status === 'question' && (
        <>
          <Field label="Your answer (the owner sees it with the quote)" value={note} onChangeText={setNote} multiline />
          <Button label="Answer and send again" onPress={answerAndResend} busy={busy === 'resend'} />
        </>
      )}

      {canUseEmergency && !jobId && (
        <Card tone="warn">
          <Text>This urgent repair is within the owner's emergency limit of {inr(limit)}, so the work can start now.</Text>
          <Button label="Start now under the emergency limit" onPress={() => startWork(true)} busy={busy === 'start'} />
        </Card>
      )}

      {quote?.status === 'approved' && !jobId && <Button label="Book the vendor job" onPress={() => startWork(false)} busy={busy === 'start'} />}
      {jobId && <Button label="Open the vendor job" onPress={() => router.push(`/job/${jobId}`)} />}

      {building && (
        <>
          <Text style={s.section}>{quote?.status === 'declined' ? 'The owner declined. Write a new quote' : 'Quick quote'}</Text>
          <Text style={s.label}>Vendor</Text>
          <View style={s.chips}>
            {vendors.map((v) => (
              <Pressable key={v.id} onPress={() => setVendorId(v.id)} style={[s.chip, v.id === vendorId && s.chipOn]} accessibilityRole="button">
                <Text style={v.id === vendorId ? s.chipTextOn : undefined}>
                  {v.name} · {cap(v.trade)}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={s.label}>Rate card{vendor ? ` (${cap(vendor.trade)})` : ''}</Text>
          <TextInput style={s.search} placeholder="Search items" value={search} onChangeText={setSearch} />
          {shownRates.slice(0, 12).map((r) => (
            <Pressable key={r.id} onPress={() => addRate(r)} style={s.rate} accessibilityRole="button" accessibilityLabel={`Add ${r.item}`}>
              <Text style={{ flex: 1 }}>{r.item}</Text>
              <Text style={s.muted}>
                {inr(r.rate_inr)}/{r.unit}
              </Text>
              <Text style={s.plus}>＋</Text>
            </Pressable>
          ))}

          <Text style={s.label}>Something not on the rate card</Text>
          <View style={s.row}>
            <TextInput style={[s.search, { flex: 1 }]} placeholder="Item" value={customText} onChangeText={setCustomText} />
            <TextInput style={[s.search, { width: 90 }]} placeholder="₹" keyboardType="number-pad" value={customAmount} onChangeText={setCustomAmount} />
            <Button label="Add" kind="secondary" onPress={addCustom} />
          </View>

          <Card>
            <Text style={s.bold}>This quote</Text>
            {lines.length === 0 ? <Text style={s.muted}>Tap items above to add them.</Text> : null}
            {lines.map((l) => (
              <View key={l.key} style={s.line}>
                <Text style={{ flex: 1 }}>{l.description}</Text>
                <Pressable onPress={() => changeQty(l.key, -1)} accessibilityLabel="One fewer">
                  <Text style={s.qtyBtn}>−</Text>
                </Pressable>
                <Text>{l.quantity}</Text>
                <Pressable onPress={() => changeQty(l.key, 1)} accessibilityLabel="One more">
                  <Text style={s.qtyBtn}>＋</Text>
                </Pressable>
                <Text style={{ width: 80, textAlign: 'right' }}>{inr(l.quantity * l.unit_rate_inr)}</Text>
              </View>
            ))}
            <View style={[s.line, s.total]}>
              <Text style={s.bold}>Total</Text>
              <Text style={s.bold}>{inr(total)}</Text>
            </View>
          </Card>
          <Field label="Note for the owner (optional)" value={note} onChangeText={setNote} multiline />
          <Button label="Send to owner for approval" onPress={send} busy={busy === 'send'} />
        </>
      )}
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 16, gap: 10, paddingBottom: 48 },
  title: { fontSize: 22, fontWeight: '700' },
  section: { fontSize: 18, fontWeight: '600', marginTop: 12 },
  label: { fontWeight: '500', marginTop: 4 },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { width: 96, height: 96, borderRadius: 8, backgroundColor: '#eee' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: '#fff' },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipTextOn: { color: '#fff', fontWeight: '600' },
  search: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 10, backgroundColor: '#fff' },
  rate: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  plus: { color: colors.accent, fontSize: 18, paddingHorizontal: 6 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  qtyBtn: { color: colors.accent, fontSize: 20, paddingHorizontal: 6 },
  total: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8, marginTop: 4 },
});
