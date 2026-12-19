import React, { useEffect, useRef } from "react";
import { Stack, useRouter, useSegments } from "expo-router";
import {
  ActivityIndicator,
  DeviceEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { getAccessToken, getApiBaseUrl, mobileApi } from "@/lib/api";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { ThemeProvider, useTheme } from "@/lib/theme-context";
import { COLORS } from "@/lib/format";

const { ShareIntentModule, ArthlyNotificationModule } = NativeModules;

function mapNotificationRoute(route: string): string {
  const clean = (route || "").trim();
  if (clean === "/savings" || clean === "/(tabs)/savings") return "/(tabs)/savings";
  if (clean === "/transactions" || clean === "/(tabs)/transactions") return "/(tabs)/transactions";
  if (clean === "/reports" || clean === "/(tabs)/reports") return "/(tabs)/reports";
  if (clean === "/budgets") return "/budgets";
  if (clean === "/ai-assistant") return "/ai-assistant";
  if (clean === "/dashboard" || clean === "/") return "/(tabs)";
  return "/notifications";
}

function RootNavigator() {
  const { user, loading } = useAuth();
  const { theme, colors } = useTheme();
  const segments = useSegments();
  const router = useRouter();
  const pendingShareUri = useRef<string | null>(null);
  const pendingNotifRoute = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== "android" || !ArthlyNotificationModule) return;

    ArthlyNotificationModule.getInitialNotificationRoute?.()
      .then((route: string | null) => {
        if (route) {
          if (user) {
            router.push(mapNotificationRoute(route) as any);
          } else {
            pendingNotifRoute.current = route;
          }
        }
      })
      .catch(() => {});

    const tapSub = DeviceEventEmitter.addListener("ArthlyNotificationTap", (route: string) => {
      if (!route) return;
      if (user) {
        router.push(mapNotificationRoute(route) as any);
      } else {
        pendingNotifRoute.current = route;
      }
    });

    return () => tapSub.remove();
  }, [user, router]);

  useEffect(() => {
    if (Platform.OS !== "android" || !user) return;
    (async () => {
      try {
        if (Number(Platform.Version) >= 33) {
          await PermissionsAndroid.request("android.permission.POST_NOTIFICATIONS" as any);
        }
        const [apiUrl, token, prefs] = await Promise.all([
          getApiBaseUrl(),
          getAccessToken(),
          mobileApi.getNotificationPreferences().catch(() => null),
        ]);
        const pushOn = prefs ? Boolean(prefs.push_enabled) : true;
        if (token && ArthlyNotificationModule?.configureBackgroundSync) {
          ArthlyNotificationModule.configureBackgroundSync(apiUrl, token, 20, 0, pushOn);
          if (pushOn) {
            mobileApi.checkSmartReminders().catch(() => {});
          }
        }
      } catch {}
    })();
  }, [user]);

  useEffect(() => {
    if (Platform.OS !== "android" || !ShareIntentModule) return;

    ShareIntentModule.getInitialSharedImage?.()
      .then((uri: string | null) => {
        if (uri) {
          pendingShareUri.current = uri;
          if (user) {
            pendingShareUri.current = null;
            router.push({
              pathname: "/screenshot-import",
              params: { sharedUri: uri },
            });
          }
        }
      })
      .catch(() => { });

    const sub = DeviceEventEmitter.addListener("ArthlySharedImage", (uri: string) => {
      if (!uri) return;
      if (user) {
        router.push({
          pathname: "/screenshot-import",
          params: { sharedUri: uri },
        });
      } else {
        pendingShareUri.current = uri;
      }
    });

    return () => sub.remove();
  }, [user, router]);

  useEffect(() => {
    if (loading) return;
    const inAuthGroup = segments[0] === "(auth)";
    if (!user && !inAuthGroup) {
      router.replace("/(auth)/login");
    } else if (user && inAuthGroup) {
      router.replace("/(tabs)");
    } else if (user && pendingShareUri.current) {
      const uri = pendingShareUri.current;
      pendingShareUri.current = null;
      router.push({
        pathname: "/screenshot-import",
        params: { sharedUri: uri },
      });
    } else if (user && pendingNotifRoute.current) {
      const rt = pendingNotifRoute.current;
      pendingNotifRoute.current = null;
      router.push(mapNotificationRoute(rt) as any);
    }
  }, [user, loading, segments, router]);

  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.ivory,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <ActivityIndicator size="large" color={colors.brand} />
      </View>
    );
  }

  return (
    <>
      <StatusBar
        style={theme === "dark" ? "light" : "dark"}
        backgroundColor={colors.ivory}
      />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.ivory },
        }}
      >
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="add-expense" options={{ presentation: "modal" }} />
        <Stack.Screen name="add-income" options={{ presentation: "modal" }} />
        <Stack.Screen name="edit-transaction" options={{ presentation: "modal" }} />
        <Stack.Screen name="voice-entry" options={{ presentation: "modal" }} />
        <Stack.Screen name="reconciliation" options={{ presentation: "modal" }} />
        <Stack.Screen name="screenshot-import" options={{ presentation: "modal" }} />
        <Stack.Screen name="ai-assistant" />
        <Stack.Screen name="budgets" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="admin" />
        <Stack.Screen name="ai-assistant" options={{ presentation: "modal" }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </ThemeProvider>
  );
}
