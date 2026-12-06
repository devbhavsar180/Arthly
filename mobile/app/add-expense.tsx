import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  NativeModules,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError, mobileApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { getTodayIso, PAYMENT_MODES } from "@/lib/format";
import { Category, PaymentMode } from "@/types";

export default function AddExpenseScreen() {
  const router = useRouter();
  const { currencySymbol } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("UPI");
  const [txDate, setTxDate] = useState(getTodayIso());
  const [notes, setNotes] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [saving, setSaving] = useState(false);

  const handleVoiceFill = async () => {
    const mod = Platform.OS === "android" ? NativeModules.ArthlySpeechModule : null;
    if (!mod?.startVoiceRecognition) {
      router.push({ pathname: "/ai-assistant", params: { autoVoice: "1" } });
      return;
    }
    try {
      const res = await mod.startVoiceRecognition("gu", "Speak expense (e.g. 250 food today)");
      if (!res?.text) return;
      const parsed = await mobileApi.parseVoiceText({ text: String(res.text), language: "auto" });
      const first = parsed.transactions?.[0];
      if (first) {
        if (first.title) setTitle(first.title);
        if (first.amount) setAmount(String(first.amount));
        if (first.transaction_date) setTxDate(first.transaction_date);
        if (first.payment_mode) setPaymentMode(first.payment_mode as PaymentMode);
        const matchCat = categories.find(
          (c) => c.name.toLowerCase() === String(first.category_name || "").toLowerCase()
        );
        if (matchCat) setCategoryId(matchCat.id);
      }
    } catch (err: any) {
      if (err?.code !== "CANCELLED") {
        Alert.alert("Voice Fallback", err?.message || "Use your keyboard mic to enter expense text.");
      }
    }
  };

  useEffect(() => {
    mobileApi.listCategories("EXPENSE").then((cats) => {
      setCategories(cats);
      if (cats.length > 0) setCategoryId(cats[0].id);
    });
  }, []);

  const handleSave = async () => {
    const val = Number(amount);
    if (!title.trim()) {
      Alert.alert("Validation", "Please enter an expense title.");
      return;
    }
    if (!Number.isFinite(val) || val <= 0) {
      Alert.alert("Validation", "Please enter a valid positive amount.");
      return;
    }
    if (!categoryId) {
      Alert.alert("Validation", "Please select a category.");
      return;
    }

    setSaving(true);
    try {
      await mobileApi.createTransaction({
        transaction_type: "EXPENSE",
        title: title.trim(),
        amount: val,
        category_id: categoryId,
        payment_mode: paymentMode,
        transaction_date: txDate.trim() || getTodayIso(),
        notes: notes.trim() || null,
      });
      router.back();
    } catch (err) {
      Alert.alert("Error", err instanceof ApiError ? err.message : "Could not save expense.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.closeBtn}>
          <Ionicons name="close" size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Add Daily Expense</Text>
        <TouchableOpacity
          onPress={handleVoiceFill}
          style={[styles.closeBtn, { backgroundColor: colors.brandSoft }]}
          accessibilityLabel="Speak to fill expense"
        >
          <Ionicons name="mic-outline" size={20} color={colors.brand} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.amountBox}>
            <Text style={styles.currencySym}>{currencySymbol}</Text>
            <TextInput
              style={styles.amountInput}
              value={amount}
              onChangeText={setAmount}
              placeholder="0.00"
              placeholderTextColor={colors.textLight}
              keyboardType="decimal-pad"
            />
          </View>

          <Text style={styles.label}>Expense Title *</Text>
          <TextInput
            style={styles.input}
            value={title}
            onChangeText={setTitle}
            placeholder="e.g., Lunch, Metro, Groceries"
            placeholderTextColor={colors.textLight}
          />

          <Text style={styles.label}>Category *</Text>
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
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{cat.name}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.label}>Payment Mode *</Text>
          <View style={styles.chipWrap}>
            {PAYMENT_MODES.map((m) => (
              <TouchableOpacity
                key={m}
                onPress={() => setPaymentMode(m)}
                style={[styles.chip, paymentMode === m && styles.modeActive]}
              >
                <Text style={[styles.chipText, paymentMode === m && { color: "#FFFFFF" }]}>{m}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Expense Date (YYYY-MM-DD)</Text>
          <TextInput
            style={styles.input}
            value={txDate}
            onChangeText={setTxDate}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={colors.textLight}
          />

          <Text style={styles.label}>Notes (Optional)</Text>
          <TextInput
            style={[styles.input, { minHeight: 72, textAlignVertical: "top" }]}
            value={notes}
            onChangeText={setNotes}
            multiline
            placeholder="Optional personal note"
            placeholderTextColor={colors.textLight}
          />

          <TouchableOpacity
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={saving}
          >
            <Text style={styles.saveBtnText}>{saving ? "Saving..." : "Save Expense"}</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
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
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    closeBtn: { padding: 6 },
    headerTitle: { fontSize: 16, fontWeight: "800", color: colors.text },
    scroll: { padding: 18, paddingBottom: 36 },
    amountBox: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.surface,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 18,
      paddingHorizontal: 16,
      marginBottom: 14,
    },
    currencySym: { fontSize: 30, fontWeight: "800", color: colors.brand, marginRight: 6 },
    amountInput: { fontSize: 32, fontWeight: "800", color: colors.text, minWidth: 120 },
    label: { fontSize: 12, fontWeight: "700", color: colors.textMuted, marginTop: 14, marginBottom: 6 },
    input: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 14,
      color: colors.text,
    },
    chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    chipActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
    modeActive: { borderColor: colors.brand, backgroundColor: colors.brand },
    chipText: { fontSize: 12, fontWeight: "700", color: colors.text },
    chipTextActive: { color: colors.brand },
    dot: { width: 8, height: 8, borderRadius: 4 },
    saveBtn: {
      marginTop: 24,
      backgroundColor: colors.brand,
      borderRadius: 16,
      paddingVertical: 15,
      alignItems: "center",
    },
    saveBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
  });
