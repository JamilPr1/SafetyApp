import React, { useEffect, useMemo, useState } from "react";
import { Share, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";

import { api } from "@/src/api";
import { useFail, useVans } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { getPosition, useLocationAccess } from "@/src/location";
import { Center, MapView, Marker } from "@/src/MapView";
import { useTheme } from "@/src/theme";
import { Btn, Card, Chip, Field, Screen, T, useDialog } from "@/src/ui";

type Stop = { name: string; time: string; lat: number; lng: number; radius: number };
const KARACHI: Center = { lat: 24.8607, lng: 67.0011, zoom: 11 };
const DAY_KEYS = ["day_mon", "day_tue", "day_wed", "day_thu", "day_fri", "day_sat", "day_sun"] as const;

function hoursOf(schedule: any) {
  if (!schedule) return "";
  return `${schedule.morning_start}–${schedule.morning_end}, ${schedule.afternoon_start}–${schedule.afternoon_end}`;
}

function CodeCard({ title, hint, code, testID }: { title: string; hint: string; code: string; testID: string }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  return (
    <Card>
      <T v="sub">{title}</T>
      <T v="small" color={colors.muted}>
        {hint}
      </T>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
        <View style={{ padding: 8, backgroundColor: "#FFFFFF", borderRadius: 8 }}>
          <QRCode value={code} size={96} />
        </View>
        <View style={{ flex: 1, gap: 8 }}>
          <T v="title" testID={testID} style={{ letterSpacing: 4 }}>
            {code}
          </T>
          <Btn testID={`${testID}-share`} kind="secondary" icon="share-variant" title={t("share")} onPress={() => Share.share({ message: `Arfa Safety — ${title}: ${code}` }).catch(() => {})} />
        </View>
      </View>
    </Card>
  );
}

export default function VanDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const dialog = useDialog();
  const fail = useFail();
  const askLocation = useLocationAccess();
  const van = useVans().data?.vans.find((v) => v.id === id);
  const [stops, setStops] = useState<Stop[] | null>(null);
  const [draft, setDraft] = useState({ name: "", time: "" });
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [center, setCenter] = useState<Center>(KARACHI);
  const [busy, setBusy] = useState(false);
  const [morningStart, setMorningStart] = useState(van?.schedule?.morning_start ?? "07:00");
  const [morningEnd, setMorningEnd] = useState(van?.schedule?.morning_end ?? "08:15");
  const [afternoonStart, setAfternoonStart] = useState(van?.schedule?.afternoon_start ?? "13:00");
  const [afternoonEnd, setAfternoonEnd] = useState(van?.schedule?.afternoon_end ?? "14:30");
  const [days, setDays] = useState<number[]>(van?.schedule?.days ?? [0, 1, 2, 3, 4]);
  useEffect(() => {
    const s = van?.schedule;
    if (!s) return;
    setMorningStart(s.morning_start);
    setMorningEnd(s.morning_end);
    setAfternoonStart(s.afternoon_start);
    setAfternoonEnd(s.afternoon_end);
    setDays(s.days ?? [0, 1, 2, 3, 4]);
  }, [van?.id, van?.schedule?.proposed_at]);

  const list = useMemo<Stop[]>(() => stops ?? van?.stops ?? [], [stops, van]);
  const markers = useMemo<Marker[]>(() => {
    const m: Marker[] = list.map((s, i) => ({ id: `s${i}`, lat: s.lat, lng: s.lng, label: `${i + 1}. ${s.name}`, emoji: "📍", fit: true }));
    if (van?.home_pin) m.push({ id: "home", lat: van.home_pin.lat, lng: van.home_pin.lng, label: t("home_pin"), emoji: "🏠", fit: true });
    if (van?.school_pin) m.push({ id: "school", lat: van.school_pin.lat, lng: van.school_pin.lng, label: t("school_pin"), emoji: "🏫", fit: true });
    if (pin) m.push({ id: "pin", lat: pin.lat, lng: pin.lng, label: draft.name || t("new_stop"), emoji: "📌", hot: true });
    return m;
  }, [list, pin, draft.name, t, van?.home_pin, van?.school_pin]);
  const circles = useMemo(() => list.map((s) => ({ lat: s.lat, lng: s.lng, radius: s.radius })), [list]);

  if (!van) return <Screen testID="van-detail-screen" title={t("vans_trips")} back />;

  const useMine = async () => {
    if (!(await askLocation())) return;
    const fix = await getPosition();
    if (!fix) return void dialog.alert(t("error"), t("no_position"));
    setPin({ lat: fix.lat, lng: fix.lng });
    setCenter({ lat: fix.lat, lng: fix.lng, zoom: 16 });
  };
  const addStop = () => {
    if (!pin) return;
    setStops([...list, { name: draft.name.trim(), time: draft.time.trim(), lat: pin.lat, lng: pin.lng, radius: 150 }]);
    setDraft({ name: "", time: "" });
    setPin(null);
  };
  const saveStops = async () => {
    setBusy(true);
    try {
      await api(`/vans/${van.id}/stops`, { method: "PUT", body: { stops: list } });
      await qc.invalidateQueries({ queryKey: ["vans"] });
      await dialog.alert(t("saved"), t("route_saved"));
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };
  const savePlace = async (which: "home" | "school") => {
    if (!pin) return;
    setBusy(true);
    try {
      await api(`/vans/${van.id}/places`, { method: "PUT", body: { [which]: { name: t(which === "home" ? "home_pin" : "school_pin"), lat: pin.lat, lng: pin.lng } } });
      await qc.invalidateQueries({ queryKey: ["vans"] });
      await dialog.alert(t("saved"), t("pin_saved"));
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };
  const proposeHours = async () => {
    setBusy(true);
    try {
      await api(`/vans/${van.id}/schedule`, {
        method: "PUT",
        body: { morning_start: morningStart, morning_end: morningEnd, afternoon_start: afternoonStart, afternoon_end: afternoonEnd, days },
      });
      await qc.invalidateQueries({ queryKey: ["vans"] });
      await dialog.alert(t("saved"), t("hours_sent"));
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };
  const remove = async () => {
    if (!(await dialog.confirm(t("delete_van_title"), t("delete_van_body"), { ok: t("remove"), danger: true }))) return;
    try {
      await api(`/vans/${van.id}`, { method: "DELETE" });
      await qc.invalidateQueries({ queryKey: ["vans"] });
      router.back();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <Screen testID="van-detail-screen" title={van.vehicle_id} back>
      <Btn testID="van-messages-button" icon="message-text" title={t("messages")} onPress={() => router.push({ pathname: "/chat", params: { scope: "van", id: van.id, title: van.vehicle_id } })} />
      {van.role === "owner" && van.van_code ? <CodeCard title={t("van_code")} hint={t("van_code_hint")} code={van.van_code} testID="van-code-text" /> : null}
      {van.role === "owner" && van.invite_code ? <CodeCard title={t("invite_code")} hint={t("invite_code_hint")} code={van.invite_code} testID="invite-code-text" /> : null}
      {van.role === "owner" ? <Card>
        <T v="sub">{t("route_stops")}</T>
        <T v="small" color={colors.muted}>
          {t("route_hint")}
        </T>
        <View style={{ height: 260, borderRadius: 16, overflow: "hidden" }}>
          <MapView testID="stops-map" markers={markers} circles={circles} center={center} onPress={(lat, lng) => setPin({ lat, lng })} />
        </View>
        {list.map((s, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <T testID={`stop-row-${i}`} style={{ flex: 1 }}>
              {i + 1}. {s.name} {s.time ? `· ${s.time}` : ""}
            </T>
            <Btn testID={`stop-remove-${i}`} kind="ghost" icon="delete-outline" title="" onPress={() => setStops(list.filter((_, j) => j !== i))} />
          </View>
        ))}
        <Field testID="stop-name-input" label={t("stop_name")} value={draft.name} onChangeText={(v) => setDraft({ ...draft, name: v })} placeholder={t("stop_name_ph")} />
        <Field testID="stop-time-input" label={t("time")} value={draft.time} onChangeText={(v) => setDraft({ ...draft, time: v })} placeholder="07:30" />
        <T v="small" testID="stop-pin-status" color={pin ? colors.success : colors.muted}>
          {pin ? t("pin_set", { lat: pin.lat.toFixed(4), lng: pin.lng.toFixed(4) }) : t("pin_missing")}
        </T>
        <Btn testID="stop-use-location-button" kind="secondary" icon="crosshairs-gps" title={t("use_my_location")} onPress={useMine} />
        <Btn testID="save-home-pin" kind="secondary" icon="home" title={t("save_pin_home")} disabled={!pin || busy} onPress={() => savePlace("home")} />
        <Btn testID="save-school-pin" kind="secondary" icon="school" title={t("save_pin_school")} disabled={!pin || busy} onPress={() => savePlace("school")} />
        <Btn testID="stop-add-button" kind="secondary" icon="plus" title={t("add_stop")} disabled={!pin || !draft.name.trim()} onPress={addStop} />
        <Btn testID="stops-save-button" title={t("save_route")} loading={busy} onPress={saveStops} />
      </Card> : null}
      {van.role === "owner" ? <Card testID="school-run-card">
        <T v="sub">{t("school_run")}</T>
        <T v="small" color={colors.muted}>{t("school_run_hint")}</T>
        <T testID="home-pin-status">{t("home_pin")}: {van.home_pin ? `${van.home_pin.lat.toFixed(4)}, ${van.home_pin.lng.toFixed(4)}` : t("pin_missing_place")}</T>
        <T testID="school-pin-status">{t("school_pin")}: {van.school_pin ? `${van.school_pin.lat.toFixed(4)}, ${van.school_pin.lng.toFixed(4)}` : t("pin_missing_place")}</T>
        <Field testID="morning-start-input" label={t("morning_start")} value={morningStart} onChangeText={setMorningStart} placeholder="07:00" />
        <Field testID="morning-end-input" label={t("morning_end")} value={morningEnd} onChangeText={setMorningEnd} placeholder="08:15" />
        <Field testID="afternoon-start-input" label={t("afternoon_start")} value={afternoonStart} onChangeText={setAfternoonStart} placeholder="13:00" />
        <Field testID="afternoon-end-input" label={t("afternoon_end")} value={afternoonEnd} onChangeText={setAfternoonEnd} placeholder="14:30" />
        <T v="small">{t("school_days")}</T>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {DAY_KEYS.map((key, index) => (
            <Chip key={key} testID={`school-day-${index}`} title={t(key)} active={days.includes(index)} onPress={() => setDays(days.includes(index) ? days.filter((d) => d !== index) : [...days, index])} />
          ))}
        </View>
        <T v="small" testID="schedule-status" color={colors.muted}>
          {van.schedule?.status === "pending" ? t("schedule_pending", { hours: hoursOf(van.schedule) }) : van.schedule?.status === "accepted" ? t("schedule_accepted", { hours: hoursOf(van.schedule) }) : van.schedule?.status === "declined" ? t("schedule_declined") : t("schedule_none")}
        </T>
        <Btn testID="propose-hours-button" title={t("propose_hours")} loading={busy} disabled={!van.home_pin || !van.school_pin || days.length === 0} onPress={proposeHours} />
      </Card> : null}
      {van.role === "owner" ? <Btn testID="van-delete-button" kind="ghost" icon="delete-outline" title={t("delete_van_title")} onPress={remove} /> : null}
    </Screen>
  );
}
