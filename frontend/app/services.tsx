import React, { useState } from "react";
import { useRouter } from "expo-router";

import { api } from "@/src/api";
import { useAuth, User } from "@/src/auth";
import { useFail } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { Btn, Card, Screen, T, fmtTime } from "@/src/ui";

export default function Services() {
  const { user, setUser } = useAuth();
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const fail = useFail();
  const [busy, setBusy] = useState(false);

  const subscribe = async () => {
    setBusy(true);
    try {
      const res = await api<{ user: User }>("/billing/subscribe", { method: "POST" });
      setUser(res.user);
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };

  return (
    <Screen testID="services-screen" title={t("services_title")} back>
      <Card>
        <T v="sub">{t("service_umrah")}</T>
        <T color={colors.muted}>{t("service_umrah_free")}</T>
        <Btn testID="services-umrah-button" icon="mosque" title={t("service_open_umrah")} onPress={() => router.push("/group")} />
      </Card>
      <Card>
        <T v="sub">{t("service_monitor")}</T>
        <T color={colors.muted}>{t("service_monitor_body")}</T>
        {user?.pro ? (
          <T bold color={colors.success}>
            {t("service_active")} {fmtTime(user.pro_until)}
          </T>
        ) : null}
        <Btn testID="services-subscribe-button" icon="shield-check" title={t(user?.pro ? "service_renew" : "service_subscribe")} loading={busy} onPress={subscribe} />
        <T v="small" color={colors.muted}>
          {t("service_pay_note")}
        </T>
      </Card>
    </Screen>
  );
}
