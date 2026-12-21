import * as Print from 'expo-print';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Card, ErrorText, colors, getSupabase } from '@nri/mobile';
import { inr } from '../../src/format';

interface Line {
  on_date: string | null;
  kind: 'rent' | 'tds' | 'repair' | 'fee';
  description: string;
  amount_inr: number;
  status: string;
}

const KIND: Record<Line['kind'], string> = { rent: 'Rent', tds: 'Tax (TDS)', repair: 'Repairs', fee: 'Our fees' };
const firstOfMonth = (d: Date) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), 1));
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** O9: rent received, TDS, approved repairs and our fees for one month. */
export default function Statement() {
  const params = useLocalSearchParams<{ id: string; month?: string }>();
  const [month, setMonth] = useState(() =>
    params.month && /^\d{4}-\d{2}$/.test(params.month) ? new Date(`${params.month}-01T00:00:00Z`) : firstOfMonth(new Date()),
  );
  const [lines, setLines] = useState<Line[] | null>(null);
  const [title, setTitle] = useState('');

  const load = useCallback(async () => {
    const db = getSupabase();
    const [{ data }, { data: p }] = await Promise.all([
      db.rpc('monthly_statement', { p_property: params.id, p_month: iso(month) }),
      db.from('properties').select('title, address_line').eq('id', params.id).single(),
    ]);
    setLines((data as Line[]) ?? []);
    setTitle(p?.title ?? p?.address_line ?? '');
  }, [params.id, month]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const shift = (n: number) => setMonth((m) => new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + n, 1)));
  const label = month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const counted = (lines ?? []).filter((l) => l.kind !== 'rent' || l.status === 'confirmed' || l.status === 'proof_uploaded');
  const net = counted.reduce((sum, l) => sum + Number(l.amount_inr), 0);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // O9: a PDF the owner can keep, forward to their CA or attach to a tax return.
  const download = async () => {
    setError(null);
    setSaving(true);
    try {
      const esc = (t: string) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
      const rows = (lines ?? [])
        .map(
          (l) =>
            `<tr><td>${l.on_date ?? ''}</td><td>${esc(KIND[l.kind])}</td><td>${esc(l.description)}${
              l.kind === 'rent' && l.status !== 'confirmed' ? ' <em>(not yet confirmed)</em>' : ''
            }</td><td class="n">${esc(inr(l.amount_inr))}</td></tr>`,
        )
        .join('');
      const html = `<html><head><meta charset="utf-8"><style>
        body{font-family:-apple-system,Roboto,Helvetica,sans-serif;padding:32px;color:#1b1b1b}
        h1{font-size:20px;margin:0}p{color:#666;margin:4px 0 20px}
        table{width:100%;border-collapse:collapse;font-size:13px}
        th,td{text-align:left;padding:8px;border-bottom:1px solid #ddd}.n{text-align:right}
        tfoot td{font-weight:700;border-top:2px solid #1b1b1b}
      </style></head><body>
        <h1>Monthly statement: ${esc(label)}</h1><p>${esc(title)}</p>
        <table><thead><tr><th>Date</th><th>Type</th><th>Details</th><th class="n">Amount</th></tr></thead>
        <tbody>${rows}</tbody><tfoot><tr><td colspan="3">Net for the month</td><td class="n">${esc(inr(net))}</td></tr></tfoot></table>
        <p>Rent is paid by the tenant directly to your account. TDS deducted by the tenant appears in your Form 26AS.</p>
      </body></html>`;
      const { uri } = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `Statement ${label}` });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make the PDF.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={s.page}>
      <View style={s.months}>
        <Pressable onPress={() => shift(-1)} accessibilityRole="button" accessibilityLabel="Previous month">
          <Text style={s.arrow}>‹</Text>
        </Pressable>
        <Text style={s.title}>{label}</Text>
        <Pressable onPress={() => shift(1)} accessibilityRole="button" accessibilityLabel="Next month">
          <Text style={s.arrow}>›</Text>
        </Pressable>
      </View>
      <Text style={s.muted}>{title}</Text>

      {lines === null ? (
        <Text>Loading…</Text>
      ) : lines.length === 0 ? (
        <Text style={s.muted}>Nothing recorded for this month.</Text>
      ) : (
        (['rent', 'tds', 'repair', 'fee'] as const).map((k) => {
          const group = lines.filter((l) => l.kind === k);
          if (group.length === 0) return null;
          return (
            <Card key={k}>
              <Text style={s.bold}>{KIND[k]}</Text>
              {group.map((l, i) => (
                <View key={i} style={s.line}>
                  <View style={{ flex: 1 }}>
                    <Text>{l.description}</Text>
                    {k === 'rent' && l.status !== 'confirmed' && (
                      <Text style={s.warn}>{l.status === 'proof_uploaded' ? 'Tenant sent proof; we are checking' : 'Not paid yet'}</Text>
                    )}
                  </View>
                  <Text style={Number(l.amount_inr) < 0 ? s.out : s.in}>{inr(l.amount_inr)}</Text>
                </View>
              ))}
            </Card>
          );
        })
      )}

      <Card tone="info">
        <View style={s.line}>
          <Text style={s.bold}>Net for the month</Text>
          <Text style={s.bold}>{inr(net)}</Text>
        </View>
        <Text style={s.muted}>Rent goes straight to your account. TDS shows as a credit in your Form 26AS.</Text>
      </Card>
      <ErrorText>{error}</ErrorText>
      <Button label="Download PDF" kind="secondary" onPress={download} busy={saving} disabled={!lines?.length} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 48 },
  months: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { fontSize: 32, color: colors.accent, paddingHorizontal: 12 },
  title: { fontSize: 20, fontWeight: '700' },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  warn: { color: colors.warn, fontSize: 13 },
  line: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  in: { color: colors.good, fontWeight: '600' },
  out: { color: colors.ink },
});
