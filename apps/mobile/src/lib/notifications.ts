/**
 * FCM Push notification registration & foreground handler hook.
 * Wire `@react-native-firebase/messaging` or `expo-notifications` in EAS builds.
 */
export interface PushMessage {
  title: string;
  body: string;
  match_id?: string;
  booking_id?: string;
}

export async function registerForPushNotifications(): Promise<string | null> {
  // Stub safe for Expo Go previews without native google-services.json
  return null;
}

export function handleIncomingPush(message: PushMessage): string {
  if (message.match_id) {
    return `match:${message.match_id}`;
  }
  if (message.booking_id) {
    return `booking:${message.booking_id}`;
  }
  return "home";
}
