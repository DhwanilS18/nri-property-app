import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Card, colors, getSupabase } from '@nri/mobile';
import { inr } from '../src/format';

interface Invoice {
  id: string;
  number: string;
  description: string | null;
  amount_inr: number;
  gst_inr: number;
  status: 'issued' | 'paid' | 'void';
  issued_on: string;
  paid_on: string | null;
  payment_url: string | null;
  property: { title: string | null; address_line: string } | null;
}

/** Our GST invoices to the owner (A6, owner side). */
export default function Invoices() {
  const [list, setList] = useState<Invoice[] | null>(null);

  const load = useCallback(async () => {
    const { data } = await getSupabase()
      .from('invoices')
      .select('id, number, description, amount_inr, gst_inr, status, issued_on, paid_on, payment_url, property:properties(title, address_line)')
      .order('issued_on', { ascending: false })
      .limit(50);
    setList((data as unknown as Invoice[]) ?? []);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const unpaid = (list ?? []).filter((i) => i.status === 'issued');
  const due = unpaid.reduce((sum, i) => sum + Number(i.amount_inr) + Number(i.gst_inr), 0);

  return (
    <ScrollView contentContainerStyle={s.page}>
      {unpaid.length > 0 && (
        <Card tone="warn">
          <Text style={s.bold}>To pay: {inr(due)}</Text>
          <Text>Pay by card with the Pay button, or by bank transfer quoting the invoice number.</Text>
        </Card>
      )}
      {list?.length === 0 && <Text style={s.muted}>No invoices yet.</Text>}
      {(list ?? []).map((i) => (
        <Card key={i.id}>
          <View style={s.row}>
            <Text style={s.bold}>{i.number}</Text>
            <Text style={i.status === 'paid' ? s.good : i.status === 'void' ? s.muted : s.warn}>
              {i.status === 'paid' ? 'Paid' : i.status === 'void' ? 'Cancelled' : 'Unpaid'}
            </Text>
          </View>
          <Text>{i.description}</Text>
          <Text style={s.muted}>
            {i.property?.title ?? i.property?.address_line} · {new Date(i.issued_on).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
          </Text>
          <Text>
            {inr(i.amount_inr)} + GST {inr(i.gst_inr)} = <Text style={s.bold}>{inr(Number(i.amount_inr) + Number(i.gst_inr))}</Text>
          </Text>
          {i.status === 'issued' && i.payment_url && <Button label="Pay by card" onPress={() => Linking.openURL(i.payment_url!)} />}
        </Card>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 48 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  bold: { fontWeight: '600' },
  muted: { color: colors.muted },
  warn: { color: colors.warn, fontWeight: '600' },
  good: { color: colors.good, fontWeight: '600' },
});
