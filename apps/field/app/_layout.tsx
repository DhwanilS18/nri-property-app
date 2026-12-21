import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppShell, useProfile, usePush } from '@nri/mobile';

export default function RootLayout() {
  return (
    <>
      <AppShell app="field" appTitle="Field app">
        <Push />
        <Stack screenOptions={{ headerTintColor: '#1f5fbf', contentStyle: { backgroundColor: '#f7f7f8' } }}>
          <Stack.Screen name="index" options={{ title: "Today's work" }} />
          <Stack.Screen name="repair/[id]" options={{ title: 'Repair' }} />
          <Stack.Screen name="job/[id]" options={{ title: 'Vendor job' }} />
          <Stack.Screen name="inspection/[id]" options={{ title: 'Inspection' }} />
          <Stack.Screen name="keys/[propertyId]" options={{ title: 'Keys' }} />
          <Stack.Screen name="moveout/[id]" options={{ title: 'Move-out and deposit' }} />
          <Stack.Screen name="showing/[id]" options={{ title: 'Showing' }} />
          <Stack.Screen name="chat/index" options={{ title: 'Owner messages' }} />
          <Stack.Screen name="chat/[ownerId]" options={{ title: 'Owner' }} />
        </Stack>
      </AppShell>
      <StatusBar style="dark" />
    </>
  );
}

/** Push notifications: registers this phone and opens the screen a tapped notification points to. */
function Push() {
  const me = useProfile();
  usePush(me.id, (link) => router.push(link as never));
  return null;
}
