import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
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
import { InlineVoiceBar } from "@/components/voice/InlineVoiceBar";
import { ApiError, mobileApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { getTodayIso } from "@/lib/format";
import { CandidateTransaction, Category } from "@/types";

export default function AddIncomeScreen() {
  const router = useRouter();
  const { currencySymbol } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [receivedDate, setReceivedDate] = useState(getTodayIso());
  const [notes, setNotes] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    mobileApi.listCategories("INCOME").then((cats) => {
      setCategories(cats);
      if (cats.length > 0) setCategoryId(cats[0].id);
    });
  }, []);

  const handleVoiceParsed = async (cand: CandidateTransaction, directSave: boolean) => {
    const nextTitle = cand.title || "";
    const nextAmt = cand.amount != null ? String(cand.amount) : "";
    const nextDate = cand.transaction_date || getTodayIso();
    const matchedCat =
      categories.find((c) => c.name.toLowerCase() === cand.category_name.toLowerCase()) ||
      categories.find((c) => c.name.toLowerCase().includes("salary")) ||
      categories[0];

    setTitle(nextTitle);
    setAmount(nextAmt);
    setReceivedDate(nextDate);
    if (matchedCat) setCategoryId(matchedCat.id);
    if (cand.notes) setNotes(cand.notes);

    if (
      directSave &&
      nextTitle &&
      cand.amount != null &&
      cand.amount > 0 &&
      matchedCat &&
      !cand.requires_attention
    ) {
      setSaving(true);
      try {
        await mobileApi.createTransaction({
          transaction_type: "INCOME",
          title: nextTitle,
          amount: Number(cand.amount),
          category_id: matchedCat.id,
          payment_mode: null,
          transaction_date: nextDate,
          notes: cand.notes || null,
        });
        Alert.alert("Saved", `Recorded "${nextTitle}" (${currencySymbol}${cand.amount}).`, [
          { text: "OK", onPress: () => router.back() },
        ]);
      } catch (err) {
        Alert.alert("Error", err instanceof ApiError ? err.message : "Could not save income.");
      } finally {
        setSaving(false);
      }
    }
  };

  const handleSave = async () => {
    const val = Number(amount);
    if (!title.trim()) {
      Alert.alert("Validation", "Please enter an income title.");
      return;
    }
    if (!Number.isFinite(val) || val <= 0) {
      Alert.alert("Validation", "Please enter a valid positive amount.");
      return;
    }
    if (!categoryId) {
      Alert.alert("Validation", "Please select an income category.");
      return;
    }

    setSaving(true);
    try {
      await mobileApi.createTransaction({
        transaction_type: "INCOME",
        title: title.trim(),
        amount: val,
        category_id: categoryId,
        payment_mode: null,
        transaction_date: receivedDate.trim() || getTodayIso(),
        notes: notes.trim() || null,
      });
      router.back();
    } catch (err) {
      Alert.alert("Error", err instanceof ApiError ? err.message : "Could not save income.");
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
        <Text style={styles.headerTitle}>Add Income</Text>
        <View style={{ width: 34 }} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <InlineVoiceBar expectedType="INCOME" onParsed={handleVoiceParsed} />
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

          <Text style={styles.label}>Income Title *</Text>
          <TextInput
            style={styles.input}
            value={title}
            onChangeText={setTitle}
            placeholder="e.g., Monthly Salary, Freelance Project"
            placeholderTextColor={colors.textLight}
          />

          <Text style={styles.label}>Income Category *</Text>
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

          <Text style={styles.label}>Received Date (YYYY-MM-DD)</Text>
          <TextInput
            style={styles.input}
            value={receivedDate}
            onChangeText={setReceivedDate}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={colors.textLight}
          />

          <Text style={styles.label}>Notes (Optional)</Text>
          <TextInput
            style={[styles.input, { minHeight: 72, textAlignVertical: "top" }]}
            value={notes}
            onChangeText={setNotes}
            multiline
            placeholder="Optional notes"
            placeholderTextColor={colors.textLight}
          />

          <TouchableOpacity
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={saving}
          >
            <Text style={styles.saveBtnText}>{saving ? "Saving..." : "Save Income"}</Text>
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
    currencySym: { fontSize: 30, fontWeight: "800", color: colors.sage, marginRight: 6 },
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
    chipActive: { borderColor: colors.sage, backgroundColor: colors.sageSoft },
    chipText: { fontSize: 12, fontWeight: "700", color: colors.text },
    chipTextActive: { color: colors.sage },
    dot: { width: 8, height: 8, borderRadius: 4 },
    saveBtn: {
      marginTop: 24,
      backgroundColor: colors.sage,
      borderRadius: 16,
      paddingVertical: 15,
      alignItems: "center",
    },
    saveBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
  });
