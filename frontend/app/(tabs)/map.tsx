import React, { useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, Switch, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useFail, useGroup, useVans } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { LANDMARKS, useLocationAccess } from "@/src/location";
import { Center, MapView, Marker } from "@/src/MapView";
import { useTheme } from "@/src/theme";
import { Btn, Card, Chip, fmtTime, Icon, IconName, Screen, T } from "@/src/ui";

const KARACHI: Center = { lat: 24.8607, lng: 67.0011, zoom: 11 };
const CITIES: Record<string, Center> = { makkah: { lat: 21.4225, lng: 39.8262, zoom: 13 }, madinah: { lat: 24.4672, lng: 39.6111, zoom: 14 } };

function Empty({ icon, title, body, cta, onPress, testID }: { icon: IconName; title: string; body: string; cta: string; onPress: () => void; testID: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 }}>
      <Icon name={icon} size={88} color={colors.brandPrimary} />
      <T v="h" center>
        {title}
      </T>
      <T center color={colors.muted}>
        {body}
      </T>
      <Btn testID={testID} title={cta} onPress={onPress} style={{ alignSelf: "stretch" }} />
    </View>
  );
}

function inSchoolWindow(schedule: any): boolean {
  if (!schedule || schedule.status !== "accepted") return false;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekday = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[part("weekday")];
  if (weekday === undefined || !schedule.days?.includes(weekday)) return false;
  const hm = `${part("hour").padStart(2, "0")}:${part("minute").padStart(2, "0")}`;
  const inside = (start: string, end: string) => hm >= start && hm <= end;
  return inside(schedule.morning_start, schedule.morning_end) || inside(schedule.afternoon_start, schedule.afternoon_end);
}

function hoursOf(schedule: any) {
  return `${schedule.morning_start}–${schedule.morning_end}, ${schedule.afternoon_start}–${schedule.afternoon_end}`;
}

