import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Card, colors, getSupabase, useProfile } from '@nri/mobile';

/** Owner rating after a report or job (one of the ten KPIs). */
export function RateJob({ jobId }: { jobId: string }) {
  const me = useProfile();
  const [stars, setStars] = useState<number | null>(null);
  const [propertyId, setPropertyId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const db = getSupabase();
    db.from('jobs')
      .select('property_id, status')
      .eq('id', jobId)
      .single()
      .then(({ data }) => setPropertyId(data?.status === 'done' ? data.property_id : null));
    db.from('ratings')
      .select('stars')
      .eq('job_id', jobId)
      .eq('rated_by', me.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setStars(data.stars);
          setSaved(true);
        }
      });
  }, [jobId, me.id]);

  if (!propertyId) return null;

  const rate = async (n: number) => {
    if (saved) return;
    setStars(n);
    const { error } = await getSupabase().from('ratings').insert({ job_id: jobId, property_id: propertyId, stars: n });
    if (!error) setSaved(true);
  };

  return (
    <Card>
      <Text style={s.bold}>{saved ? 'Thanks for rating this' : 'How did we do?'}</Text>
      <View style={s.row}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable
            key={n}
            onPress={() => rate(n)}
            disabled={saved}
            accessibilityRole="button"
            accessibilityLabel={`${n} star${n === 1 ? '' : 's'}`}
            hitSlop={6}
          >
            <Text style={[s.star, stars !== null && n <= stars && s.on]}>★</Text>
          </Pressable>
        ))}
      </View>
    </Card>
  );
}

const s = StyleSheet.create({
  bold: { fontWeight: '600' },
  row: { flexDirection: 'row', gap: 8 },
  star: { fontSize: 32, color: colors.line },
  on: { color: '#f2a900' },
});
