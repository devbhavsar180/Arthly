import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ApiError, mobileApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import {
  AdminBudgetRecordOut,
  AdminDashboardStats,
  AdminTransactionRecordOut,
  AdminUserItem,
  AppConfigItem,
  SystemCategoryItem,
} from "@/types";

export default function MobileAdminScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const [tab, setTab] = useState<"overview" | "users" | "records" | "categories" | "broadcast">("overview");
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [records, setRecords] = useState<AdminTransactionRecordOut[]>([]);
  const [categories, setCategories] = useState<SystemCategoryItem[]>([]);
  const [configs, setConfigs] = useState<AppConfigItem[]>([]);
  const [search, setSearch] = useState("");
  const [newCatName, setNewCatName] = useState("");
  const [annTitle, setAnnTitle] = useState("");
  const [annMsg, setAnnMsg] = useState("");
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    if (user?.role !== "ADMIN") return;
    try {
      const [sRes, uRes, cRes, cfgRes, rRes] = await Promise.all([
        mobileApi.getAdminDashboard(),
        mobileApi.getAdminUsers({ search: search || undefined }),
        mobileApi.listSystemCategories(),
        mobileApi.listAdminConfigs(),
        mobileApi.adminListTransactions({ limit: 50 }),
      ]);
      setStats(sRes);
      setUsers(uRes);
      setCategories(cRes);
      setConfigs(cfgRes);
      setRecords(rRes);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [user?.role, search]);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  if (user?.role !== "ADMIN") {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.ivory }]}>
        <View style={styles.deniedBox}>
          <Ionicons name="lock-closed" size={36} color={colors.rose} />
          <Text style={[styles.deniedTitle, { color: colors.text }]}>Admin Access Required</Text>
          <TouchableOpacity style={styles.backHomeBtn} onPress={() => router.back()}>
            <Text style={styles.backHomeText}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.ivory }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={20} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: colors.text }]}>Arthly Admin Panel</Text>
            <Text style={[styles.sub, { color: colors.textMuted }]}>Governance, security & database management</Text>
          </View>
        </View>

        <View style={styles.tabRow}>
          {(["overview", "users", "records", "categories", "broadcast"] as const).map((t) => (
            <TouchableOpacity
              key={t}
              style={[styles.tabPill, tab === t && styles.tabPillActive]}
              onPress={() => setTab(t)}
            >
              <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
                {t.toUpperCase()}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {loading && !stats ? (
          <ActivityIndicator style={{ marginTop: 24 }} color={colors.brand} />
        ) : (
          <>
            {tab === "overview" && stats && (
              <View style={styles.grid}>
                <Tile label="Total Users" value={stats.total_users} colors={colors} styles={styles} />
                <Tile label="Active Users" value={stats.active_users} colors={colors} styles={styles} />
                <Tile label="Inactive Users" value={stats.inactive_users ?? 0} colors={colors} styles={styles} />
                <Tile label="Transactions" value={stats.total_transactions_count} colors={colors} styles={styles} />
                <Tile label="Categories" value={stats.total_categories_count ?? 0} colors={colors} styles={styles} />
                <Tile label="Bank Accounts" value={stats.total_bank_accounts_count ?? 0} colors={colors} styles={styles} />

                <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Text style={[styles.cardTitle, { color: colors.text }]}>Feature Flags</Text>
                  {configs.map((cfg) => (
                    <View key={cfg.key} style={styles.rowBetween}>
                      <Text style={[styles.cfgKey, { color: colors.text }]}>{cfg.key}</Text>
                      <TouchableOpacity
                        style={styles.toggleBtn}
                        onPress={async () => {
                          const nextVal = cfg.value === "true" ? "false" : "true";
                          await mobileApi.updateAdminConfig(cfg.key, nextVal);
                          loadAll();
                        }}
                      >
                        <Text style={styles.toggleText}>{cfg.value}</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {tab === "users" && (
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.ivory, color: colors.text, borderColor: colors.border }]}
                  placeholder="Search name, email or mobile..."
                  placeholderTextColor={colors.textLight}
                  value={search}
                  onChangeText={setSearch}
                />
                {users.map((u) => (
                  <View key={u.id} style={styles.userRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.uName, { color: colors.text }]}>
                        {u.full_name} ({u.role})
                      </Text>
                      <Text style={[styles.uSub, { color: colors.textMuted }]}>
                        {u.email} · {u.mobile_number || "No mobile"}
                      </Text>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      {/* Active/Inactive Toggle */}
                      <TouchableOpacity
                        style={[
                          styles.statusBtn,
                          { backgroundColor: u.is_active ? colors.roseSoft : colors.sageSoft },
                        ]}
                        onPress={async () => {
                          try {
                            await mobileApi.updateAdminUserStatus(u.id, !u.is_active);
                            loadAll();
                          } catch (err) {
                            Alert.alert("Error", err instanceof ApiError ? err.message : "Failed");
                          }
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: "700",
                            color: u.is_active ? colors.rose : colors.sage,
                          }}
                        >
                          {u.is_active ? "Disable" : "Activate"}
                        </Text>
                      </TouchableOpacity>

                      {/* Password Reset */}
                      <TouchableOpacity
                        style={[styles.actionIconBtn, { backgroundColor: colors.brandSoft }]}
                        onPress={async () => {
                          try {
                            const res = await mobileApi.adminResetUserPassword(u.id);
                            Alert.alert(
                              "Temporary Password Generated",
                              `User: ${u.full_name}\n\nTemp Password: ${res.temporary_password}\n\nProvide this securely to the user.`
                            );
                          } catch (err) {
                            Alert.alert("Error", err instanceof ApiError ? err.message : "Reset failed");
                          }
                        }}
                      >
                        <Ionicons name="key-outline" size={15} color={colors.brand} />
                      </TouchableOpacity>

                      {/* Delete User */}
                      <TouchableOpacity
                        style={[styles.actionIconBtn, { backgroundColor: colors.roseSoft }]}
                        onPress={() => {
                          Alert.alert(
                            "Delete User",
                            `Permanently delete ${u.full_name}? All associated financial records will be deleted.`,
                            [
                              { text: "Cancel", style: "cancel" },
                              {
                                text: "Delete",
                                style: "destructive",
                                onPress: async () => {
                                  try {
                                    await mobileApi.adminDeleteUser(u.id);
                                    loadAll();
                                  } catch (err) {
                                    Alert.alert("Error", err instanceof ApiError ? err.message : "Delete failed");
                                  }
                                },
                              },
                            ]
                          );
                        }}
                      >
                        <Ionicons name="trash-outline" size={15} color={colors.rose} />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {tab === "records" && (
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>Database Transactions ({records.length})</Text>
                {records.map((r) => (
                  <View key={r.id} style={styles.recordRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.uName, { color: colors.text }]}>
                        {r.description || "Transaction"} (₹{r.amount.toFixed(2)})
                      </Text>
                      <Text style={[styles.uSub, { color: colors.textMuted }]}>
                        {r.date} · {r.type} · {r.category_name || "—"} · User: {r.user_name || r.user_id.slice(0, 6)}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => {
                        Alert.alert("Delete Record", "Delete this transaction record?", [
                          { text: "Cancel", style: "cancel" },
                          {
                            text: "Delete",
                            style: "destructive",
                            onPress: async () => {
                              try {
                                await mobileApi.adminDeleteTransaction(r.id);
                                loadAll();
                              } catch (err) {
                                Alert.alert("Error", "Could not delete record");
                              }
                            },
                          },
                        ]);
                      }}
                    >
                      <Ionicons name="trash-outline" size={16} color={colors.rose} />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}

            {tab === "categories" && (
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>Global Categories</Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TextInput
                    style={[styles.input, { flex: 1, backgroundColor: colors.ivory, color: colors.text, borderColor: colors.border }]}
                    placeholder="New expense category"
                    placeholderTextColor={colors.textLight}
                    value={newCatName}
                    onChangeText={setNewCatName}
                  />
                  <TouchableOpacity
                    style={styles.primarySmall}
                    onPress={async () => {
                      if (!newCatName.trim()) return;
                      await mobileApi.createSystemCategory({
                        name: newCatName.trim(),
                        type: "EXPENSE",
                        color: "#2563EB",
                      });
                      setNewCatName("");
                      loadAll();
                    }}
                  >
                    <Text style={styles.primarySmallText}>Add</Text>
                  </TouchableOpacity>
                </View>
                {categories.map((c) => (
                  <View key={c.id} style={styles.userRow}>
                    <Text style={[styles.uName, { color: colors.text }]}>
                      {c.name} ({c.type})
                    </Text>
                    <TouchableOpacity
                      onPress={async () => {
                        await mobileApi.deleteSystemCategory(c.id);
                        loadAll();
                      }}
                    >
                      <Ionicons name="trash-outline" size={16} color={colors.rose} />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}

            {tab === "broadcast" && (
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>Broadcast Announcement</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.ivory, color: colors.text, borderColor: colors.border }]}
                  placeholder="Title (e.g. Scheduled Maintenance)"
                  placeholderTextColor={colors.textLight}
                  value={annTitle}
                  onChangeText={setAnnTitle}
                />
                <TextInput
                  style={[styles.input, { height: 80, backgroundColor: colors.ivory, color: colors.text, borderColor: colors.border }]}
                  placeholder="Message content..."
                  placeholderTextColor={colors.textLight}
                  value={annMsg}
                  onChangeText={setAnnMsg}
                  multiline
                />
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={async () => {
                    if (!annTitle.trim() || !annMsg.trim()) {
                      Alert.alert("Required", "Title and message are required.");
                      return;
                    }
                    try {
                      const res = await mobileApi.createAdminAnnouncement({
                        title: annTitle.trim(),
                        message: annMsg.trim(),
                        severity: "info",
                      });
                      Alert.alert("Success", `Broadcast sent to ${res.recipients_count} users.`);
                      setAnnTitle("");
                      setAnnMsg("");
                    } catch (err) {
                      Alert.alert("Error", err instanceof ApiError ? err.message : "Failed");
                    }
                  }}
                >
                  <Text style={styles.primaryBtnText}>Send Announcement</Text>
                </TouchableOpacity>
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Tile({ label, value, colors, styles }: { label: string; value: any; colors: AppThemeColors; styles: ReturnType<typeof createStyles> }) {
  return (
    <View style={[styles.tile, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.tileLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.tileValue, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    scroll: { padding: 16, paddingBottom: 36, gap: 14 },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    backBtn: { padding: 6 },
    title: { fontSize: 18, fontWeight: "800", color: colors.text },
    sub: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
    tabRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    tabPill: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 99,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    tabPillActive: { backgroundColor: colors.brand, borderColor: colors.brand },
    tabText: { fontSize: 10, fontWeight: "700", color: colors.textMuted },
    tabTextActive: { color: "#fff" },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    tile: {
      width: "48%",
      backgroundColor: colors.surface,
      padding: 14,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
    },
    tileLabel: { fontSize: 11, fontWeight: "700", color: colors.textMuted, textTransform: "uppercase" },
    tileValue: { fontSize: 20, fontWeight: "800", color: colors.text, marginTop: 4 },
    card: {
      width: "100%",
      backgroundColor: colors.surface,
      borderRadius: 18,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 12,
    },
    cardTitle: { fontSize: 14, fontWeight: "800", color: colors.text },
    input: {
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 9,
      fontSize: 13,
    },
    userRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 8,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    recordRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 8,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    uName: { fontSize: 13, fontWeight: "700", color: colors.text },
    uSub: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
    statusBtn: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8 },
    actionIconBtn: { padding: 6, borderRadius: 8 },
    rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    cfgKey: { fontSize: 12, fontWeight: "600", color: colors.text },
    toggleBtn: { backgroundColor: colors.ivory, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
    toggleText: { fontSize: 11, fontWeight: "700", color: colors.brand },
    primaryBtn: { backgroundColor: colors.brand, borderRadius: 12, paddingVertical: 12, alignItems: "center" },
    primaryBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
    primarySmall: { backgroundColor: colors.brand, borderRadius: 12, paddingHorizontal: 14, justifyContent: "center" },
    primarySmallText: { color: "#fff", fontWeight: "700", fontSize: 12 },
    deniedBox: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 24 },
    deniedTitle: { fontSize: 16, fontWeight: "800", color: colors.text },
    backHomeBtn: { backgroundColor: colors.brand, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 10 },
    backHomeText: { color: "#fff", fontWeight: "700", fontSize: 12 },
  });
