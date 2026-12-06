import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  NativeModules,
  PermissionsAndroid,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { getAccessToken, getApiBaseUrl, mobileApi } from "@/lib/api";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { AppNotification, NotificationPreferences } from "@/types";

const { ArthlyNotificationModule } = NativeModules;

export default function NotificationsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [notifPermissionGranted, setNotifPermissionGranted] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [listRes, prefRes] = await Promise.all([
        mobileApi.listNotifications(false),
        mobileApi.getNotificationPreferences(),
      ]);
      setItems(listRes.items);
      setUnreadCount(listRes.unread_count);
      setPrefs(prefRes);
      if (Platform.OS === "android" && ArthlyNotificationModule?.isPermissionGranted) {
        const granted = await ArthlyNotificationModule.isPermissionGranted();
        setNotifPermissionGranted(Boolean(granted));
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const handleCheckReminders = async () => {
    try {
      const res = await mobileApi.checkSmartReminders();
      if (Platform.OS === "android" && ArthlyNotificationModule?.showLocalNotification) {
        const first = res.notifications?.[0];
        if (first) {
          ArthlyNotificationModule.showLocalNotification(
            first.title,
            first.message,
            "arthly_reminders",
            first.action_url || "/notifications",
            first.id
          );
        } else {
          ArthlyNotificationModule.showLocalNotification(
            "Arthly Smart Check",
            "Your budgets, daily summary, and savings alerts are synced.",
            "arthly_summaries",
            "/notifications",
            `manual_check_${Date.now()}`
          );
        }
      }
      Alert.alert(
        "Smart Alerts Synced",
        res.new_reminders_count > 0
          ? `Found ${res.new_reminders_count} new alert(s) and pushed to Android panel.`
          : "All goal, daily summary, and budget alerts are up to date."
      );
      await loadData();
    } catch {
      // ignore
    }
  };

  const handleRequestPermission = async () => {
    if (Platform.OS !== "android") return;
    if (Number(Platform.Version) >= 33) {
      const res = await PermissionsAndroid.request("android.permission.POST_NOTIFICATIONS" as any);
      setNotifPermissionGranted(res === PermissionsAndroid.RESULTS.GRANTED);
    } else if (ArthlyNotificationModule?.isPermissionGranted) {
      setNotifPermissionGranted(Boolean(await ArthlyNotificationModule.isPermissionGranted()));
    }
  };

  const handleMarkAll = async () => {
    await mobileApi.markAllNotificationsRead().catch(() => {});
    await loadData();
  };

  const handleTogglePref = async (key: keyof NotificationPreferences, val: boolean) => {
    if (!prefs) return;
    setPrefs({ ...prefs, [key]: val });
    try {
      const updated = await mobileApi.updateNotificationPreferences({ [key]: val });
      setPrefs(updated);
      if (key === "push_enabled" && Platform.OS === "android" && ArthlyNotificationModule?.configureBackgroundSync) {
        const [apiUrl, token] = await Promise.all([getApiBaseUrl(), getAccessToken()]);
        if (token) {
          ArthlyNotificationModule.configureBackgroundSync(apiUrl, token, 20, 0, val);
        }
      }
    } catch {
      setPrefs(prefs);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadData();
            }}
            tintColor={colors.brand}
          />
        }
      >
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={20} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Notifications</Text>
            <Text style={styles.sub}>{unreadCount} unread alert(s)</Text>
          </View>
          <TouchableOpacity onPress={handleCheckReminders} style={styles.iconAction}>
            <Ionicons name="sparkles-outline" size={18} color={colors.brand} />
          </TouchableOpacity>
          <TouchableOpacity onPress={handleMarkAll} style={styles.iconAction}>
            <Ionicons name="checkmark-done-outline" size={18} color={colors.sage} />
          </TouchableOpacity>
        </View>

        {loading ? (
          <ActivityIndicator style={{ marginTop: 24 }} color={colors.brand} />
        ) : items.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="notifications-off-outline" size={32} color={colors.textLight} />
            <Text style={styles.emptyText}>No notifications yet.</Text>
          </View>
        ) : (
          items.map((n) => (
            <TouchableOpacity
              key={n.id}
              style={[styles.card, !n.is_read && styles.unreadCard]}
              onPress={async () => {
                if (!n.is_read) {
                  await mobileApi.markNotificationRead(n.id).catch(() => {});
                  loadData();
                }
              }}
            >
              <View style={styles.rowBetween}>
                <Text style={styles.nTitle}>{n.title}</Text>
                <TouchableOpacity
                  onPress={async () => {
                    await mobileApi.deleteNotification(n.id).catch(() => {});
                    loadData();
                  }}
                >
                  <Ionicons name="trash-outline" size={15} color={colors.textLight} />
                </TouchableOpacity>
              </View>
              <Text style={styles.nMsg}>{n.message}</Text>
              <Text style={styles.nDate}>{new Date(n.created_at).toLocaleString()}</Text>
            </TouchableOpacity>
          ))
        )}

        {!notifPermissionGranted && (
          <View style={[styles.card, { borderColor: colors.amber, backgroundColor: colors.amberSoft }]}>
            <Text style={styles.nTitle}>Enable Android System Notifications</Text>
            <Text style={styles.nMsg}>
              Allow notifications so Arthly can show daily summaries, budget alerts, and reminders in your phone notification panel.
            </Text>
            <TouchableOpacity
              onPress={handleRequestPermission}
              style={{
                marginTop: 6,
                backgroundColor: colors.brand,
                paddingVertical: 8,
                paddingHorizontal: 12,
                borderRadius: 10,
                alignSelf: "flex-start",
              }}
            >
              <Text style={{ color: "#fff", fontSize: 12, fontWeight: "700" }}>Allow Notifications</Text>
            </TouchableOpacity>
          </View>
        )}

        {prefs && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Alert Preferences</Text>
            {(
              [
                ["budget_alerts_enabled", "Budget Threshold Alerts (80% / Exceeded)"],
                ["goal_alerts_enabled", "Savings Goal Milestones & Progress"],
                ["unusual_spending_enabled", "Unusual Spending Alerts"],
                ["monthly_summary_enabled", "Daily & Monthly Summaries"],
                ["reminders_enabled", "Recurring Bills & Daily Reminder"],
                ["push_enabled", "Background Android Notifications"],
              ] as [keyof NotificationPreferences, string][]
            ).map(([k, label]) => (
              <View key={k} style={styles.prefRow}>
                <Text style={styles.prefLabel}>{label}</Text>
                <Switch
                  value={Boolean(prefs[k])}
                  onValueChange={(v) => handleTogglePref(k, v)}
                  trackColor={{ false: colors.border, true: colors.brand }}
                />
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    scroll: { padding: 16, paddingBottom: 32, gap: 10 },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
    backBtn: {
      width: 38,
      height: 38,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    title: { fontSize: 20, fontWeight: "800", color: colors.text },
    sub: { fontSize: 11, color: colors.textMuted },
    iconAction: {
      width: 36,
      height: 36,
      borderRadius: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    emptyCard: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 28,
      alignItems: "center",
      gap: 8,
      borderWidth: 1,
      borderColor: colors.border,
    },
    emptyText: { fontSize: 13, color: colors.textMuted },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 5,
    },
    unreadCard: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
    rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    nTitle: { flex: 1, fontSize: 14, fontWeight: "800", color: colors.text, paddingRight: 8 },
    nMsg: { fontSize: 12, color: colors.textMuted, lineHeight: 17 },
    nDate: { fontSize: 10, color: colors.textLight },
    sectionTitle: { fontSize: 15, fontWeight: "800", color: colors.text, marginBottom: 4 },
    prefRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 6,
    },
    prefLabel: { fontSize: 13, fontWeight: "600", color: colors.text },
  });
