import React, { useState } from "react";
import {
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Modal,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { AppThemeColors, useTheme } from "@/lib/theme-context";

export interface PasswordRules {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  isValid: boolean;
}

export function evaluatePassword(password: string): PasswordRules {
  const minLength = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[@#$%^&*!_~`+=()[\]{}|\\:;"'<>,.?/-]/.test(password);
  const isValid = minLength && hasUpper && hasLower && hasNumber && hasSpecial;
  return { minLength, hasUpper, hasLower, hasNumber, hasSpecial, isValid };
}

interface Props {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  colors?: AppThemeColors;
}

export function PasswordInputWithRules({
  label = "Password",
  value,
  onChangeText,
  placeholder = "Enter Password",
  colors: propColors,
}: Props) {
  const { colors: themeColors } = useTheme();
  const colors = propColors || themeColors;
  const [showPassword, setShowPassword] = useState(false);
  const [infoModalVisible, setInfoModalVisible] = useState(false);
  const rules = evaluatePassword(value);

  const checklist = [
    { label: "Minimum 8 characters", met: rules.minLength },
    { label: "One uppercase letter (A-Z)", met: rules.hasUpper },
    { label: "One lowercase letter (a-z)", met: rules.hasLower },
    { label: "One number (0-9)", met: rules.hasNumber },
    { label: "One special character (@, #, $, %, etc.)", met: rules.hasSpecial },
  ];

  return (
    <View style={styles.container}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
        <TouchableOpacity
          onPress={() => setInfoModalVisible(true)}
          style={styles.infoBtn}
          accessibilityLabel="Password requirements info"
        >
          <Ionicons name="information-circle-outline" size={18} color={colors.brand} />
        </TouchableOpacity>
      </View>

      <View style={[styles.inputWrapper, { backgroundColor: colors.ivory, borderColor: colors.border }]}>
        <TextInput
          style={[styles.input, { color: colors.text }]}
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={!showPassword}
          placeholder={placeholder}
          placeholderTextColor={colors.textLight}
        />
        <TouchableOpacity
          onPress={() => setShowPassword((p) => !p)}
          style={styles.eyeBtn}
          accessibilityLabel={showPassword ? "Hide password" : "Show password"}
        >
          <Ionicons
            name={showPassword ? "eye-off-outline" : "eye-outline"}
            size={20}
            color={colors.textMuted}
          />
        </TouchableOpacity>
      </View>

      {/* Dynamic checklist below password while typing */}
      {value.length > 0 && (
        <View style={[styles.checklistCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.statusRow}>
            <Text style={[styles.checklistTitle, { color: colors.textMuted }]}>Security Requirements</Text>
            <Text
              style={[
                styles.statusText,
                { color: rules.isValid ? colors.sage : colors.amber },
              ]}
            >
              {rules.isValid ? "✓ Strong Password" : "Incomplete"}
            </Text>
          </View>
          {checklist.map((item, idx) => (
            <View key={idx} style={styles.ruleItem}>
              <Ionicons
                name={item.met ? "checkmark-circle" : "ellipse-outline"}
                size={14}
                color={item.met ? colors.sage : colors.textLight}
              />
              <Text
                style={[
                  styles.ruleText,
                  { color: item.met ? colors.text : colors.textMuted },
                ]}
              >
                {item.label}
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Information Modal */}
      <Modal
        visible={infoModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setInfoModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <View style={styles.modalHeader}>
              <Ionicons name="shield-checkmark" size={24} color={colors.brand} />
              <Text style={[styles.modalTitle, { color: colors.text }]}>Password Security</Text>
            </View>
            <Text style={[styles.modalSubtitle, { color: colors.textMuted }]}>
              To protect your financial data, your password must meet all 5 requirements:
            </Text>
            {checklist.map((item, idx) => (
              <View key={idx} style={styles.modalItem}>
                <Ionicons
                  name={item.met ? "checkmark-circle" : "alert-circle-outline"}
                  size={16}
                  color={item.met ? colors.sage : colors.amber}
                />
                <Text
                  style={[
                    styles.modalItemText,
                    { color: item.met ? colors.sage : colors.text },
                  ]}
                >
                  {item.label}
                </Text>
              </View>
            ))}
            <TouchableOpacity
              style={[styles.modalCloseBtn, { backgroundColor: colors.brand }]}
              onPress={() => setInfoModalVisible(false)}
            >
              <Text style={styles.modalCloseText}>Got it</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: 12 },
  labelRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  label: { fontSize: 13, fontWeight: "700" },
  infoBtn: { padding: 2 },
  inputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  input: { flex: 1, paddingVertical: 11, fontSize: 14 },
  eyeBtn: { padding: 4 },
  checklistCard: {
    marginTop: 8,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  statusRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 4 },
  checklistTitle: { fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5 },
  statusText: { fontSize: 11, fontWeight: "700" },
  ruleItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  ruleText: { fontSize: 12 },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 20,
    padding: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  modalHeader: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 },
  modalTitle: { fontSize: 18, fontWeight: "800" },
  modalSubtitle: { fontSize: 13, marginBottom: 14, lineHeight: 18 },
  modalItem: { flexDirection: "row", alignItems: "center", gap: 8, marginVertical: 3 },
  modalItemText: { fontSize: 13, fontWeight: "500" },
  modalCloseBtn: {
    marginTop: 16,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  modalCloseText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
});
