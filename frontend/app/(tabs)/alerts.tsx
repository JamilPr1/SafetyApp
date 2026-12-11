import React from "react";
import { FlatList, Linking, Pressable, RefreshControl, View } from "react-native";
import { useQuery } from "@tanstack/react-query";

import { apiCached } from "@/src/api";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { Card, fmtTime, Icon, IconName, Screen, T } from "@/src/ui";

const ICONS: Record<string, IconName> = {
  trip_started: "van-passenger",
  trip_ended: "flag-checkered",
  stop_approaching: "map-marker-distance",
  stop_arrived: "map-marker-check",
  child_boarded: "account-arrow-up",
  child_dropped: "account-arrow-down",
  sos: "alert-octagon",
  lost: "alert-octagon",
  checkin_ok: "check-circle",
  checkin_missed: "clock-alert-outline",
  schedule_proposed: "clock-outline",
  schedule_start: "play-circle-outline",
  schedule_accepted: "check-circle",
  tracking_stopped: "map-marker-off",
  school_arrived: "school",
  home_arrived: "home",
  phone_closed: "cellphone-off",
  member_joined: "account-plus",
  location_requested: "map-marker-radius",
};
const URGENT = ["sos", "lost", "checkin_missed"];

export default function Alerts() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const { data, isLoading, refetch, isRefetching } = useQuery({ queryKey: ["alerts"], queryFn: () => apiCached<{ alerts: any[] }>("/alerts"), refetchInterval: 10000 });
  const alerts = data?.alerts ?? [];
  return (
    <Screen testID="alerts-screen" title={t("tab_alerts")} profile scroll={false}>
      <FlatList
        data={alerts}
        keyExtractor={(a) => a.id}
        contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={colors.brandPrimary} />}
        ListEmptyComponent={
          isLoading ? undefined : (
            <View testID="alerts-empty" style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 }}>
              <Icon name="shield-check" size={88} color={colors.brandPrimary} />
              <T v="h" center>
                {t("all_well")}
              </T>
              <T center color={colors.muted}>
                {t("alerts_empty")}
              </T>
            </View>
          )
        }
        renderItem={({ item: a }) => {
          const urgent = URGENT.includes(a.type);
          const tint = urgent ? colors.sos : colors.brandPrimary;
          return (
            <Card testID={`alert-item-${a.type}`} style={{ flexDirection: "row", alignItems: "center", gap: 12, borderWidth: urgent ? 2 : 0, borderColor: colors.sos }}>
              <Icon name={ICONS[a.type] ?? "bell-outline"} size={30} color={tint} />
              <View style={{ flex: 1 }}>
                <T bold color={urgent ? colors.sos : colors.onSurfaceSecondary}>
                  {t(`a_${a.type}`, a.params)}
                </T>
                <T v="small" color={colors.muted}>
                  {fmtTime(a.created_at)}
                </T>
              </View>
              {a.lat != null && a.lng != null ? (
                <Pressable testID="alert-open-map" accessibilityRole="button" onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${a.lat},${a.lng}`)} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}>
                  <Icon name="map-marker-radius" size={28} color={tint} />
                </Pressable>
              ) : null}
            </Card>
          );
        }}
      />
    </Screen>
  );
}
