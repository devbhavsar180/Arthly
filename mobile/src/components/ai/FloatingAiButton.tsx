import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { mobileApi } from "@/lib/api";
import { AppThemeColors, useTheme } from "@/lib/theme-context";

export function FloatingAiButton() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const pulse = useRef(new Animated.Value(1)).current;
  const [tip, setTip] = useState<string | null>("Ask Arthly AI");
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1.09,
          duration: 1350,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1350,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  useEffect(() => {
    mobileApi
      .aiInsights()
      .then((res) => {
        const highlight = res.insights?.[0];
        if (highlight) {
          setTip(highlight.title);
        }
      })
      .catch(() => {});
  }, []);

  return (
    <View style={styles.wrap} pointerEvents="box-none">
      {!dismissed && tip && (
        <View style={styles.pillRow}>
          <TouchableOpacity
            onPress={() => router.push("/ai-assistant")}
            activeOpacity={0.85}
            style={styles.tipPill}
          >
            <Ionicons name="sparkles" size={12} color={colors.brand} />
            <Text style={styles.tipText} numberOfLines={1}>
              {tip}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setDismissed(true)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.closeTip}
          >
            <Ionicons name="close" size={12} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      )}

      <View style={styles.fabStack}>
        <TouchableOpacity
          onPress={() => router.push({ pathname: "/ai-assistant", params: { autoVoice: "1" } })}
          activeOpacity={0.86}
          accessibilityLabel="Quick Voice AI Command"
          style={styles.voiceMiniBtn}
        >
          <Ionicons name="mic" size={18} color={colors.brand} />
        </TouchableOpacity>

        <View style={styles.fabOuter}>
          <Animated.View style={[styles.glowRing, { transform: [{ scale: pulse }] }]} />
          <TouchableOpacity
            onPress={() => router.push("/ai-assistant")}
            activeOpacity={0.88}
            accessibilityLabel="Open Arthly AI Finance Assistant"
            style={styles.fab}
          >
            <Ionicons name="sparkles" size={23} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    wrap: {
      position: "absolute",
      right: 16,
      bottom: Platform.OS === "ios" ? 96 : 82,
      alignItems: "flex-end",
      gap: 8,
      zIndex: 50,
    },
    pillRow: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: colors.surface,
      borderRadius: 99,
      borderWidth: 1,
      borderColor: colors.border,
      paddingLeft: 10,
      paddingRight: 6,
      paddingVertical: 5,
      gap: 6,
      maxWidth: 220,
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.16,
      shadowRadius: 8,
      elevation: 6,
    },
    tipPill: { flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 1 },
    tipText: { fontSize: 11, fontWeight: "700", color: colors.text, flexShrink: 1 },
    closeTip: { padding: 2 },
    fabStack: {
      alignItems: "center",
      gap: 8,
    },
    voiceMiniBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.18,
      shadowRadius: 6,
      elevation: 6,
    },
    fabOuter: {
      width: 56,
      height: 56,
      alignItems: "center",
      justifyContent: "center",
    },
    glowRing: {
      position: "absolute",
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.brand,
      opacity: 0.24,
    },
    fab: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
      shadowColor: colors.brand,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.4,
      shadowRadius: 10,
      elevation: 9,
      borderWidth: 1.5,
      borderColor: "rgba(255,255,255,0.28)",
    },
  });
