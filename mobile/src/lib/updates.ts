/**
 * Safe EAS OTA Update checker & background downloader.
 * - Never runs in dev / Expo Go to prevent errors
 * - Downloads compatible JS/UI/AI updates silently in the background
 * - Never interrupts an active transaction; applies cleanly on next restart
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Updates from "expo-updates";
import { NOTIFICATION_CHANNELS, sendInstantLocalNotification } from "@/lib/notifications";

const LAST_NOTIFIED_UPDATE_KEY = "arthly_last_notified_ota_id";

export interface OtaUpdateStatus {
  isEnabled: boolean;
  channel: string;
  runtimeVersion: string;
  updateId: string | null;
  status: "idle" | "checking" | "downloading" | "ready" | "up_to_date" | "disabled" | "error";
  message: string;
}

export function getUpdateInfo(): OtaUpdateStatus {
  const isEnabled = !__DEV__ && Updates.isEnabled;
  return {
    isEnabled,
    channel: Updates.channel || "preview",
    runtimeVersion: String(Updates.runtimeVersion || "1.6.0"),
    updateId: Updates.updateId || null,
    status: isEnabled ? "idle" : "disabled",
    message: isEnabled
      ? "Automatic OTA updates are enabled."
      : "OTA updates run automatically in installed preview/production builds.",
  };
}

export async function checkAndDownloadUpdateSafely(): Promise<OtaUpdateStatus> {
  const base = getUpdateInfo();
  if (!base.isEnabled) {
    return base;
  }

  try {
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable) {
      return {
        ...base,
        status: "up_to_date",
        message: "App is already on the latest update.",
      };
    }

    const fetchRes = await Updates.fetchUpdateAsync();
    if (fetchRes.isNew) {
      const newId = fetchRes.manifest?.id || check.manifest?.id || "latest";
      const prevNotified = await AsyncStorage.getItem(LAST_NOTIFIED_UPDATE_KEY).catch(() => null);
      if (prevNotified !== newId) {
        await AsyncStorage.setItem(LAST_NOTIFIED_UPDATE_KEY, newId).catch(() => {});
        await sendInstantLocalNotification(
          "Arthly Update Ready!",
          "A new update has been downloaded. Restart Arthly to apply the latest features & fixes.",
          "/(tabs)/profile",
          NOTIFICATION_CHANNELS.alerts
        );
      }
      return {
        ...base,
        updateId: newId,
        status: "ready",
        message: "New update downloaded. It will apply automatically the next time you restart Arthly.",
      };
    }

    return {
      ...base,
      status: "up_to_date",
      message: "App is up to date.",
    };
  } catch (err: any) {
    return {
      ...base,
      status: "error",
      message: err?.message ? `Update check skipped: ${err.message}` : "Update check temporarily unavailable.",
    };
  }
}

export async function applyDownloadedUpdateNow(): Promise<void> {
  if (!__DEV__ && Updates.isEnabled) {
    await Updates.reloadAsync();
  }
}
