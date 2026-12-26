import React, { useMemo } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { AppThemeColors, useTheme } from "@/lib/theme-context";

export function BrandFooter({ compact = false }: { compact?: boolean }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors, compact), [colors, compact]);

  return (
    <View style={styles.wrap}>
      <Text style={styles.copyright}>
        © {new Date().getFullYear()} Arthly. All rights reserved.
      </Text>
      <Text style={styles.createdBy}>Created by</Text>
      <View style={styles.logoBadge}>
        <Image
          source={require("../../assets/nemadi-logo.png")}
          style={styles.logoImg}
          resizeMode="contain"
        />
      </View>
    </View>
  );
}

const createStyles = (colors: AppThemeColors, compact: boolean) =>
  StyleSheet.create({
    wrap: {
      alignItems: "center",
      justifyContent: "center",
      paddingTop: compact ? 10 : 18,
      paddingBottom: compact ? 6 : 12,
      gap: 6,
    },
    copyright: {
      fontSize: 11,
      fontWeight: "600",
      color: colors.textMuted,
      textAlign: "center",
    },
    createdBy: {
      fontSize: 10,
      fontWeight: "700",
      letterSpacing: 1.2,
      textTransform: "uppercase",
      color: colors.textLight,
      marginTop: 2,
    },
    logoBadge: {
      backgroundColor: "#0B1210",
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderWidth: 1,
      borderColor: "rgba(212, 175, 55, 0.35)",
      alignItems: "center",
      justifyContent: "center",
    },
    logoImg: {
      width: compact ? 155 : 178,
      height: compact ? 46 : 52,
    },
  });
