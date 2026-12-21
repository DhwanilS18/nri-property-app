import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { canUseApp, type AppName, type Profile } from '@nri/shared';
import { SignInScreen } from './SignInScreen';
import { getSupabase } from './supabase';
import { useSession } from './useSession';

interface Props {
  app: AppName;
  appTitle: string;
  signUpData?: Record<string, string>;
  children: (profile: Profile) => ReactNode;
}

/** Shows sign-in, then the app only if the user's role belongs in it. */
export function AppShell({ app, appTitle, signUpData, children }: Props) {
  const { loading, session, profile } = useSession();

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }
  if (!session) return <SignInScreen appTitle={appTitle} signUpData={signUpData} />;
  if (!profile || !canUseApp(app, profile.role)) {
    return (
      <View style={styles.center}>
        <Text style={styles.msg}>This account can't use the {appTitle}. Contact your property manager.</Text>
        <Pressable onPress={() => getSupabase().auth.signOut()}>
          <Text style={styles.link}>Sign out</Text>
        </Pressable>
      </View>
    );
  }
  return <>{children(profile)}</>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  msg: { fontSize: 16, textAlign: 'center' },
  link: { color: '#1f5fbf' },
});
