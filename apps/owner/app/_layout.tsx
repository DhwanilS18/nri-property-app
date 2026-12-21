import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppShell, useProfile, usePush } from '@nri/mobile';

export default function RootLayout() {
  return (
    <>
      <AppShell app="owner" appTitle="Owner app">
        <Push />
        <Stack screenOptions={{ headerTintColor: '#1f5fbf', contentStyle: { backgroundColor: '#f7f7f8' } }}>
          <Stack.Screen name="index" options={{ title: 'My homes' }} />
          <Stack.Screen name="verify" options={{ title: 'Your details' }} />
          <Stack.Screen name="property/new" options={{ title: 'Add a property' }} />
          <Stack.Screen name="property/[id]" options={{ title: 'Property' }} />
          <Stack.Screen name="approvals" options={{ title: 'Waiting for you' }} />
          <Stack.Screen name="quote/[id]" options={{ title: 'Repair quote' }} />
          <Stack.Screen name="report/[id]" options={{ title: 'Report' }} />
          <Stack.Screen name="inbox" options={{ title: 'Updates' }} />
          <Stack.Screen name="shortlist/[propertyId]" options={{ title: 'Choose your tenant' }} />
          <Stack.Screen name="statement/[id]" options={{ title: 'Monthly statement' }} />
          <Stack.Screen name="documents/[id]" options={{ title: 'Documents' }} />
          <Stack.Screen name="invoices" options={{ title: 'Invoices' }} />
          <Stack.Screen name="moveout/[id]" options={{ title: 'Move-out report' }} />
          <Stack.Screen name="chat" options={{ title: 'Your manager' }} />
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
