import React, { useMemo } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { AppThemeColors, useTheme } from "@/lib/theme-context";

export function BrandFooter({ compact = false }: { compact?: boolean }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors, compact), [colors, compact]);

  return (
    <View style={styles.wrap}>
      <View style={styles.divider} />
      <View style={styles.row}>
        <Text style={styles.createdBy}>Created by</Text>
        <View style={styles.logoPill}>
          <Image
            source={require("../../assets/nemadi-logo.png")}
            style={styles.logoImg}
            resizeMode="contain"
          />
        </View>
      </View>
      <Text style={styles.copyright}>
        © {new Date().getFullYear()} Arthly. All rights reserved.
      </Text>
    </View>
  );
}

const createStyles = (colors: AppThemeColors, compact: boolean) =>
  StyleSheet.create({
    wrap: {
      alignItems: "center",
      justifyContent: "center",
      paddingTop: compact ? 8 : 12,
      paddingBottom: 4,
      gap: 6,
    },
    divider: {
      width: 48,
      height: 1,
      backgroundColor: colors.border,
      marginBottom: 4,
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    createdBy: {
      fontSize: 10.5,
      fontWeight: "600",
      letterSpacing: 0.4,
      color: colors.textMuted,
    },
    logoPill: {
      backgroundColor: "#0E1614",
      borderRadius: 9,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderWidth: 1,
      borderColor: "rgba(212, 175, 55, 0.35)",
      alignItems: "center",
      justifyContent: "center",
    },
    logoImg: {
      width: 84,
      height: 30,
    },
    copyright: {
      fontSize: 10,
      fontWeight: "500",
      color: colors.textLight,
      textAlign: "center",
    },
  });
