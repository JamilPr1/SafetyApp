import React from "react";
import { Linking, View } from "react-native";
import { useRouter } from "expo-router";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useFail } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { Card, Chip, Row, Screen, T, useDialog } from "@/src/ui";

export default function Settings() {
  const { user, signOut } = useAuth();
  const { t, lang, setLang } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const dialog = useDialog();
  const fail = useFail();

  const deleteData = async () => {
    if (!(await dialog.confirm(t("delete_title"), t("delete_body"), { ok: t("delete_confirm"), danger: true }))) return;
    try {
      await api("/me", { method: "DELETE" });
      await signOut();
    } catch (e) {
      fail(e);
    }
  };
  const call = (n: string) => Linking.openURL(`tel:${n}`).catch(() => {});

  if (user?.role === "child") {
    return (
      <Screen testID="settings-screen" title={t("tab_settings")} profile>
        <Card>
          <T v="sub">{user.name}</T>
          <T color={colors.muted}>{t("child_locked")}</T>
        </Card>
        <Card>
          <T bold>{t("language")}</T>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Chip testID="settings-lang-en" title="English" active={lang === "en"} onPress={() => setLang("en")} />
            <Chip testID="settings-lang-ur" title="اردو" active={lang === "ur"} onPress={() => setLang("ur")} />
          </View>
        </Card>
        <Card>
          <T bold>{t("emergency_numbers")}</T>
          <Row testID="settings-call-15" icon="phone" title={`${t("pk_police")} — 15`} onPress={() => call("15")} />
          <Row testID="settings-call-1122" icon="phone" title={`${t("pk_rescue")} — 1122`} onPress={() => call("1122")} />
          <Row testID="settings-call-999" icon="phone" title={`${t("sa_police")} — 999`} onPress={() => call("999")} />
          <Row testID="settings-call-998" icon="phone" title={`${t("sa_civil")} — 998`} onPress={() => call("998")} />
        </Card>
        <Card>
          <Row testID="settings-logout" icon="logout" title={t("logout")} onPress={signOut} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen testID="settings-screen" title={t("tab_settings")} profile>
      <Card>
        <T v="sub">{user?.name}</T>
        <T v="small" color={colors.muted}>
          {user?.email} · {t(`role_${user?.role}`)}
        </T>
      </Card>
      <Card>
        <T bold>{t("language")}</T>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Chip testID="settings-lang-en" title="English" active={lang === "en"} onPress={() => setLang("en")} />
          <Chip testID="settings-lang-ur" title="اردو" active={lang === "ur"} onPress={() => setLang("ur")} />
        </View>
      </Card>
      <Card>
        <Row testID="settings-profile" icon="card-account-details" title={t("profile_medical")} onPress={() => router.push("/profile")} />
        <Row testID="settings-family" icon="account-group" title={t("my_family")} subtitle={t("my_family_hint")} onPress={() => router.push("/family")} />
        <Row testID="settings-children" icon="human-child" title={t("my_children")} onPress={() => router.push("/children")} />
        <Row testID="settings-vans" icon="van-passenger" title={t("vans_trips")} subtitle={t("vans_trips_hint")} onPress={() => router.push("/vans")} />
        <Row testID="settings-services" icon="shield-check" title={t("services_title")} subtitle={t("seats_free_note")} onPress={() => router.push("/services")} />
      </Card>
      <Card>
        <T bold>{t("emergency_numbers")}</T>
        <Row testID="settings-call-15" icon="phone" title={`${t("pk_police")} — 15`} onPress={() => call("15")} />
        <Row testID="settings-call-1122" icon="phone" title={`${t("pk_rescue")} — 1122`} onPress={() => call("1122")} />
        <Row testID="settings-call-999" icon="phone" title={`${t("sa_police")} — 999`} onPress={() => call("999")} />
        <Row testID="settings-call-998" icon="phone" title={`${t("sa_civil")} — 998`} onPress={() => call("998")} />
      </Card>
      <Card style={{ backgroundColor: colors.brandTertiary }}>
        <T color={colors.onBrandTertiary}>{t("limits_note")}</T>
      </Card>
      <Card>
        <Row testID="settings-legal" icon="file-document-outline" title={t("privacy_terms")} onPress={() => router.push("/legal")} />
        <Row testID="settings-logout" icon="logout" title={t("logout")} onPress={signOut} />
        <Row testID="settings-delete-data" icon="delete-outline" danger title={t("delete_title")} subtitle={t("delete_hint")} onPress={deleteData} />
      </Card>
    </Screen>
  );
}
