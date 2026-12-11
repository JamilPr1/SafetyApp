import React, { useState } from "react";
import { Share, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useFail, useFamily } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { Btn, Card, Field, fmtTime, Row, Screen, T, useDialog } from "@/src/ui";

export default function Family() {
  const { user } = useAuth();
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const dialog = useDialog();
  const fail = useFail();
  const { data } = useFamily();
  const family = data?.family;
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState("");

  const run = async (key: string, path: string, method: string, body?: unknown) => {
    setBusy(key);
    try {
      const res = await api(path, { method, body });
      qc.setQueryData(["family"], res);
      await qc.invalidateQueries({ queryKey: ["children"] });
    } catch (e) {
      fail(e);
    }
    setBusy("");
  };

  if (user?.role === "child") {
    return (
      <Screen testID="family-screen" title={t("my_family")} back>
        <Card>
          <T>{t("child_locked")}</T>
        </Card>
      </Screen>
    );
  }

  if (!family) {
    return (
      <Screen testID="family-screen" title={t("my_family")} back>
        <Card>
          <T v="sub">{t("create_family")}</T>
          <T v="small" color={colors.muted}>{t("create_family_hint")}</T>
          <Field testID="family-name-input" label={t("family_name")} value={name} onChangeText={setName} placeholder={t("family_name_ph")} />
          <Btn testID="family-create-button" title={t("create_family")} loading={busy === "create"} disabled={!name.trim()} onPress={() => run("create", "/family", "POST", { name })} />
        </Card>
        <Card>
          <T v="sub">{t("join_family")}</T>
          <T v="small" color={colors.muted}>{t("join_family_hint")}</T>
          <Field testID="family-code-input" label={t("family_code")} value={code} onChangeText={(v) => setCode(v.toUpperCase())} autoCapitalize="characters" maxLength={8} />
          <Btn testID="family-join-button" title={t("join")} loading={busy === "join"} disabled={code.trim().length < 4} onPress={() => run("join", "/family/join", "POST", { code })} />
        </Card>
      </Screen>
    );
  }

  const leave = async () => {
    const body = family.is_owner ? t("leave_family_owner") : t("leave_family_body");
    if (!(await dialog.confirm(t("leave_family"), body, { ok: t("leave_family"), danger: true }))) return;
    run("leave", "/family/leave", "POST");
  };
  const roleOf = (m: any) => t(m.is_owner ? "family_role_owner" : m.is_admin ? "family_role_admin" : "family_role_member");
  const placeOf = (m: any) => {
    if (m.location) return t("last_seen", { time: fmtTime(m.location.ts) });
    if (m.sharing) return t("location_waiting");
    if (m.requested) return t("location_requested_note");
    return t("location_off");
  };

  return (
    <Screen testID="family-screen" title={family.name} back>
      <Card>
        <T v="sub">{t(family.is_owner ? "family_role_owner" : family.is_admin ? "family_role_admin" : "family_role_member")}</T>
        <T v="small" color={colors.muted}>{t("family_children_note")}</T>
        {family.is_admin ? <Btn testID="family-children-button" kind="secondary" title={t("open_children")} onPress={() => router.push("/children")} /> : null}
      </Card>
      {family.is_admin && family.join_code ? (
        <Card>
          <T v="sub">{t("family_code")}</T>
          <T v="small" color={colors.muted}>{t("family_code_hint")}</T>
          <T v="title" testID="family-join-code" style={{ letterSpacing: 4 }}>{family.join_code}</T>
          <Btn testID="family-share-code" kind="secondary" title={t("share")} onPress={() => Share.share({ message: `${family.name}: ${family.join_code}` }).catch(() => {})} />
        </Card>
      ) : null}
      <Card>
        <T v="sub">{t("members_count", { n: family.members.length })}</T>
        <T v="small" color={colors.muted}>{t("family_track_note")}</T>
        {family.is_owner && family.members.some((m: any) => !m.is_admin) ? <T v="small" color={colors.muted}>{t("make_admin_hint")}</T> : null}
        {family.members.map((m: any) => (
          <View key={m.id} style={{ gap: 8 }}>
            <Row testID={`family-member-${m.id}`} icon="account-circle" title={m.name} subtitle={`${roleOf(m)} · ${placeOf(m)}`} />
            {family.is_admin && m.id !== user?.id && !m.sharing ? (
              <Btn testID={`family-locate-${m.id}`} kind="secondary" title={t("request_location")} loading={busy === `loc${m.id}`} onPress={() => run(`loc${m.id}`, `/family/members/${m.id}/location`, "POST")} />
            ) : null}
            {family.is_owner && !m.is_owner ? (
              <Btn
                testID={`family-admin-${m.id}`}
                kind="secondary"
                title={t(m.is_admin ? "remove_admin" : "make_admin")}
                loading={busy === m.id}
                onPress={() => run(m.id, `/family/members/${m.id}/admin`, "POST", { admin: !m.is_admin })}
              />
            ) : null}
            {family.is_admin && !m.is_owner && (family.is_owner || !m.is_admin) ? (
              <Btn testID={`family-remove-${m.id}`} kind="ghost" title={t("remove")} onPress={() => run("rm" + m.id, `/family/members/${m.id}`, "DELETE")} />
            ) : null}
          </View>
        ))}
      </Card>
      <Btn testID="family-umrah-button" kind="ghost" title={t("service_umrah")} onPress={() => router.push("/services")} />
      <Btn testID="family-leave-button" kind="ghost" title={t("leave_family")} loading={busy === "leave"} onPress={leave} />
    </Screen>
  );
}
