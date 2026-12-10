import React, { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";

import { ApiError } from "@/src/api";
import { Role, useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";
import { Btn, Card, Field, Icon, IconName, Screen, T } from "@/src/ui";

const ROLES: { role: Extract<Role, "parent" | "driver">; icon: IconName }[] = [
  { role: "parent", icon: "account-child" },
  { role: "driver", icon: "van-passenger" },
];

export default function Register() {
  const { register } = useAuth();
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "" });
  const [role, setRole] = useState<Role>("parent");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [managed, setManaged] = useState(false);
  useEffect(() => {
    storage.getItem("managed_device", false).then((v) => setManaged(v === true));
  }, []);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setError("");
    if (form.password.length < 8) return setError(t("password_short"));
    setBusy(true);
    try {
      const email = form.email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setError(t("email_invalid"));
        setBusy(false);
        return;
      }
      await register({ ...form, name: form.name.trim(), email, role, consent });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("no_connection"));
      setBusy(false);
    }
  };

  if (managed) {
    return (
      <Screen testID="register-screen" title={t("create_account")}>
        <Card>
          <T testID="register-managed-note">{t("managed_device_block")}</T>
          <Btn testID="register-child-link" title={t("child_login_link")} onPress={() => router.replace("/child-login")} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen testID="register-screen" title={t("create_account")}>
      <T color={colors.muted}>{t("choose_role")}</T>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {ROLES.map(({ role: r, icon }) => {
          const on = role === r;
          return (
            <Pressable
              key={r}
              testID={`role-${r}-button`}
              onPress={() => setRole(r)}
              style={{ flexGrow: 1, flexBasis: 140, minHeight: 96, borderRadius: 16, borderWidth: 2, alignItems: "center", justifyContent: "center", gap: 4, padding: 8, borderColor: on ? colors.brandPrimary : colors.border, backgroundColor: on ? colors.brandTertiary : colors.surface }}
            >
              <Icon name={icon} size={32} color={on ? colors.onBrandTertiary : colors.muted} />
              <T v="small" bold center color={on ? colors.onBrandTertiary : colors.onSurface}>
                {t(`role_${r}`)}
              </T>
            </Pressable>
          );
        })}
      </View>
      <T v="small" color={colors.muted}>
        {t(`role_${role}_hint`)}
      </T>
      <Field testID="register-name-input" label={t("full_name")} value={form.name} onChangeText={set("name")} />
      <Field testID="register-email-input" label={t("email")} value={form.email} onChangeText={set("email")} autoCapitalize="none" keyboardType="email-address" />
      <Field testID="register-phone-input" label={t("phone_optional")} value={form.phone} onChangeText={set("phone")} keyboardType="phone-pad" placeholder="+92 300 1234567" />
      <Field testID="register-password-input" label={t("password_hint")} value={form.password} onChangeText={set("password")} secureTextEntry />
      <Pressable testID="register-consent-checkbox" accessibilityRole="checkbox" onPress={() => setConsent(!consent)} style={{ flexDirection: "row", gap: 12, alignItems: "center", minHeight: 48 }}>
        <Icon name={consent ? "checkbox-marked" : "checkbox-blank-outline"} size={30} color={colors.brandPrimary} />
        <T style={{ flex: 1 }}>{t("consent_check")}</T>
      </Pressable>
      <Btn testID="register-privacy-link" kind="ghost" icon="file-document-outline" title={t("privacy_policy")} onPress={() => router.push("/legal")} />
      {error ? (
        <T testID="register-error" color={colors.error}>
          {error}
        </T>
      ) : null}
      <Btn testID="register-submit-button" title={t("create_account")} loading={busy} disabled={!consent || !form.name.trim() || !form.email || !form.password} onPress={submit} />
      <Btn testID="register-login-link" kind="ghost" title={t("have_account")} onPress={() => router.replace("/login")} />
    </Screen>
  );
}
