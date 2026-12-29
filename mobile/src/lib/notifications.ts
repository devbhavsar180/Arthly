/**
 * Reliable Android/iOS Push & Local Notifications manager using expo-notifications.
 * - Creates dedicated Android channels (transactions, alerts, reminders)
 * - Requests Android 13+ notification permissions safely
 * - Registers & refreshes Expo Push Token with Arthly backend
 * - Handles foreground presentation and tap navigation
 * - Schedules local daily bill/expense reminder when enabled
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { mobileApi } from "@/lib/api";

const LAST_SYNCED_PUSH_TOKEN_KEY = "arthly_last_synced_push_token_v1";

// Ensure notifications are shown cleanly even while the app is open in foreground
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export const NOTIFICATION_CHANNELS = {
  transactions: "arthly_transactions",
  alerts: "arthly_alerts",
  reminders: "arthly_reminders",
} as const;

export async function ensureNotificationChannels(): Promise<void> {
  if (Platform.OS !== "android") return;
  await Promise.all([
    Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.transactions, {
      name: "Transactions",
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 180, 120, 180],
      lightColor: "#2563EB",
      sound: "default",
    }),
    Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.alerts, {
      name: "Budget & Financial Alerts",
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 200, 250],
      lightColor: "#F59E0B",
      sound: "default",
    }),
    Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.reminders, {
      name: "Bills & Savings Reminders",
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: "#10B981",
      sound: "default",
    }),
  ]);
}

export async function registerForPushNotificationsAsync(): Promise<{
  granted: boolean;
  token: string | null;
  reason?: string;
}> {
  try {
    await ensureNotificationChannels();

    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;
    if (finalStatus !== "granted") {
      const requested = await Notifications.requestPermissionsAsync();
      finalStatus = requested.status;
    }
    if (finalStatus !== "granted") {
      return {
        granted: false,
        token: null,
        reason: "Notification permission is disabled in Android settings.",
      };
    }

    if (!Device.isDevice) {
      return {
        granted: true,
        token: null,
        reason: "Local notifications enabled (Expo push tokens require a physical device).",
      };
    }

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ||
      Constants?.easConfig?.projectId ||
      "de390afc-5b8c-4190-9f01-9b453220dbdf";

    const pushTokenData = await Notifications.getExpoPushTokenAsync({ projectId });
    const token = pushTokenData?.data || null;
    if (token) {
      // Skip redundant PUT /notifications/preferences on every launch if token didn't change
      const prevToken = await AsyncStorage.getItem(LAST_SYNCED_PUSH_TOKEN_KEY).catch(() => null);
      if (prevToken !== token) {
        await mobileApi.updateNotificationPreferences({
          push_enabled: true,
          expo_push_token: token,
        });
        await AsyncStorage.setItem(LAST_SYNCED_PUSH_TOKEN_KEY, token).catch(() => {});
      }
    }
    return { granted: true, token };
  } catch (err: any) {
    return {
      granted: false,
      token: null,
      reason: err?.message || "Could not register push token.",
    };
  }
}

const THREE_DAY_SECONDS = 3 * 24 * 60 * 60; // 259,200 seconds = 3 days
const THREE_DAY_KIND = "arthly_3day_reminder";
const LEGACY_DAILY_KIND = "arthly_daily_reminder";

export async function ensureThreeDayReminderScheduled(enabled: boolean): Promise<void> {
  try {
    const existing = await Notifications.getAllScheduledNotificationsAsync();

    // Remove legacy daily reminders if present
    for (const req of existing) {
      if (req.content.data?.kind === LEGACY_DAILY_KIND) {
        await Notifications.cancelScheduledNotificationAsync(req.identifier);
      }
    }

    const matchingThreeDay = existing.filter(
      (req) => req.content.data?.kind === THREE_DAY_KIND
    );

    if (!enabled) {
      for (const req of matchingThreeDay) {
        await Notifications.cancelScheduledNotificationAsync(req.identifier);
      }
      return;
    }

    // Deduplicate if more than one somehow exists, keeping the first active schedule
    if (matchingThreeDay.length >= 1) {
      for (const extra of matchingThreeDay.slice(1)) {
        await Notifications.cancelScheduledNotificationAsync(extra.identifier);
      }
      // Do NOT cancel or reset the existing valid 3-day schedule on app launch
      return;
    }

    await ensureNotificationChannels();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "Keep Your Expenses Updated",
        body: "Hey! Have you updated your expenses today? Keep your Arthly records up to date.",
        data: { kind: THREE_DAY_KIND, action_url: "/ai-assistant" },
        sound: "default",
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: THREE_DAY_SECONDS,
        repeats: true,
        channelId: Platform.OS === "android" ? NOTIFICATION_CHANNELS.reminders : undefined,
      },
    });
  } catch {
    // non-fatal
  }
}

export async function sendInstantLocalNotification(
  title: string,
  body: string,
  actionUrl: string = "/notifications",
  channelId: string = NOTIFICATION_CHANNELS.transactions
): Promise<void> {
  try {
    await ensureNotificationChannels();
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data: { action_url: actionUrl },
        sound: "default",
      },
      trigger:
        Platform.OS === "android"
          ? { channelId }
          : null,
    });
  } catch {
    // Fallback without channel trigger
    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          data: { action_url: actionUrl },
          sound: "default",
        },
        trigger: null,
      });
    } catch {
      // ignore
    }
  }
}

export function addNotificationResponseListener(
  onNavigate: (actionUrl: string) => void
) {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const url = response.notification.request.content.data?.action_url;
    if (typeof url === "string" && url.startsWith("/")) {
      onNavigate(url);
    }
  });
}

export function addPushTokenRefreshListener() {
  return Notifications.addPushTokenListener(async (tokenObj) => {
    const tok = tokenObj?.data;
    if (typeof tok === "string" && tok.startsWith("ExponentPushToken[")) {
      try {
        await mobileApi.updateNotificationPreferences({ expo_push_token: tok });
        await AsyncStorage.setItem(LAST_SYNCED_PUSH_TOKEN_KEY, tok).catch(() => {});
      } catch {
        // retry on next launch
      }
    }
  });
}
