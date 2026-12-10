import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";

import { api } from "@/src/api";
import { useAuth, User } from "@/src/auth";
import { useFail } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { openJazzCash } from "@/src/jazzcash";
import { useTheme } from "@/src/theme";
import { Btn, Card, Field, Screen, T } from "@/src/ui";

type Billing = {
  seats_used: number; seats_allowed: number; seat_price_pkr?: number;
  notify_code?: string;
};
type Pay = { number: string; code: string; amount: number };

export default function Services() {
  const { user, setUser } = useAuth();
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const fail = useFail();
  const [busy, setBusy] = useState("");
  const [pay, setPay] = useState<Pay | null>(null);
  const [entered, setEntered] = useState("");
  const { data } = useQuery({ queryKey: ["billing"], queryFn: () => api<Billing>("/billing") });
  const notice = data?.notify_code || "2125";
  const full = (data?.seats_used ?? 0) >= (data?.seats_allowed ?? 3);

  const startPay = async () => {
    setBusy("seat");
    try {
      const res = await api<Pay>("/billing/jazzcash", { method: "POST", body: { kind: "seat" } });
      setPay(res);
      setEntered("");
      await openJazzCash(res.number, res.amount, res.code);
    } catch (e) {
      fail(e);
    }
    setBusy("");
  };
  const confirmPay = async () => {
    setBusy("confirm");
    try {
      const res = await api<{ user: User }>("/billing/jazzcash/confirm", { method: "POST", body: { code: entered } });
      setUser(res.user);
      setPay(null);
      setEntered("");
      await qc.invalidateQueries({ queryKey: ["billing"] });
      await qc.invalidateQueries({ queryKey: ["children"] });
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
        {user?.role === "child" ? <T>{t("child_locked")}</T> : full && user?.role === "parent" ? (
          <Btn testID="services-buy-seat" icon="wallet" title={t("jazzcash_pay", { amount: data?.seat_price_pkr ?? 50 })} loading={busy === "seat"} onPress={startPay} />
        ) : (
          <T color={colors.success}>{t("seats_free_note")}</T>
        )}
      </Card>
      {pay ? (
        <Card testID="jazzcash-pay">
          <T color={colors.muted}>{t("jazzcash_now", { amount: pay.amount })}</T>
          <T v="h" testID="jazzcash-number">{pay.number}</T>
          <T v="small" color={colors.muted}>{t("jazzcash_code_label")}</T>
          <T v="title" testID="jazzcash-code" style={{ letterSpacing: 6 }}>{pay.code}</T>
          <Btn testID="jazzcash-open" icon="wallet" title={t("jazzcash_open")} onPress={() => openJazzCash(pay.number, pay.amount, pay.code)} />
          <Field testID="jazzcash-code-input" label={t("jazzcash_code_label")} value={entered} onChangeText={(v) => setEntered(v.replace(/\D/g, "").slice(0, 4))} keyboardType="number-pad" />
          <Btn testID="jazzcash-confirm" title={t("jazzcash_confirm")} loading={busy === "confirm"} disabled={entered.length !== 4} onPress={confirmPay} />
          <T v="small" color={colors.muted}>{t("service_pay_note")}</T>
        </Card>
      ) : null}
      <T v="small" color={colors.muted}>{t("alerts_signed", { code: notice })}</T>
    </Screen>
  );
}
