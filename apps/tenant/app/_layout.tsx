import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppShell, useProfile, usePush } from '@nri/mobile';

export default function RootLayout() {
  return (
    <>
      <AppShell app="tenant" appTitle="Tenant app" signUpData={{ role: 'tenant' }}>
        <Push />
        <Stack screenOptions={{ headerTintColor: '#1f5fbf', contentStyle: { backgroundColor: '#f7f7f8' } }}>
          <Stack.Screen name="index" options={{ title: 'My home' }} />
          <Stack.Screen name="repair/new" options={{ title: 'Report a problem' }} />
          <Stack.Screen name="repair/[id]" options={{ title: 'Repair' }} />
          <Stack.Screen name="apply" options={{ title: 'Your application' }} />
          <Stack.Screen name="rent" options={{ title: 'Rent' }} />
          <Stack.Screen name="notice" options={{ title: 'Moving out' }} />
          <Stack.Screen name="moveout/[id]" options={{ title: 'Move-out report' }} />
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
