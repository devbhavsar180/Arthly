import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Ionicons } from "@expo/vector-icons";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { payTrackApi } from "@/pay-track/api";
import { quickParseUpiQr } from "@/pay-track/upi-parser";

export default function PayTrackScannerScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [permission, requestPermission] = useCameraPermissions();
  const [torchOn, setTorchOn] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [scanError, setScanError] = useState("");
  const scanLockRef = useRef(false);
  const lastScannedRef = useRef<{ value: string; ts: number }>({ value: "", ts: 0 });
  const laserAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(laserAnim, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(laserAnim, {
          toValue: 0,
          duration: 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [laserAnim]);

  const handleBarcodeScanned = async ({ data }: { data: string }) => {
    if (scanLockRef.current || processing) return;
    const now = Date.now();
    // Prevent duplicate rapid scans of the same QR
    if (lastScannedRef.current.value === data && now - lastScannedRef.current.ts < 3500) {
      return;
    }

    const quick = quickParseUpiQr(data);
    if (!quick.isValidUpi) {
      lastScannedRef.current = { value: data, ts: now };
      setScanError(quick.error || "Invalid QR code. Please scan a valid UPI merchant QR.");
      setTimeout(() => setScanError(""), 2600);
      return;
    }

    scanLockRef.current = true;
    lastScannedRef.current = { value: data, ts: now };
    setProcessing(true);
    setScanError("");

    try {
      const parsed = await payTrackApi.parseQr(data);
      if (!parsed.is_valid_upi) {
        setScanError(parsed.warning || "Invalid UPI QR code.");
        scanLockRef.current = false;
        setProcessing(false);
        return;
      }

      router.replace({
        pathname: "/pay-track/preview",
        params: {
          merchantName: parsed.merchant_name || quick.merchantName || "Merchant",
          merchantUpiId: parsed.merchant_upi_id || quick.merchantUpiId || "",
          merchantCode: parsed.merchant_code || quick.merchantCode || "",
          amount: parsed.amount != null ? String(parsed.amount) : "",
          currency: parsed.currency || "INR",
          note: parsed.transaction_note || "",
          qrType: parsed.qr_type,
          isPersonal: parsed.is_likely_personal_vpa ? "1" : "0",
          warning: parsed.warning || "",
          suggestedCategoryId: parsed.suggested_category_id || "",
          suggestedCategoryName: parsed.suggested_category_name || "",
          categoryConfidence: String(parsed.category_confidence || 0),
          rawQr: data,
        },
      });
    } catch {
      // Fallback safely using client-side parsed UPI data if backend is briefly waking up
      router.replace({
        pathname: "/pay-track/preview",
        params: {
          merchantName: quick.merchantName || "Merchant",
          merchantUpiId: quick.merchantUpiId || "",
          merchantCode: quick.merchantCode || "",
          amount: quick.amount != null ? String(quick.amount) : "",
          currency: quick.currency || "INR",
          note: quick.note || "",
          qrType: quick.qrType,
          isPersonal: quick.merchantCode ? "0" : "1",
          warning: "",
          suggestedCategoryId: "",
          suggestedCategoryName: "",
          categoryConfidence: "0",
          rawQr: data,
        },
      });
    } finally {
      setProcessing(false);
    }
  };

  if (!permission) {
    return (
      <SafeAreaView style={[styles.safe, styles.center]}>
        <ActivityIndicator color={colors.brand} size="large" />
      </SafeAreaView>
    );
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={[styles.safe, styles.center]}>
        <View style={styles.permCard}>
          <View style={styles.permIcon}>
            <Ionicons name="camera-outline" size={34} color={colors.brand} />
          </View>
          <Text style={styles.permTitle}>Camera Permission Needed</Text>
          <Text style={styles.permSub}>
            Allow camera access to scan merchant UPI QR codes directly inside Arthly Pay &amp; Track.
          </Text>
          <TouchableOpacity
            style={styles.permBtn}
            onPress={async () => {
              const res = await requestPermission();
              if (!res.granted) {
                Alert.alert(
                  "Permission Denied",
                  "Please enable Camera permission for Arthly in Android App Settings."
                );
              }
            }}
          >
            <Text style={styles.permBtnText}>Allow Camera</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.cancelBtn} onPress={() => router.back()}>
            <Text style={styles.cancelText}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const laserTranslateY = laserAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [8, 224],
  });

  return (
    <View style={styles.camWrap}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        enableTorch={torchOn}
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={handleBarcodeScanned}
      />

      {/* Dark overlay with crisp center scan window */}
      <SafeAreaView style={styles.overlay}>
        <View style={styles.topBar}>
          <TouchableOpacity onPress={() => router.back()} style={styles.circleBtn}>
            <Ionicons name="close" size={22} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.topTitle}>Scan UPI QR</Text>
          <TouchableOpacity
            onPress={() => setTorchOn((t) => !t)}
            style={[styles.circleBtn, torchOn && { backgroundColor: "#F59E0B" }]}
          >
            <Ionicons name={torchOn ? "flash" : "flash-outline"} size={20} color="#fff" />
          </TouchableOpacity>
        </View>

        <View style={styles.frameWrap}>
          <View style={styles.scanFrame}>
            <View style={[styles.corner, styles.tl]} />
            <View style={[styles.corner, styles.tr]} />
            <View style={[styles.corner, styles.bl]} />
            <View style={[styles.corner, styles.br]} />
            <Animated.View
              style={[styles.laser, { transform: [{ translateY: laserTranslateY }] }]}
            />
          </View>
          <Text style={styles.hint}>
            {processing
              ? "Reading merchant details..."
              : "Align any Google Pay, PhonePe, Paytm, or BharatPe QR"}
          </Text>
          {scanError ? (
            <View style={styles.errBanner}>
              <Ionicons name="alert-circle" size={16} color="#FCA5A5" />
              <Text style={styles.errText}>{scanError}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.bottomBar}>
          <TouchableOpacity
            style={styles.galleryBtn}
            onPress={() => router.replace("/screenshot-import")}
          >
            <Ionicons name="image-outline" size={18} color="#fff" />
            <Text style={styles.galleryText}>Import Payment Screenshot Instead</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </View>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    center: { alignItems: "center", justifyContent: "center", padding: 20 },
    permCard: {
      width: "100%",
      backgroundColor: colors.surface,
      borderRadius: 22,
      padding: 24,
      alignItems: "center",
      gap: 10,
      borderWidth: 1,
      borderColor: colors.border,
    },
    permIcon: {
      width: 68,
      height: 68,
      borderRadius: 22,
      backgroundColor: colors.brandSoft,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 4,
    },
    permTitle: { fontSize: 18, fontWeight: "800", color: colors.text },
    permSub: { fontSize: 13, color: colors.textMuted, textAlign: "center", lineHeight: 19 },
    permBtn: {
      width: "100%",
      backgroundColor: colors.brand,
      paddingVertical: 13,
      borderRadius: 14,
      alignItems: "center",
      marginTop: 8,
    },
    permBtnText: { color: "#fff", fontSize: 14, fontWeight: "800" },
    cancelBtn: { paddingVertical: 10 },
    cancelText: { color: colors.textMuted, fontSize: 13, fontWeight: "700" },
    camWrap: { flex: 1, backgroundColor: "#000" },
    overlay: {
      flex: 1,
      justifyContent: "space-between",
      backgroundColor: "rgba(0,0,0,0.38)",
    },
    topBar: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingTop: 10,
    },
    circleBtn: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: "rgba(15,23,42,0.7)",
      alignItems: "center",
      justifyContent: "center",
    },
    topTitle: { color: "#fff", fontSize: 17, fontWeight: "800" },
    frameWrap: { alignItems: "center", gap: 18, paddingHorizontal: 20 },
    scanFrame: {
      width: 244,
      height: 244,
      borderRadius: 22,
      backgroundColor: "transparent",
      overflow: "hidden",
    },
    corner: { position: "absolute", width: 34, height: 34, borderColor: "#34D399" },
    tl: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 18 },
    tr: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 18 },
    bl: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 18 },
    br: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 18 },
    laser: {
      height: 3,
      marginHorizontal: 12,
      backgroundColor: "#34D399",
      borderRadius: 2,
      shadowColor: "#34D399",
      shadowOpacity: 0.9,
      shadowRadius: 8,
    },
    hint: { color: "#F8FAFC", fontSize: 13, fontWeight: "600", textAlign: "center" },
    errBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: "rgba(127,29,29,0.9)",
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 12,
    },
    errText: { color: "#FECACA", fontSize: 12, fontWeight: "600" },
    bottomBar: { padding: 20, alignItems: "center" },
    galleryBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: "rgba(15,23,42,0.82)",
      paddingHorizontal: 18,
      paddingVertical: 12,
      borderRadius: 99,
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.2)",
    },
    galleryText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  });
