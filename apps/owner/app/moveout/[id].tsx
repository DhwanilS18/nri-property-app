import { useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { MoveOutReport, colors } from '@nri/mobile';
import { RateJob } from '../../src/RateJob';

/** O8: move-out photos next to move-in photos; approve or waive each deduction. */
export default function MoveOut() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ScrollView contentContainerStyle={s.page}>
      <Text style={s.muted}>
        Each photo from the day the tenant moved out sits next to the same spot on the day they moved in. Approve a deduction
        only if the damage is more than normal wear.
      </Text>
      <MoveOutReport jobId={id} canDecide />
      <RateJob jobId={id} />
    </ScrollView>
  );
}

const s = StyleSheet.create({ page: { padding: 20, gap: 12, paddingBottom: 48 }, muted: { color: colors.muted } });
