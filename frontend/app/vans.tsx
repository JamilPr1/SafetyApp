import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useFail, useVans } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { Btn, Card, Field, Row, Screen, T } from "@/src/ui";

export default function Vans() {
  const { user } = useAuth();
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const fail = useFail();
  const { data } = useVans();
  const [van, setVan] = useState({ vehicle_id: "", plate: "", driver_phone: "" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState("");

  const run = async (key: string, path: string, body: unknown, done: () => void) => {
    setBusy(key);
    try {
      await api(path, { body });
      done();
      await qc.invalidateQueries({ queryKey: ["vans"] });
    } catch (e) {
      fail(e);
    }
    setBusy("");
  };

  return (
    <Screen testID="vans-screen" title={t("vans_trips")} back>
      {(data?.vans ?? []).map((v) => (
        <Card key={v.id} testID={`van-card-${v.id}`}>
          <Row icon="van-passenger" title={`${v.vehicle_id}${v.plate ? ` · ${v.plate}` : ""}`} subtitle={`${t(`vanrole_${v.role}`)} · ${t(v.trip_active ? "trip_active" : "trip_idle")}`} onPress={v.role === "owner" ? () => router.push({ pathname: "/van/[id]", params: { id: v.id } }) : undefined} testID={`van-open-${v.id}`} />
        </Card>
      ))}
      {data && data.vans.length === 0 ? <T color={colors.muted}>{t("no_vans_yet")}</T> : null}

      <Card>
        <T v="sub">{t("join_with_code")}</T>
        <T v="small" color={colors.muted}>
          {t(user?.role === "driver" ? "join_hint_driver" : "join_hint_family")}
        </T>
        <Field testID="join-code-input" label={t("code")} value={code} onChangeText={(v) => setCode(v.toUpperCase())} autoCapitalize="characters" maxLength={8} />
        <Btn testID="join-code-button" title={t("join")} loading={busy === "join"} disabled={code.trim().length < 4} onPress={() => run("join", "/vans/join", { code }, () => setCode(""))} />
      </Card>

      {user?.role === "parent" ? (
        <Card>
          <T v="sub">{t("register_van")}</T>
          <Field testID="van-vehicle-input" label={t("vehicle_id")} value={van.vehicle_id} onChangeText={(v) => setVan({ ...van, vehicle_id: v })} placeholder={t("vehicle_id_ph")} />
          <Field testID="van-plate-input" label={t("plate")} value={van.plate} onChangeText={(v) => setVan({ ...van, plate: v })} autoCapitalize="characters" />
          <Field testID="van-driver-phone-input" label={t("driver_phone")} value={van.driver_phone} onChangeText={(v) => setVan({ ...van, driver_phone: v })} keyboardType="phone-pad" placeholder="+92 300 1234567" />
          <Btn testID="van-add-button" icon="plus" title={t("register_van")} loading={busy === "add"} disabled={!van.vehicle_id.trim()} onPress={() => run("add", "/vans", van, () => setVan({ vehicle_id: "", plate: "", driver_phone: "" }))} />
        </Card>
      ) : null}
    </Screen>
  );
}
