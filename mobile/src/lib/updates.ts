/**
 * Safe EAS OTA Update checker & background downloader.
 * - Never runs in dev / Expo Go to prevent errors
 * - Downloads compatible JS/UI/AI updates silently in the background
 * - Never interrupts an active transaction; applies cleanly on next restart
 */
import * as Updates from "expo-updates";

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
      return {
        ...base,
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
