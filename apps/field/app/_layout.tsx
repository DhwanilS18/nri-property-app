import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppShell } from '@nri/mobile';

export default function RootLayout() {
  return (
    <>
      <AppShell app="field" appTitle="Field app">
        <Stack screenOptions={{ headerTintColor: '#1f5fbf', contentStyle: { backgroundColor: '#f7f7f8' } }}>
          <Stack.Screen name="index" options={{ title: "Today's work" }} />
          <Stack.Screen name="repair/[id]" options={{ title: 'Repair' }} />
          <Stack.Screen name="job/[id]" options={{ title: 'Vendor job' }} />
          <Stack.Screen name="inspection/[id]" options={{ title: 'Inspection' }} />
          <Stack.Screen name="keys/[propertyId]" options={{ title: 'Keys' }} />
        </Stack>
      </AppShell>
      <StatusBar style="dark" />
    </>
  );
}
