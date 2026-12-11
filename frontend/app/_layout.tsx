import React, { useEffect } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Stack, usePathname, useRouter } from "expo-router";
import { useFonts } from "expo-font";
import * as Linking from "expo-linking";
import * as Notifications from "expo-notifications";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ActivityIndicator, LogBox, Platform, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { AuthProvider, useAuth } from "@/src/auth";
import { ErrorBoundary } from "@/src/components/error-boundary";
import { I18nProvider, useI18n } from "@/src/i18n";
import { queryClient } from "@/src/query-client";
import { useTheme } from "@/src/theme";
import { DialogProvider, useDialog } from "@/src/ui";

LogBox.ignoreAllLogs(true);

// Push: foreground handler and Android channel must exist before any push arrives.
if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}
if (Platform.OS === "android") {
  // eslint-disable-next-line import/namespace
  Notifications.setNotificationChannelAsync("default", { name: "Default", importance: Notifications.AndroidImportance.MAX, sound: "default" }).catch(() => {}); // rejects in Expo Go, works in a build
}

function usePushHandlers() {
  const router = useRouter();
  const dialog = useDialog();
  const { t } = useI18n();
  useEffect(() => {
    if (Platform.OS === "web") return;
    const open = (response: Notifications.NotificationResponse | null) => {
      const data: any = response?.notification.request.content.data || {};
      const url = data.deeplink || data.action_url;
      if (!url) return;
      if (String(url).startsWith("http")) Linking.openURL(url);
      else router.push(url);
    };
    const tapSub = Notifications.addNotificationResponseReceivedListener(open);
    Notifications.getLastNotificationResponseAsync().then(open).catch(() => {});
    (async () => {
      const { status, canAskAgain } = await Notifications.getPermissionsAsync();
      if (status !== "denied" || canAskAgain) return;
      const lastNudge = await AsyncStorage.getItem("pushNudgeAt");
      if (lastNudge && Date.now() - Number(lastNudge) <= 7 * 24 * 60 * 60 * 1000) return;
      const go = await dialog.confirm(t("push_off_title"), t("push_off_body"), { ok: t("open_settings"), cancel: t("not_now") });
      await AsyncStorage.setItem("pushNudgeAt", String(Date.now()));
      if (go) Linking.openSettings();
    })().catch(() => {});
    return () => tapSub.remove();
  }, [router, dialog, t]);
}

function useClearAdsOffHome() {
  const pathname = usePathname();
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    if (pathname === "/" || pathname === "/index") return;
    const clear = () => {
      document
        .querySelectorAll(
          ".google-auto-placed, ins.adsbygoogle, iframe[id^='google_ads_iframe'], iframe[id^='aswift_'], iframe[src*='doubleclick.net'], iframe[src*='googlesyndication.com']",
        )
        .forEach((node) => node.remove());
    };
    clear();
    const timer = window.setInterval(clear, 1000);
    return () => window.clearInterval(timer);
  }, [pathname]);
}

function Nav() {
  const { user, loading } = useAuth();
  const { ready } = useI18n();
  const { colors } = useTheme();
  usePushHandlers();
  useClearAdsOffHome();
  if (loading || !ready) {
    return (
      <View style={[styles.root, styles.center, { backgroundColor: colors.surface }]}>
        <ActivityIndicator size="large" color={colors.brandPrimary} />
      </View>
    );
  }
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="legal" />
      <Stack.Protected guard={!user}>
        <Stack.Screen name="welcome" />
        <Stack.Screen name="login" />
        <Stack.Screen name="forgot" />
        <Stack.Screen name="child-login" />
        <Stack.Screen name="register" />
      </Stack.Protected>
      <Stack.Protected guard={!!user}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="profile" />
        <Stack.Screen name="children" />
        <Stack.Screen name="family" />
        <Stack.Screen name="vans" />
        <Stack.Screen name="van/[id]" />
        <Stack.Screen name="services" />
        <Stack.Screen name="group" />
        <Stack.Screen name="chat" />
        <Stack.Screen name="member" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    PlusJakartaSans: require("../assets/fonts/PlusJakartaSans.ttf"),
    NotoNastaliqUrdu: require("../assets/fonts/NotoNastaliqUrdu.ttf"),
    MaterialDesignIcons: require("@react-native-vector-icons/material-design-icons/fonts/MaterialDesignIcons.ttf"),
  });
  if (!loaded && !error) return null;
  return (
    <GestureHandlerRootView style={styles.root}>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <KeyboardProvider>
            <I18nProvider>
              <DialogProvider>
                <AuthProvider>
                  <Nav />
                </AuthProvider>
              </DialogProvider>
            </I18nProvider>
          </KeyboardProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
});
