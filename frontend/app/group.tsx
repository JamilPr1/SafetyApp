import React, { useState } from "react";
import { Share, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useFail, useGroup } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { LANDMARKS } from "@/src/location";
import { MapView, Marker } from "@/src/MapView";
import { useTheme } from "@/src/theme";
import { Btn, Card, Field, fmtTime, Row, Screen, T, useDialog } from "@/src/ui";

const HARAM = { lat: 21.4225, lng: 39.8262, zoom: 14 };

export default function Group() {
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const dialog = useDialog();
  const fail = useFail();
  const { data } = useGroup();
  const group = data?.group;
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [mp, setMp] = useState({ name: "", time: "" });
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [it, setIt] = useState({ day: "", time: "", title: "" });
  const [busy, setBusy] = useState("");

  const run = async (key: string, path: string, method: string, body?: unknown, done?: () => void) => {
    setBusy(key);
    try {
      const res = await api(path, { method, body });
      qc.setQueryData(["group"], res);
      done?.();
    } catch (e) {
      fail(e);
    }
    setBusy("");
  };

  if (!group) {
    return (
      <Screen testID="group-screen" title={t("my_group")} back>
        <Card>
          <T v="sub">{t("join_group")}</T>
          <Field testID="group-code-input" label={t("code")} value={code} onChangeText={(v) => setCode(v.toUpperCase())} autoCapitalize="characters" maxLength={8} />
          <Btn testID="group-join-button" title={t("join")} loading={busy === "join"} disabled={code.trim().length < 4} onPress={() => run("join", "/groups/join", "POST", { code })} />
        </Card>
        <Card>
          <T v="sub">{t("create_group")}</T>
          <T v="small" color={colors.muted}>
            {t("create_group_hint")}
          </T>
          <Field testID="group-name-input" label={t("group_name")} value={name} onChangeText={setName} />
          <Btn testID="group-create-button" icon="plus" title={t("create_group")} loading={busy === "create"} disabled={!name.trim()} onPress={() => run("create", "/groups", "POST", { name })} />
        </Card>
      </Screen>
    );
  }

  const leave = async () => {
    if (!(await dialog.confirm(t("leave_group"), t(group.is_leader ? "leave_leader_body" : "leave_body"), { ok: t("leave_group"), danger: true }))) return;
    run("leave", "/groups/leave", "POST");
  };
  const removeMember = async (m: any) => {
    if (await dialog.confirm(t("remove_member"), m.name, { ok: t("remove"), danger: true })) run("rm", `/groups/members/${m.id}`, "DELETE");
  };
  const markers: Marker[] = [
    ...LANDMARKS.map((l) => ({ id: l.id, lat: l.lat, lng: l.lng, label: lang === "ur" ? l.ur : l.en, emoji: "🕌" })),
    ...group.meeting_points.map((p: any) => ({ id: p.id, lat: p.lat, lng: p.lng, label: p.name, emoji: "🚩" })),
    ...(pin ? [{ id: "pin", lat: pin.lat, lng: pin.lng, label: mp.name || t("new_point"), emoji: "📌", hot: true }] : []),
  ];

  return (
    <Screen testID="group-screen" title={group.name} back>
      {user?.pro ? (
        <Card>
          <T bold color={colors.success}>
            {t("service_active")} {fmtTime(user.pro_until)}
          </T>
        </Card>
      ) : (
        <Card style={{ backgroundColor: colors.brandTertiary }}>
          <T bold color={colors.onBrandTertiary}>{t("service_monitor")}</T>
          <T color={colors.onBrandTertiary}>{t("monitor_locked")}</T>
          <Btn testID="group-upgrade-button" title={t("service_subscribe")} onPress={() => router.push("/services")} />
        </Card>
      )}
      <Btn testID="group-messages-button" icon="message-text" title={t("messages")} onPress={() => router.push({ pathname: "/chat", params: { scope: "group", id: group.id, title: group.name } })} />
      <Card>
        <T v="sub">{t("join_code")}</T>
        <T v="small" color={colors.muted}>
          {t("join_code_hint")}
        </T>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          <View style={{ padding: 8, backgroundColor: "#FFFFFF", borderRadius: 8 }}>
            <QRCode value={group.join_code} size={96} />
          </View>
          <View style={{ flex: 1, gap: 8 }}>
            <T v="title" testID="group-join-code" style={{ letterSpacing: 4 }}>
              {group.join_code}
            </T>
            <Btn testID="group-share-code" kind="secondary" icon="share-variant" title={t("share")} onPress={() => Share.share({ message: `Arfa Safety — ${group.name}: ${group.join_code}` }).catch(() => {})} />
          </View>
        </View>
      </Card>

      <Card>
        <T v="sub">{t("members_count", { n: group.members.length })}</T>
        {group.members.map((m: any) => (
          <Row
            key={m.id}
            testID={`member-row-${m.id}`}
            icon={m.lost_at ? "alert-octagon" : "account-circle"}
            danger={!!m.lost_at}
            title={`${m.name}${m.is_leader ? ` (${t("leader")})` : ""}`}
            subtitle={m.lost_at ? t("needs_help") : t(m.sharing ? "sharing_on" : "sharing_off")}
            onPress={group.is_leader ? () => router.push({ pathname: "/member", params: { id: m.id } }) : undefined}
            right={group.is_leader && !m.is_leader ? <Btn testID={`member-remove-${m.id}`} kind="ghost" icon="delete-outline" title="" onPress={() => removeMember(m)} /> : undefined}
          />
        ))}
      </Card>

      <Card>
        <T v="sub">{t("meeting_points")}</T>
        {group.meeting_points.length === 0 ? <T color={colors.muted}>{t("none_yet")}</T> : null}
        {group.meeting_points.map((p: any) => (
          <Row key={p.id} testID={`meeting-point-${p.id}`} icon="map-marker-star" title={p.name} subtitle={p.time} right={group.is_leader ? <Btn testID={`meeting-point-remove-${p.id}`} kind="ghost" icon="delete-outline" title="" onPress={() => run("mp", `/groups/meeting-points/${p.id}`, "DELETE")} /> : undefined} />
        ))}
        {group.is_leader ? (
          <>
            <View style={{ height: 240, borderRadius: 16, overflow: "hidden" }}>
              <MapView testID="meeting-map" markers={markers} center={HARAM} onPress={(lat, lng) => setPin({ lat, lng })} />
            </View>
            <T v="small" testID="meeting-pin-status" color={pin ? colors.success : colors.muted}>
              {pin ? t("pin_set", { lat: pin.lat.toFixed(4), lng: pin.lng.toFixed(4) }) : t("pin_missing")}
            </T>
            <Field testID="meeting-name-input" label={t("name")} value={mp.name} onChangeText={(v) => setMp({ ...mp, name: v })} placeholder={t("meeting_name_ph")} />
            <Field testID="meeting-time-input" label={t("time")} value={mp.time} onChangeText={(v) => setMp({ ...mp, time: v })} placeholder={t("meeting_time_ph")} />
            <Btn
              testID="meeting-add-button"
              icon="plus"
              title={t("add_meeting_point")}
              loading={busy === "mpadd"}
              disabled={!pin || !mp.name.trim()}
              onPress={() =>
                run("mpadd", "/groups/meeting-points", "POST", { ...mp, ...pin }, () => {
                  setMp({ name: "", time: "" });
                  setPin(null);
                })
              }
            />
          </>
        ) : null}
      </Card>

      <Card>
        <T v="sub">{t("itinerary")}</T>
        {group.itinerary.length === 0 ? <T color={colors.muted}>{t("none_yet")}</T> : null}
        {group.itinerary.map((i: any) => (
          <Row key={i.id} testID={`itinerary-${i.id}`} icon="calendar-clock" title={i.title} subtitle={`${i.day}${i.time ? ` · ${i.time}` : ""}`} right={group.is_leader ? <Btn testID={`itinerary-remove-${i.id}`} kind="ghost" icon="delete-outline" title="" onPress={() => run("it", `/groups/itinerary/${i.id}`, "DELETE")} /> : undefined} />
        ))}
        {group.is_leader ? (
          <>
            <Field testID="itinerary-day-input" label={t("day")} value={it.day} onChangeText={(v) => setIt({ ...it, day: v })} placeholder={t("day_ph")} />
            <Field testID="itinerary-time-input" label={t("time")} value={it.time} onChangeText={(v) => setIt({ ...it, time: v })} placeholder="05:00" />
            <Field testID="itinerary-title-input" label={t("activity")} value={it.title} onChangeText={(v) => setIt({ ...it, title: v })} placeholder={t("activity_ph")} />
            <Btn testID="itinerary-add-button" icon="plus" title={t("add_activity")} loading={busy === "itadd"} disabled={!it.day.trim() || !it.title.trim()} onPress={() => run("itadd", "/groups/itinerary", "POST", it, () => setIt({ day: "", time: "", title: "" }))} />
          </>
        ) : null}
      </Card>

      <Btn testID="group-leave-button" kind="ghost" icon="logout" title={t("leave_group")} loading={busy === "leave"} onPress={leave} />
    </Screen>
  );
}
