import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { mobileApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatCurrency, getTodayIso } from "@/lib/format";
import { sendInstantLocalNotification } from "@/lib/notifications";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { payTrackApi } from "@/pay-track/api";
import { Category } from "@/types";

export default function PayTrackCategorizeScreen() {
  const router = useRouter();
  const { currencySymbol, currencyCode } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const params = useLocalSearchParams<{
    upiTxId?: string;
    merchantName?: string;
    merchantUpiId?: string;
    amount?: string;
    categoryId?: string;
    categoryName?: string;
    confidence?: string;
    paymentMethod?: string;
    txnRef?: string;
    verificationStatus?: string;
  }>();

  const [merchantName, setMerchantName] = useState(params.merchantName || "Merchant");
  const [amount, setAmount] = useState(params.amount || "");
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState(params.categoryId || "");
  const [learnMapping, setLearnMapping] = useState(true);
  const [saving, setSaving] = useState(false);

  const confidencePct = Math.round(Math.min(1, Number(params.confidence || 0)) * 100);

  useEffect(() => {
    mobileApi
      .listCategories("EXPENSE")
      .then((list) => {
        setCategories(list);
        if (!categoryId && list.length > 0) {
          const match = list.find(
            (c) => c.name.toLowerCase() === (params.categoryName || "").toLowerCase()
          );
          setCategoryId((match || list[0]).id);
        }
      })
      .catch(() => {});
  }, [categoryId, params.categoryName]);

  const handleConfirm = async () => {
    const amt = Number(amount);
    if (!params.upiTxId) {
      Alert.alert("Missing Transaction", "UPI transaction ID is missing.");
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      Alert.alert("Invalid Amount", "Enter a valid positive amount.");
      return;
    }
    if (!categoryId) {
      Alert.alert("Select Category", "Please choose an expense category.");
      return;
    }

    setSaving(true);
    try {
      const saved = await payTrackApi.confirmExpense({
        upi_transaction_id: params.upiTxId,
        merchant_name: merchantName.trim() || "UPI Payment",
        amount: amt,
        category_id: categoryId,
        transaction_date: getTodayIso(),
        payment_method: params.paymentMethod || "UPI",
        transaction_reference: params.txnRef || null,
        learn_mapping: learnMapping,
      });

      sendInstantLocalNotification(
        "Expense Tracked (Pay & Track)",
        `${saved.expense_title} — ${formatCurrency(saved.amount, currencySymbol, currencyCode)} (${saved.category_name}).`,
        "/notifications"
      ).catch(() => {});

      Alert.alert(
        saved.already_saved ? "Already Saved" : "Expense Saved!",
        `${saved.expense_title} (${formatCurrency(
          saved.amount,
          currencySymbol,
          currencyCode
        )}) saved to ${saved.category_name}. Dashboard & reports are updated.`,
        [{ text: "Done", onPress: () => router.replace("/pay-track") }]
      );
    } catch (err: any) {
      Alert.alert("Could Not Save", err?.message || "Please retry.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Categorize Expense</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.card}>
          <Text style={styles.label}>Merchant Name</Text>
          <TextInput
            style={styles.input}
            value={merchantName}
            onChangeText={setMerchantName}
            placeholderTextColor={colors.textLight}
          />

          <Text style={styles.label}>Amount ({currencySymbol})</Text>
          <TextInput
            style={styles.input}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholderTextColor={colors.textLight}
          />

          <View style={styles.confBox}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={styles.confLabel}>Detection Confidence</Text>
              <Text
                style={[
                  styles.confVal,
                  { color: confidencePct >= 70 ? colors.sage : colors.amber },
                ]}
              >
                {confidencePct}%
              </Text>
            </View>
            <View style={styles.track}>
              <View
                style={[
                  styles.fill,
                  {
                    width: `${Math.max(5, confidencePct)}%`,
                    backgroundColor: confidencePct >= 70 ? colors.sage : colors.amber,
                  },
                ]}
              />
            </View>
            <Text style={styles.confSub}>
              Verification: {params.verificationStatus || "UNVERIFIED_CALLBACK"}
            </Text>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>Choose Category</Text>
          <View style={styles.chipWrap}>
            {categories.map((cat) => {
              const active = categoryId === cat.id;
              return (
                <TouchableOpacity
                  key={cat.id}
                  onPress={() => setCategoryId(cat.id)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <View style={[styles.dot, { backgroundColor: cat.color }]} />
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {cat.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.learnRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.learnTitle}>Remember for this merchant</Text>
              <Text style={styles.learnSub}>
                Auto-select this category next time you pay this UPI ID (stored locally &amp; privately)
              </Text>
            </View>
            <Switch
              value={learnMapping}
              onValueChange={setLearnMapping}
              trackColor={{ false: colors.border, true: colors.sage }}
            />
          </View>
        </View>

        <TouchableOpacity
          style={[styles.saveBtn, saving && { opacity: 0.6 }]}
          disabled={saving}
          onPress={handleConfirm}
        >
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="checkmark-circle-outline" size={18} color="#fff" />
              <Text style={styles.saveBtnText}>Confirm &amp; Save Expense</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    topBar: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    iconBtn: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    topTitle: { fontSize: 16, fontWeight: "800", color: colors.text },
    scroll: { padding: 16, paddingBottom: 40, gap: 12 },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      gap: 10,
    },
    label: { fontSize: 12, fontWeight: "700", color: colors.textMuted },
    input: {
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
      color: colors.text,
    },
    confBox: {
      backgroundColor: colors.ivory,
      borderRadius: 12,
      padding: 10,
      gap: 5,
    },
    confLabel: { fontSize: 11, fontWeight: "700", color: colors.textMuted },
    confVal: { fontSize: 11, fontWeight: "800" },
    track: { height: 6, borderRadius: 4, backgroundColor: colors.surfaceAlt, overflow: "hidden" },
    fill: { height: "100%", borderRadius: 4 },
    confSub: { fontSize: 10, color: colors.textLight },
    chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: 99,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
    },
    chipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
    dot: { width: 8, height: 8, borderRadius: 4 },
    chipText: { fontSize: 12, fontWeight: "600", color: colors.text },
    chipTextActive: { color: "#fff", fontWeight: "700" },
    learnRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      marginTop: 6,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    learnTitle: { fontSize: 12, fontWeight: "700", color: colors.text },
    learnSub: { fontSize: 10, color: colors.textMuted, marginTop: 2 },
    saveBtn: {
      backgroundColor: colors.sage,
      borderRadius: 14,
      paddingVertical: 14,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    saveBtnText: { color: "#fff", fontSize: 15, fontWeight: "800" },
  });
