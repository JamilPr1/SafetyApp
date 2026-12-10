import React, { useState } from "react";
import { Linking, Platform, Pressable, View } from "react-native";
import * as Haptics from "expo-haptics";
import * as SMS from "expo-sms";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";

import { api, sendOrQueue } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useFail } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { getPosition, useLocationAccess } from "@/src/location";
import { useTheme } from "@/src/theme";
import { Btn, Card, Chip, Icon, Screen, T, useDialog } from "@/src/ui";

const INTERVALS = [0, 30, 60, 120, 240];
const NUMBERS = [
  { key: "pk_police", number: "15" },
  { key: "pk_rescue", number: "1122" },
  { key: "sa_police", number: "999" },
  { key: "sa_civil", number: "998" },
];

export default function Sos() {
  const { user, setUser } = useAuth();
  const { t } = useI18n();
  const { colors } = useTheme();
  const dialog = useDialog();
  const fail = useFail();
  const router = useRouter();
  const qc = useQueryClient();
  const askLocation = useLocationAccess();
  const [busy, setBusy] = useState("");

  const trigger = async (type: "sos" | "lost") => {
    if (!(await dialog.confirm(t(`${type}_confirm_title`), t(`${type}_confirm_body`), { ok: t("send_now"), danger: true }))) return;
    setBusy(type);
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    try {
      await askLocation();
      const fix = await getPosition();
      const { queued } = await sendOrQueue("/sos", { type, ...(fix ?? {}) });
      qc.invalidateQueries({ queryKey: ["alerts"] });
      await dialog.alert(t(queued ? "sos_queued_title" : "sos_sent_title"), t(queued ? "sos_queued_body" : fix ? "sos_sent_body" : "sos_sent_noloc"));
    } catch (e) {
      fail(e);
    }
    setBusy("");
  };

  const checkin = async () => {
    setBusy("ok");
    try {
      const { queued } = await sendOrQueue("/checkin");
      qc.invalidateQueries({ queryKey: ["alerts"] });
      await dialog.alert(t("checkin_title"), t(queued ? "checkin_queued" : "checkin_sent"));
    } catch (e) {
      fail(e);
    }
    setBusy("");
  };

  const sms = async () => {
    const phones = (user?.emergency_contacts ?? []).map((c) => c.phone);
    if (!phones.length) {
      if (await dialog.confirm(t("no_contacts_title"), t("no_contacts_body"), { ok: t("add_contacts") })) router.push("/profile");
      return;
    }
    await askLocation();
    const fix = await getPosition();
    const where = fix ? `https://maps.google.com/?q=${fix.lat},${fix.lng}` : t("sms_no_location");
    const body = t("sms_body", { name: user?.name ?? "", where });
    try {
      if (Platform.OS !== "web" && (await SMS.isAvailableAsync())) await SMS.sendSMSAsync(phones, body);
      else await Linking.openURL(`sms:${phones.join(",")}?body=${encodeURIComponent(body)}`);
    } catch {
      dialog.alert(t("error"), t("sms_unavailable"));
    }
  };

  const setInterval = async (minutes: number) => {
    try {
      setUser(await api("/me", { method: "PUT", body: { checkin_interval_min: minutes } }));
    } catch (e) {
      fail(e);
    }
  };

  return (
    <Screen testID="sos-screen" title={t("sos_title")} profile>
      <Pressable testID="sos-button" accessibilityRole="button" disabled={!!busy} onPress={() => trigger("sos")} style={({ pressed }) => ({ alignSelf: "center", width: 200, height: 200, borderRadius: 100, backgroundColor: colors.sos, alignItems: "center", justifyContent: "center", opacity: pressed || busy === "sos" ? 0.7 : 1, borderWidth: 8, borderColor: colors.brandTertiary })}>
        <Icon name="alert-octagon" size={64} color={colors.onSos} />
        <T v="title" color={colors.onSos} center>
          SOS
        </T>
      </Pressable>
      <T center color={colors.muted}>
        {t("sos_hint")}
      </T>
      {user?.role === "pilgrim" ? <Btn testID="lost-button" kind="danger" icon="hand-heart" title={t("im_lost")} loading={busy === "lost"} onPress={() => trigger("lost")} style={{ minHeight: 64 }} /> : null}
      <Btn testID="im-ok-button" icon="check-circle" title={t("im_ok")} loading={busy === "ok"} onPress={checkin} style={{ minHeight: 64 }} />
      <Btn testID="sms-button" kind="secondary" icon="message-text" title={t("sms_fallback")} onPress={sms} />

      <Card>
        <T v="sub">{t("scheduled_checkins")}</T>
        <T v="small" color={colors.muted}>
          {t("scheduled_hint")}
        </T>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {INTERVALS.map((m) => (
            <Chip key={m} testID={`checkin-interval-${m}`} title={m === 0 ? t("off") : m < 60 ? t("n_min", { n: m }) : t("n_hours", { n: m / 60 })} active={(user?.checkin_interval_min ?? 0) === m} onPress={() => setInterval(m)} />
          ))}
        </View>
      </Card>

      <Card>
        <T v="sub">{t("emergency_numbers")}</T>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {NUMBERS.map((n) => (
            <Btn key={n.number} testID={`call-${n.number}`} kind="ghost" icon="phone" title={`${t(n.key)} ${n.number}`} onPress={() => Linking.openURL(`tel:${n.number}`).catch(() => {})} style={{ flexGrow: 1, flexBasis: "45%" }} />
          ))}
        </View>
      </Card>

      <Card style={{ backgroundColor: colors.brandTertiary }}>
        <T color={colors.onBrandTertiary}>{t("limits_note")}</T>
      </Card>
    </Screen>
  );
}
