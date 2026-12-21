import { createContext, useContext, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { canUseApp, type AppName, type Profile } from '@nri/shared';
import { SignInScreen } from './SignInScreen';
import { getSupabase } from './supabase';
import { useSession } from './useSession';

const ProfileContext = createContext<Profile | null>(null);

/** The signed-in user's profile, inside AppShell. */
export function useProfile(): Profile {
  const p = useContext(ProfileContext);
  if (!p) throw new Error('useProfile must be used inside AppShell');
  return p;
}

interface Props {
  app: AppName;
  appTitle: string;
  signUpData?: Record<string, string>;
  children: ReactNode | ((profile: Profile) => ReactNode);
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
  if (!session) {
    return (
      <SignInScreen appTitle={appTitle} signUpData={signUpData} examplePhone={app === 'owner' ? '+1 416 555 0100' : '+91 90000 00000'} />
    );
  }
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
  return (
    <ProfileContext.Provider value={profile}>
      {typeof children === 'function' ? children(profile) : children}
    </ProfileContext.Provider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  msg: { fontSize: 16, textAlign: 'center' },
  link: { color: '#1f5fbf' },
});