function VanMap() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const fail = useFail();
  const askLocation = useLocationAccess();
  const { data, isLoading } = useVans();
  const { user } = useAuth();
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const vans = data?.vans ?? [];
  const van = vans.find((v) => v.id === picked) ?? vans[0];

  const markers = useMemo<Marker[]>(() => {
    if (!van) return [];
    const m: Marker[] = van.stops.map((s: any) => ({ id: s.id, lat: s.lat, lng: s.lng, label: s.time ? `${s.name} · ${s.time}` : s.name, emoji: "📍", fit: true }));
    if (van.home_pin) m.push({ id: "home", lat: van.home_pin.lat, lng: van.home_pin.lng, label: t("home_pin"), emoji: "🏠", fit: true });
    if (van.school_pin) m.push({ id: "school", lat: van.school_pin.lat, lng: van.school_pin.lng, label: t("school_pin"), emoji: "🏫", fit: true });
    if (van.last_location) m.push({ id: "van", lat: van.last_location.lat, lng: van.last_location.lng, label: van.tracking_paused ? t("tracking_paused_note") : van.vehicle_id, emoji: "🚐", hot: van.trip_active && !van.tracking_paused, fit: true });
    return m;
  }, [van, t]);
  const circles = useMemo(() => (van?.stops ?? []).map((s: any) => ({ lat: s.lat, lng: s.lng, radius: s.radius })), [van]);

  if (isLoading) return <ActivityIndicator style={{ flex: 1 }} size="large" color={colors.brandPrimary} />;
  if (!van) {
    const driver = user?.role === "driver";
    return <Empty icon="van-passenger" title={t("no_van_title")} body={t(driver ? "no_van_driver" : "no_van_parent")} cta={t(driver ? "join_with_code" : "manage_vans")} onPress={() => router.push("/vans")} testID="map-empty-cta" />;
  }

  const act = async (path: string, body?: unknown, needsLocation = false) => {
    if (needsLocation && !(await askLocation())) return;
    setBusy(true);
    try {
      await api(path, { method: "POST", body });
      await qc.invalidateQueries({ queryKey: ["vans"] });
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };
  const isDriver = van.role === "driver";

  return (
    <>
      <MapView testID="van-map" markers={markers} circles={circles} center={KARACHI} />
      <ScrollView style={{ maxHeight: "48%", flexGrow: 0 }} contentContainerStyle={{ padding: 16, gap: 12 }}>
        {vans.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {vans.map((v) => (
              <Chip key={v.id} testID={`van-chip-${v.id}`} title={v.vehicle_id} active={v.id === van.id} onPress={() => setPicked(v.id)} />
            ))}
          </ScrollView>
        ) : null}
        <Card testID="trip-status-card" style={{ backgroundColor: van.trip_active ? colors.brandTertiary : colors.surfaceSecondary }}>
          <T v="sub" testID="trip-status-text" color={van.trip_active ? colors.onBrandTertiary : colors.onSurfaceSecondary}>
            {van.vehicle_id} · {t(van.trip_active ? "trip_active" : "trip_idle")}
          </T>
          <T v="small" color={colors.muted}>
            {van.last_location ? t("last_seen", { time: fmtTime(van.last_location.ts) }) : t("no_location_yet")}
            {van.driver_name ? ` · ${t("driver")}: ${van.driver_name}` : ""}
          </T>
          <T v="small" color={colors.muted}>
            {van.tracking_paused ? t("tracking_paused_note") : t("last_known_note")}
          </T>
        </Card>
        {isDriver && van.schedule?.status === "pending" ? (
          <Card testID="driver-consent-card">
            <T v="sub">{t("driver_consent_title")}</T>
            <T v="small" color={colors.muted}>{t("driver_consent_body", { hours: hoursOf(van.schedule) })}</T>
            <Btn testID="accept-hours-button" title={t("accept_hours")} loading={busy} onPress={() => act(`/vans/${van.id}/schedule/accept`)} />
            <Btn testID="decline-hours-button" kind="secondary" title={t("decline_hours")} loading={busy} onPress={() => act(`/vans/${van.id}/schedule/decline`)} />
          </Card>
        ) : null}
        {isDriver && van.schedule?.status === "accepted" && !van.trip_active ? (
          <Card testID="start-window-card">
            <T v="small">{inSchoolWindow(van.schedule) ? t("start_window_now") : t("start_window_hint")}</T>
          </Card>
        ) : null}
        {isDriver ? (
          van.trip_active ? (
            <Btn testID="end-trip-button" kind="danger" icon="stop-circle-outline" title={t("end_trip")} loading={busy} onPress={() => act(`/vans/${van.id}/trip/end`)} />
          ) : (
            <Btn testID="start-trip-button" icon="play-circle-outline" title={t("start_trip")} loading={busy} onPress={() => act(`/vans/${van.id}/trip/start`, undefined, true)} />
          )
        ) : null}
        {van.children.length === 0 ? <T color={colors.muted}>{t("no_children_on_van")}</T> : null}
        {van.children.map((c: any) => (
          <Card key={c.id} testID={`van-child-${c.id}`}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Icon name="human-child" size={28} color={colors.brandPrimary} />
              <T bold style={{ flex: 1 }}>
                {c.name}
              </T>
              <T v="small" bold testID={`van-child-status-${c.id}`} color={c.status === "boarded" ? colors.success : c.status === "dropped" ? colors.info : colors.muted}>
                {t(`st_${c.status}`)}
              </T>
            </View>
            {isDriver && van.trip_active ? (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Btn testID={`board-button-${c.id}`} style={{ flex: 1 }} title={t("boarded")} disabled={c.status === "boarded"} onPress={() => act(`/vans/${van.id}/children/${c.id}/status`, { status: "boarded" })} />
                <Btn testID={`drop-button-${c.id}`} style={{ flex: 1 }} kind="secondary" title={t("got_off")} disabled={c.status === "dropped"} onPress={() => act(`/vans/${van.id}/children/${c.id}/status`, { status: "dropped" })} />
              </View>
            ) : null}
          </Card>
        ))}
      </ScrollView>
    </>
  );
}

