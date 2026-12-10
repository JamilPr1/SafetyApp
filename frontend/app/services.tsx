import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";

import { api } from "@/src/api";
import { useAuth, User } from "@/src/auth";
import { useFail } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { Btn, Card, Screen, T, fmtTime } from "@/src/ui";

type Billing = { seats_used: number; seats_allowed: number; pro: boolean };

export default function Services() {
  const { user, setUser } = useAuth();
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const fail = useFail();
  const [busy, setBusy] = useState("");
  const { data } = useQuery({ queryKey: ["billing"], queryFn: () => api<Billing>("/billing") });

  const run = async (key: string, path: string) => {
    setBusy(key);
    try {
      const res = await api<{ user: User }>(path, { method: "POST" });
      setUser(res.user);
      await qc.invalidateQueries({ queryKey: ["billing"] });
    } catch (e) {
      fail(e);
    }
    setBusy("");
  };

  return (
    <Screen testID="services-screen" title={t("services_title")} back>
      <Card>
        <T v="sub">{t("service_umrah")}</T>
        <T color={colors.muted}>{t("service_umrah_free")}</T>
        <Btn testID="services-umrah-button" icon="mosque" title={t("service_open_umrah")} onPress={() => router.push("/group")} />
      </Card>
      <Card>
        <T v="sub">{t("driver_link_title")}</T>
        <T color={colors.muted}>{t("driver_link_body")}</T>
        <Btn testID="services-driver-link" icon="van-passenger" title={t("open_driver_link")} onPress={() => router.push("/vans")} />
      </Card>
      <Card>
        <T v="sub">{t("seats_title")}</T>
        <T color={colors.muted}>{t("seats_body")}</T>
        <T bold>{t("seats_line", { used: data?.seats_used ?? 0, allowed: data?.seats_allowed ?? 3 })}</T>
        {user?.role === "parent" ? (
          <Btn testID="services-buy-seat" kind="secondary" icon="account-plus" title={t("buy_seat")} loading={busy === "seat"} onPress={() => run("seat", "/billing/seat")} />
        ) : null}
      </Card>
      <Card>
        <T v="sub">{t("service_monitor")}</T>
        <T color={colors.muted}>{t("service_monitor_body")}</T>
        {user?.pro ? (
          <T bold color={colors.success}>
            {t("service_active")} {fmtTime(user.pro_until)}
          </T>
        ) : null}
        <Btn testID="services-subscribe-button" icon="shield-check" title={t(user?.pro ? "service_renew" : "service_subscribe")} loading={busy === "plan"} onPress={() => run("plan", "/billing/subscribe")} />
        <T v="small" color={colors.muted}>
          {t("service_pay_note")}
        </T>
        <T v="small" color={colors.muted}>
          {t("channels_note")}
        </T>
      </Card>
    </Screen>
  );
}
