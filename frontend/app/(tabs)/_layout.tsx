import React, { useEffect, useRef } from "react";
import { AppState, View } from "react-native";
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, flushQueue } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useVans } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { getPosition, useTracker } from "@/src/location";
import { useTheme } from "@/src/theme";
import { Icon } from "@/src/ui";

// Runs while the app is open: the driver's phone is the van tracker; pilgrims share only when they opted in.
function Trackers() {
  const { user } = useAuth();
  const { data } = useVans(user?.role === "driver");
  const trip = data?.vans.find((v) => v.role === "driver" && v.trip_active);
  useTracker(!!trip, `/vans/${trip?.id}/location`);
  useTracker(!!user?.share_location, "/location");
  const tripId = trip?.id as string | undefined;
  const childOn = user?.role === "child" && !!user.share_location;
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (!childOn) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") return;
      void (async () => {
        const fix = await getPosition();
        await api("/device/away", { method: "POST", body: fix ? { lat: fix.lat, lng: fix.lng } : {} }).catch(() => {});
      })();
    });
    return () => sub.remove();
  }, [childOn]);
  useEffect(() => {
    if (!tripId) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        told.current = null;
        return;
      }
      if (told.current === tripId) return;
      told.current = tripId;
      void (async () => {
        const fix = await getPosition();
        await api(`/vans/${tripId}/tracking-stopped`, { method: "POST", body: fix ? { lat: fix.lat, lng: fix.lng } : {} }).catch(() => {});
      })();
    });
    return () => sub.remove();
  }, [tripId]);
  useEffect(() => {
    const id = setInterval(flushQueue, 30000);
    return () => clearInterval(id);
  }, []);
  return null;
}

export default function TabsLayout() {
  const { colors } = useTheme();
  const { t, rtl } = useI18n();
  const insets = useSafeAreaInsets();
  return (
    <>
      <Trackers />
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.brandPrimary,
          tabBarInactiveTintColor: colors.muted,
          tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border, height: 68 + insets.bottom, paddingTop: 6, direction: rtl ? "rtl" : "ltr" },
          tabBarLabelStyle: { fontSize: 13, fontWeight: "600" },
        }}
      >
        <Tabs.Screen name="map" options={{ title: t("tab_map"), tabBarButtonTestID: "tab-map", tabBarIcon: ({ color }) => <Icon name="map-marker-radius" size={28} color={color} /> }} />
        <Tabs.Screen name="alerts" options={{ title: t("tab_alerts"), tabBarButtonTestID: "tab-alerts", tabBarIcon: ({ color }) => <Icon name="bell-outline" size={28} color={color} /> }} />
        <Tabs.Screen
          name="sos"
          options={{
            title: "SOS",
            tabBarButtonTestID: "tab-sos",
            tabBarActiveTintColor: colors.sos,
            tabBarInactiveTintColor: colors.sos,
            tabBarIcon: () => (
              <View style={{ width: 60, height: 60, borderRadius: 30, marginTop: -26, backgroundColor: colors.sos, alignItems: "center", justifyContent: "center", borderWidth: 4, borderColor: colors.surface }}>
                <Icon name="alert-octagon" size={32} color={colors.onSos} />
              </View>
            ),
          }}
        />
        <Tabs.Screen name="settings" options={{ title: t("tab_settings"), tabBarButtonTestID: "tab-settings", tabBarIcon: ({ color }) => <Icon name="cog-outline" size={28} color={color} /> }} />
      </Tabs>
    </>
  );
}