function GroupMap() {
  const { t, lang } = useI18n();
  const { colors } = useTheme();
  const { user, setUser } = useAuth();
  const router = useRouter();
  const fail = useFail();
  const askLocation = useLocationAccess();
  const { data, isLoading } = useGroup();
  const [city, setCity] = useState("makkah");
  const group = data?.group;

  const markers = useMemo<Marker[]>(() => {
    const m: Marker[] = LANDMARKS.map((l) => ({ id: l.id, lat: l.lat, lng: l.lng, label: lang === "ur" ? l.ur : l.en, emoji: l.id === "haram" ? "🕋" : "🕌" }));
    for (const p of group?.meeting_points ?? []) m.push({ id: p.id, lat: p.lat, lng: p.lng, label: p.time ? `${p.name} · ${p.time}` : p.name, emoji: "🚩" });
    for (const p of group?.members ?? []) if (p.location) m.push({ id: p.id, lat: p.location.lat, lng: p.location.lng, label: p.lost_at ? `${p.name} — ${t("needs_help")}` : p.name, emoji: p.lost_at ? "🆘" : "🧍", hot: !!p.lost_at });
    return m;
  }, [group, lang, t]);

  const located = (group?.members ?? []).filter((m: any) => m.location);
  const focus = located.find((m: any) => m.lost_at) ?? located.find((m: any) => m.id === user?.id) ?? located[0];
  const center = useMemo<Center>(() => (city === "group" && focus ? { lat: focus.location.lat, lng: focus.location.lng, zoom: 15 } : CITIES[city] ?? CITIES.makkah), [city, focus]);

  if (isLoading) return <ActivityIndicator style={{ flex: 1 }} size="large" color={colors.brandPrimary} />;
  if (!group) return <Empty icon="account-group" title={t("no_group_title")} body={t("no_group_body")} cta={t("create_or_join_group")} onPress={() => router.push("/group")} testID="map-empty-cta" />;

  const toggleShare = async (on: boolean) => {
    if (on && !(await askLocation())) return;
    try {
      setUser(await api("/me", { method: "PUT", body: { share_location: on } }));
    } catch (e) {
      fail(e);
    }
  };
  const lost = group.members.filter((m: any) => m.lost_at);

  return (
    <>
      <MapView testID="group-map" markers={markers} center={center} />
      <ScrollView style={{ maxHeight: "48%", flexGrow: 0 }} contentContainerStyle={{ padding: 16, gap: 12 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Chip testID="city-makkah-chip" title={t("makkah")} active={city === "makkah"} onPress={() => setCity("makkah")} />
          <Chip testID="city-madinah-chip" title={t("madinah")} active={city === "madinah"} onPress={() => setCity("madinah")} />
          {focus ? <Chip testID="city-group-chip" title={t("my_group")} active={city === "group"} onPress={() => setCity("group")} /> : null}
        </ScrollView>
        {lost.map((m: any) => (
          <Card key={m.id} testID={`lost-card-${m.id}`} style={{ backgroundColor: colors.sos }}>
            <T bold color={colors.onSos}>
              🆘 {m.name} — {t("needs_help")} · {fmtTime(m.lost_at)}
            </T>
          </Card>
        ))}
        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 }}>
            <View style={{ flex: 1 }}>
              <T bold>{t("share_my_location")}</T>
              <T v="small" color={colors.muted}>
                {t("share_hint")}
              </T>
            </View>
            <Switch testID="share-location-switch" value={!!user?.share_location} onValueChange={toggleShare} trackColor={{ true: colors.brandPrimary, false: colors.borderStrong }} />
          </View>
        </Card>
        {!user?.pro ? (
          <Card testID="group-pro-card" style={{ backgroundColor: colors.brandTertiary }}>
            <T color={colors.onBrandTertiary}>{t("monitor_locked")}</T>
            <Btn testID="group-map-upgrade" title={t("service_subscribe")} onPress={() => router.push("/services")} />
          </Card>
        ) : null}
        <Card testID="group-summary-card">
          <T v="sub">{group.name}</T>
          <T v="small" color={colors.muted}>
            {t("members_count", { n: group.members.length })} · {t("sharing_count", { n: group.members.filter((m: any) => m.sharing).length })}
          </T>
          {group.meeting_points.slice(0, 3).map((p: any) => (
            <T key={p.id}>
              🚩 {p.name} {p.time ? `· ${p.time}` : ""}
            </T>
          ))}
          <Btn testID="open-group-button" kind="secondary" icon="account-group" title={t("group_details")} onPress={() => router.push("/group")} />
        </Card>
      </ScrollView>
    </>
  );
}

export default function MapTab() {
  const { user } = useAuth();
  const { t } = useI18n();
  return (
    <Screen testID="map-screen" title={t(user?.role === "pilgrim" ? "group_map" : "van_map")} profile scroll={false}>
      {user?.role === "pilgrim" ? <GroupMap /> : <VanMap />}
    </Screen>
  );
}
