import { useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { MoveOutReport, colors } from '@nri/mobile';

/** The tenant's view of the move-out report and what comes back from the deposit. */
export default function MoveOut() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ScrollView contentContainerStyle={s.page}>
      <Text style={s.muted}>If you disagree with a deduction, reply to your manager before the owner decides.</Text>
      <MoveOutReport jobId={id} canDecide={false} />
    </ScrollView>
  );
}

const s = StyleSheet.create({ page: { padding: 20, gap: 12, paddingBottom: 48 }, muted: { color: colors.muted } });
