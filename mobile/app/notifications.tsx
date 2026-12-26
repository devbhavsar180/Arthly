import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import { mobileApi } from "@/lib/api";
import {
  ensureThreeDayReminderScheduled,
  registerForPushNotificationsAsync,
  sendInstantLocalNotification,
} from "@/lib/notifications";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { AppNotification, NotificationPreferences } from "@/types";

export default function NotificationsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    setLoadError("");
    try {
      const [listRes, prefRes] = await Promise.all([
        mobileApi.listNotifications(false, 200),
        mobileApi.getNotificationPreferences(),
      ]);
      setItems(listRes.items || []);
      setUnreadCount(listRes.unread_count || 0);
      setTotalCount(listRes.total_count ?? (listRes.items?.length || 0));
      setPrefs(prefRes);
    } catch (err: any) {
      setLoadError(err?.message || "Could not load notifications.");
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
      Alert.alert(
        "Smart Alerts",
        res.new_reminders_count > 0
          ? `Found ${res.new_reminders_count} new alert(s).`
          : "All goal and budget alerts are up to date."
      );
      await loadData();
    } catch {
      // ignore
    }
  };

  const handleMarkAll = async () => {
    await mobileApi.markAllNotificationsRead().catch(() => {});
    await loadData();
  };

  const handleTestNotification = async () => {
    try {
      const reg = await registerForPushNotificationsAsync();
      await sendInstantLocalNotification(
        "Arthly Local Alert Active",
        "Foreground and background notifications are enabled on this device."
      );
      await mobileApi.sendTestNotification();
      Alert.alert(
        "Test Sent",
        reg.granted
          ? reg.token
            ? "Local & push test notification sent! Pull down to see delivery status."
            : "Local notification shown. " + (reg.reason || "")
          : reg.reason || "Please enable notifications in Android settings."
      );
      await loadData();
    } catch {
      Alert.alert("Notice", "Could not send test notification.");
    }
  };

  const handleTogglePref = async (key: keyof NotificationPreferences, val: boolean) => {
    if (!prefs) return;
    setPrefs({ ...prefs, [key]: val });
    try {
      if (key === "reminders_enabled") {
        await ensureThreeDayReminderScheduled(val);
      }
      if (key === "push_enabled" && val) {
        await registerForPushNotificationsAsync();
      }
      const updated = await mobileApi.updateNotificationPreferences({ [key]: val });
      setPrefs(updated);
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
            <Text style={styles.sub}>
              {totalCount} total · {unreadCount} unread
            </Text>
          </View>
          <TouchableOpacity onPress={handleTestNotification} style={styles.iconAction}>
            <Ionicons name="notifications-outline" size={18} color={colors.brand} />
          </TouchableOpacity>
          <TouchableOpacity onPress={handleCheckReminders} style={styles.iconAction}>
            <Ionicons name="sparkles-outline" size={18} color={colors.brand} />
          </TouchableOpacity>
          <TouchableOpacity onPress={handleMarkAll} style={styles.iconAction}>
            <Ionicons name="checkmark-done-outline" size={18} color={colors.sage} />
          </TouchableOpacity>
        </View>

        {loadError ? (
          <View style={[styles.emptyCard, { borderColor: colors.rose }]}>
            <Ionicons name="alert-circle-outline" size={24} color={colors.rose} />
            <Text style={[styles.emptyText, { color: colors.rose }]}>{loadError}</Text>
          </View>
        ) : null}

        {loading ? (
          <ActivityIndicator style={{ marginTop: 24 }} color={colors.brand} />
        ) : items.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="notifications-off-outline" size={32} color={colors.textLight} />
            <Text style={styles.emptyText}>No notifications yet.</Text>
          </View>
        ) : (
          items.map((n) => {
            const typeIcon =
              n.notification_type === "EXPENSE_ADDED"
                ? { name: "arrow-down-circle" as const, color: colors.rose }
                : n.notification_type === "INCOME_ADDED"
                ? { name: "arrow-up-circle" as const, color: colors.sage }
                : n.notification_type?.includes("GOAL")
                ? { name: "trophy" as const, color: colors.sage }
                : n.notification_type?.includes("BUDGET")
                ? { name: "warning" as const, color: colors.amber }
                : n.notification_type === "BILL_REMINDER"
                ? { name: "calendar" as const, color: colors.indigo }
                : { name: "notifications" as const, color: colors.brand };
            return (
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
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, paddingRight: 8 }}>
                    <Ionicons name={typeIcon.name} size={18} color={typeIcon.color} />
                    <Text style={styles.nTitle}>{n.title}</Text>
                  </View>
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
                <Text style={styles.nDate}>
                  {new Date(n.created_at).toLocaleString()}
                  {n.delivery_status ? ` · ${n.delivery_status}` : ""}
                </Text>
              </TouchableOpacity>
            );
          })
        )}

        {prefs && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Alert Preferences</Text>
            {(
              [
                ["transaction_alerts_enabled", "Expense & Income Added Alerts"],
                ["bill_reminders_enabled", "Recurring & Upcoming Bill Reminders"],
                ["budget_alerts_enabled", "Budget Threshold Alerts"],
                ["goal_alerts_enabled", "Goal Milestones & Reminders"],
                ["unusual_spending_enabled", "Unusual Spending Alerts"],
                ["monthly_summary_enabled", "Monthly Financial Summaries"],
                ["reminders_enabled", "Expense Reminder (Every 3 Days)"],
                ["push_enabled", "Mobile Push Alerts Enabled"],
                ["tts_auto_speak", "Auto-Speak AI Answers"],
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
