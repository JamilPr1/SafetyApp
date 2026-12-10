import React, { useMemo, useState } from "react";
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
import { Btn, Card, Field, Screen, T, useDialog } from "@/src/ui";

type Stop = { name: string; time: string; lat: number; lng: number; radius: number };
const KARACHI: Center = { lat: 24.8607, lng: 67.0011, zoom: 11 };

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

  const list = useMemo<Stop[]>(() => stops ?? van?.stops ?? [], [stops, van]);
  const markers = useMemo<Marker[]>(() => {
    const m: Marker[] = list.map((s, i) => ({ id: `s${i}`, lat: s.lat, lng: s.lng, label: `${i + 1}. ${s.name}`, emoji: "📍", fit: true }));
    if (pin) m.push({ id: "pin", lat: pin.lat, lng: pin.lng, label: draft.name || t("new_stop"), emoji: "📌", hot: true });
    return m;
  }, [list, pin, draft.name, t]);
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
        <Btn testID="stop-add-button" kind="secondary" icon="plus" title={t("add_stop")} disabled={!pin || !draft.name.trim()} onPress={addStop} />
        <Btn testID="stops-save-button" title={t("save_route")} loading={busy} onPress={saveStops} />
      </Card> : null}
      {van.role === "owner" ? <Btn testID="van-delete-button" kind="ghost" icon="delete-outline" title={t("delete_van_title")} onPress={remove} /> : null}
    </Screen>
  );
}
