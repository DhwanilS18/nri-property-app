import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { getSupabase } from './supabase';

const isWeb = Platform.OS === 'web';

// Show notifications that arrive while the app is open (phones only: push is
// not available in the web build, which is used for previews).
if (!isWeb) Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Asks once for permission, then saves this phone's Expo push token so the
 * backend worker can send the notification outbox to it. Fails quietly: the
 * in-app updates list still works without push.
 */
export async function registerForPush(profileId: string): Promise<string | null> {
  if (isWeb || !Device.isDevice) return null;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Updates',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return null;

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return null; // set once the EAS project exists
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await getSupabase()
      .from('push_tokens')
      .upsert({ profile_id: profileId, token, platform: Platform.OS }, { onConflict: 'token' });
    return token;
  } catch {
    return null;
  }
}

const useLastResponse = isWeb ? () => null : Notifications.useLastNotificationResponse;

/** Registers on sign-in and opens the screen a tapped notification points to. */
export function usePush(profileId: string, open: (link: string) => void) {
  useEffect(() => {
    registerForPush(profileId);
  }, [profileId]);

  const last = useLastResponse();
  useEffect(() => {
    const link = last?.notification.request.content.data?.link;
    if (typeof link === 'string' && link.startsWith('/')) open(link);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last]);
}
