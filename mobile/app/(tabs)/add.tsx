import React from "react";
import { View } from "react-native";
import { useTheme } from "@/lib/theme-context";

// Placeholder tab screen; the center + tab button opens QuickAddModal directly.
export default function AddPlaceholderScreen() {
  const { colors } = useTheme();
  return <View style={{ flex: 1, backgroundColor: colors.ivory }} />;
}
