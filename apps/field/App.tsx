import { StatusBar } from 'expo-status-bar';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppShell, getSupabase } from '@nri/mobile';

export default function App() {
  return (
    <>
      <AppShell app="field" appTitle="Field app">
        {(profile) => (
          <View style={styles.container}>
            <Text style={styles.heading}>Today's jobs</Text>
            <Text>Signed in as {profile.full_name ?? profile.phone}</Text>
            <Text style={styles.muted}>Your inspections, showings and vendor jobs will show here.</Text>
            <Pressable onPress={() => getSupabase().auth.signOut()}>
              <Text style={styles.link}>Sign out</Text>
            </Pressable>
          </View>
        )}
      </AppShell>
      <StatusBar style="auto" />
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff', padding: 24, paddingTop: 72, gap: 8 },
  heading: { fontSize: 24, fontWeight: '700' },
  muted: { color: '#666' },
  link: { color: '#1f5fbf', marginTop: 16 },
});
