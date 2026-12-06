import React, { useMemo, useState } from "react";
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
import { Ionicons } from "@expo/vector-icons";
import { ApiError, mobileApi } from "@/lib/api";
import { PAYMENT_MODES } from "@/lib/format";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { AiTransactionDraft, Category, TransactionType } from "@/types";

export function AiConfirmationCard({
  draft,
  categories,
  currencySymbol,
  onConfirmed,
  onCancelled,
}: {
  draft: AiTransactionDraft;
  categories: Category[];
  currencySymbol: string;
  onConfirmed?: (msg: string) => void;
  onCancelled?: () => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const isDeleteDraft = draft.action_kind === "DELETE_TRANSACTION";
  const [status, setStatus] = useState<"PENDING" | "CONFIRMED" | "CANCELLED">(draft.status);
  const [txType, setTxType] = useState<TransactionType>(draft.transaction_type);
  const [title, setTitle] = useState(draft.title);
  const [amountText, setAmountText] = useState(draft.amount > 0 ? String(draft.amount) : "");
  const [categoryName, setCategoryName] = useState(draft.category_name || "Other");
  const [txDate, setTxDate] = useState(draft.transaction_date);
  const [paymentMode, setPaymentMode] = useState(draft.payment_mode || "UPI");
  const [editing, setEditing] = useState(!isDeleteDraft && draft.amount <= 0);
  const [busy, setBusy] = useState(false);

  const filteredCats = useMemo(() => {
    const matches = categories.filter((c) => c.type === txType);
    return matches.length > 0 ? matches : categories;
  }, [categories, txType]);

  const handleConfirm = async () => {
    if (isDeleteDraft) {
      setBusy(true);
      try {
        const res = await mobileApi.aiConfirmAction(draft.draft_id);
        setStatus("CONFIRMED");
        onConfirmed?.(res.message);
      } catch (err) {
        Alert.alert("Delete Failed", err instanceof ApiError ? err.message : "Could not delete transaction.");
      } finally {
        setBusy(false);
      }
      return;
    }

    const parsedAmt = parseFloat(amountText);
    if (!title.trim()) {
      Alert.alert("Required", "Please enter a title or description.");
      return;
    }
    if (isNaN(parsedAmt) || parsedAmt <= 0) {
      Alert.alert("Valid Amount Required", "Please enter an amount greater than 0.");
      setEditing(true);
      return;
    }

    setBusy(true);
    try {
      const matchedCat = filteredCats.find(
        (c) => c.name.trim().toLowerCase() === categoryName.trim().toLowerCase()
      );
      const res = await mobileApi.aiConfirmExpense({
        draft_id: draft.draft_id,
        idempotency_key: draft.idempotency_key,
        transaction_type: txType,
        title: title.trim(),
        amount: parsedAmt,
        category_id: matchedCat?.id || null,
        category_name: categoryName.trim(),
        payment_mode: paymentMode,
        transaction_date: txDate,
        notes: draft.notes,
        original_text: draft.title,
      });
      setStatus("CONFIRMED");
      setEditing(false);
      onConfirmed?.(res.message);
    } catch (err) {
      Alert.alert("Save Failed", err instanceof ApiError ? err.message : "Could not save transaction.");
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async () => {
    setBusy(true);
    try {
      const res = await mobileApi.aiUndoAction(draft.draft_id);
      setStatus("CANCELLED");
      onConfirmed?.(res.message);
    } catch (err) {
      Alert.alert("Undo Failed", err instanceof ApiError ? err.message : "Could not undo transaction.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    try {
      await mobileApi.aiCancelDraft(draft.draft_id);
      setStatus("CANCELLED");
      onCancelled?.();
    } catch {
      setStatus("CANCELLED");
    } finally {
      setBusy(false);
    }
  };

  if (status === "CONFIRMED") {
    return (
      <View style={[styles.card, { borderColor: colors.sage, backgroundColor: colors.sageSoft }]}>
        <View style={styles.rowBetween}>
          <View style={styles.rowGap}>
            <Ionicons name="checkmark-circle" size={18} color={colors.sage} />
            <Text style={[styles.statusTitle, { color: colors.sage }]}>
              {isDeleteDraft ? "Transaction Deleted" : "Transaction Saved"}
            </Text>
          </View>
          <Text style={styles.badgeText}>
            {currencySymbol}
            {amountText} · {categoryName}
          </Text>
        </View>
        <View style={styles.rowBetween}>
          <Text style={styles.savedSub}>{title} ({txDate})</Text>
          {!isDeleteDraft && (
            <TouchableOpacity onPress={handleUndo} disabled={busy} style={styles.editChip}>
              <Ionicons name="arrow-undo-outline" size={13} color={colors.brand} />
              <Text style={styles.editChipText}>Undo</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }

  if (status === "CANCELLED") {
    return (
      <View style={[styles.card, { opacity: 0.7 }]}>
        <Text style={styles.savedSub}>Cancelled / Undone: {title}</Text>
      </View>
    );
  }

  return (
    <View style={[styles.card, isDeleteDraft && { borderColor: colors.rose }]}>
      <View style={styles.rowBetween}>
        <View style={styles.rowGap}>
          <Ionicons
            name={isDeleteDraft ? "trash-outline" : txType === "INCOME" ? "arrow-down-circle" : "arrow-up-circle"}
            size={18}
            color={isDeleteDraft ? colors.rose : txType === "INCOME" ? colors.sage : colors.rose}
          />
          <Text style={styles.headerTitle}>
            {isDeleteDraft ? "Confirm Delete Transaction" : `Confirm ${txType === "INCOME" ? "Income" : "Expense"}`}
          </Text>
        </View>
        {!isDeleteDraft && (
          <TouchableOpacity onPress={() => setEditing((e) => !e)} style={styles.editChip}>
            <Ionicons name={editing ? "chevron-up" : "create-outline"} size={14} color={colors.brand} />
            <Text style={styles.editChipText}>{editing ? "Done" : "Edit"}</Text>
          </TouchableOpacity>
        )}
      </View>

      {!editing ? (
        <View style={styles.summaryBox}>
          <View style={styles.rowBetween}>
            <Text style={styles.summaryTitle}>{title}</Text>
            <Text style={[styles.summaryAmt, { color: txType === "INCOME" ? colors.sage : colors.text }]}>
              {currencySymbol}
              {amountText || "0"}
            </Text>
          </View>
          <Text style={styles.summaryMeta}>
            {categoryName} · {paymentMode} · {txDate}
          </Text>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <View style={styles.typeRow}>
            {(["EXPENSE", "INCOME"] as TransactionType[]).map((t) => (
              <TouchableOpacity
                key={t}
                onPress={() => setTxType(t)}
                style={[styles.typeBtn, txType === t && styles.typeBtnActive]}
              >
                <Text style={[styles.typeBtnText, txType === t && { color: "#fff" }]}>{t}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.fieldLabel}>Description</Text>
          <TextInput
            style={styles.input}
            value={title}
            onChangeText={setTitle}
            placeholder="Title"
            placeholderTextColor={colors.textLight}
          />

          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Amount ({currencySymbol})</Text>
              <TextInput
                style={styles.input}
                value={amountText}
                onChangeText={setAmountText}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={colors.textLight}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Date</Text>
              <TextInput
                style={styles.input}
                value={txDate}
                onChangeText={setTxDate}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.textLight}
              />
            </View>
          </View>

          <Text style={styles.fieldLabel}>Category (AI improves from your selection)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {filteredCats.map((c) => {
              const active = c.name.toLowerCase() === categoryName.toLowerCase();
              return (
                <TouchableOpacity
                  key={c.id}
                  onPress={() => setCategoryName(c.name)}
                  style={[styles.catPill, active && styles.catPillActive]}
                >
                  <Text style={[styles.catPillText, active && { color: "#fff" }]}>{c.name}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <Text style={styles.fieldLabel}>Payment Method</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {PAYMENT_MODES.map((m) => {
              const active = m === paymentMode;
              return (
                <TouchableOpacity
                  key={m}
                  onPress={() => setPaymentMode(m)}
                  style={[styles.catPill, active && styles.catPillActive]}
                >
                  <Text style={[styles.catPillText, active && { color: "#fff" }]}>{m}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {draft.ambiguities && draft.ambiguities.length > 0 && (
        <Text style={styles.warnText}>{draft.ambiguities[0]}</Text>
      )}

      <View style={styles.actionsRow}>
        <TouchableOpacity style={styles.cancelBtn} onPress={handleCancel} disabled={busy}>
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.confirmBtn, isDeleteDraft && { backgroundColor: colors.rose }]}
          onPress={handleConfirm}
          disabled={busy}
        >
          {busy ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <>
              <Ionicons name={isDeleteDraft ? "trash" : "checkmark"} size={16} color="#fff" />
              <Text style={styles.confirmText}>
                {isDeleteDraft ? "Confirm Delete" : "Confirm & Save"}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    card: {
      marginTop: 8,
      backgroundColor: colors.ivory,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 12,
      gap: 10,
    },
    rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    rowGap: { flexDirection: "row", alignItems: "center", gap: 6 },
    headerTitle: { fontSize: 13, fontWeight: "800", color: colors.text },
    statusTitle: { fontSize: 13, fontWeight: "800" },
    badgeText: { fontSize: 12, fontWeight: "700", color: colors.text },
    savedSub: { fontSize: 12, color: colors.textMuted },
    editChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      backgroundColor: colors.brandSoft,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 8,
    },
    editChipText: { fontSize: 11, fontWeight: "700", color: colors.brand },
    summaryBox: { gap: 4 },
    summaryTitle: { fontSize: 14, fontWeight: "700", color: colors.text, flex: 1 },
    summaryAmt: { fontSize: 16, fontWeight: "800" },
    summaryMeta: { fontSize: 11, color: colors.textMuted, fontWeight: "500" },
    typeRow: { flexDirection: "row", gap: 8 },
    typeBtn: {
      flex: 1,
      paddingVertical: 7,
      borderRadius: 8,
      alignItems: "center",
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    typeBtnActive: { backgroundColor: colors.brand, borderColor: colors.brand },
    typeBtnText: { fontSize: 11, fontWeight: "700", color: colors.textMuted },
    fieldLabel: { fontSize: 11, fontWeight: "600", color: colors.textMuted },
    input: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 7,
      fontSize: 13,
      color: colors.text,
    },
    catPill: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 99,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    catPillActive: { backgroundColor: colors.brand, borderColor: colors.brand },
    catPillText: { fontSize: 11, fontWeight: "600", color: colors.textMuted },
    warnText: { fontSize: 11, color: colors.amber, fontWeight: "600" },
    actionsRow: { flexDirection: "row", gap: 8 },
    cancelBtn: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 10,
      backgroundColor: colors.surfaceAlt,
      alignItems: "center",
      justifyContent: "center",
    },
    cancelText: { fontSize: 12, fontWeight: "700", color: colors.textMuted },
    confirmBtn: {
      flex: 1,
      flexDirection: "row",
      gap: 6,
      paddingVertical: 9,
      borderRadius: 10,
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
    },
    confirmText: { fontSize: 12, fontWeight: "700", color: "#fff" },
  });
