import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ApiError, mobileApi } from "@/lib/api";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { CandidateTransaction, TransactionType } from "@/types";

const LANG_OPTIONS = [
  { code: "en", label: "EN" },
  { code: "gu", label: "ગુજ" },
  { code: "hi", label: "हिंदी" },
  { code: "auto", label: "Auto" },
] as const;

export function InlineVoiceBar({
  expectedType,
  onParsed,
}: {
  expectedType: TransactionType;
  onParsed: (candidate: CandidateTransaction, directSave: boolean) => void;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [lang, setLang] = useState<"en" | "gu" | "hi" | "auto">("en");
  const [text, setText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [directSave, setDirectSave] = useState(false);
  const [err, setErr] = useState("");

  const handleParse = async () => {
    const clean = text.trim();
    if (!clean) return;
    setParsing(true);
    setErr("");
    try {
      const res = await mobileApi.parseVoiceText({ text: clean, language: lang });
      const first = res.transactions?.[0];
      if (!first) {
        setErr("Could not detect transaction details. Try stating amount and item.");
        return;
      }
      onParsed(first, directSave);
      setText("");
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Voice parsing failed.");
    } finally {
      setParsing(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.titleRow}>
          <View style={styles.micBadge}>
            <Ionicons name="mic" size={14} color="#fff" />
          </View>
          <View>
            <Text style={styles.title}>
              Voice {expectedType === "INCOME" ? "Income" : "Expense"} Fill
            </Text>
            <Text style={styles.sub}>Tap keyboard mic · EN / ગુજરાતી / हिंदी</Text>
          </View>
        </View>
        <TouchableOpacity onPress={() => router.push("/voice-entry")}>
          <Text style={styles.link}>Multi →</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.langRow}>
        {LANG_OPTIONS.map((opt) => (
          <TouchableOpacity
            key={opt.code}
            onPress={() => setLang(opt.code)}
            style={[styles.langChip, lang === opt.code && styles.langChipActive]}
          >
            <Text style={[styles.langText, lang === opt.code && styles.langTextActive]}>
              {opt.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          value={text}
          onChangeText={setText}
          placeholder={
            expectedType === "INCOME"
              ? 'e.g. "I received 5000 rupees salary"'
              : 'e.g. "Add 500 rupees Zepto expense"'
          }
          placeholderTextColor={colors.textLight}
          returnKeyType="done"
          onSubmitEditing={handleParse}
        />
        <TouchableOpacity
          style={[styles.fillBtn, (!text.trim() || parsing) && styles.disabled]}
          disabled={!text.trim() || parsing}
          onPress={handleParse}
        >
          {parsing ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Ionicons name="sparkles" size={16} color="#fff" />
          )}
        </TouchableOpacity>
      </View>

      <View style={styles.toggleRow}>
        <Text style={styles.toggleLabel}>Direct save when clear</Text>
        <Switch
          value={directSave}
          onValueChange={setDirectSave}
          trackColor={{ false: colors.border, true: colors.brand }}
          style={{ transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }] }}
        />
      </View>

      {err ? <Text style={styles.errText}>{err}</Text> : null}
    </View>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.brandSoft,
      borderRadius: 16,
      padding: 12,
      borderWidth: 1,
      borderColor: colors.brand,
      gap: 8,
      marginBottom: 10,
    },
    topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    micBadge: {
      width: 28,
      height: 28,
      borderRadius: 9,
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
    },
    title: { fontSize: 13, fontWeight: "800", color: colors.text },
    sub: { fontSize: 10.5, color: colors.textMuted },
    link: { fontSize: 11.5, fontWeight: "700", color: colors.brand },
    langRow: { flexDirection: "row", gap: 6 },
    langChip: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 99,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    langChipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
    langText: { fontSize: 10.5, fontWeight: "700", color: colors.textMuted },
    langTextActive: { color: "#fff" },
    inputRow: { flexDirection: "row", gap: 8, alignItems: "center" },
    input: {
      flex: 1,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 11,
      paddingHorizontal: 11,
      paddingVertical: 8,
      fontSize: 13,
      color: colors.text,
    },
    fillBtn: {
      width: 38,
      height: 38,
      borderRadius: 11,
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
    },
    disabled: { opacity: 0.45 },
    toggleRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    toggleLabel: { fontSize: 11, fontWeight: "600", color: colors.textMuted },
    errText: { fontSize: 11, color: colors.rose, fontWeight: "600" },
  });
