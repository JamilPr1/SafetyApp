import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";

import { ApiError } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";
import { Btn, Card, Field, Icon, Screen, T } from "@/src/ui";

export default function Login() {
  const { signIn } = useAuth();
  const { t, lang, setLang } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [managed, setManaged] = useState(false);
  useEffect(() => {
    storage.getItem("managed_device", false).then((v) => setManaged(v === true));
  }, []);

  const submit = async () => {
    setError("");
    setBusy(true);
    try {
      const clean = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
        setError(t("email_invalid"));
        setBusy(false);
        return;
      }
      await signIn(clean, password);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("no_connection"));
      setBusy(false);
    }
  };

  return (
    <Screen testID="login-screen">
      <View style={{ alignItems: "center", gap: 8, paddingTop: 24 }}>
        <Icon name="shield-check" size={64} color={colors.brandPrimary} />
        <T v="title" center>
          {t("login_title")}
        </T>
      </View>
      {managed ? (
        <Card>
          <T testID="login-managed-note">{t("managed_device_block")}</T>
          <Btn testID="login-child-link" title={t("child_login_link")} onPress={() => router.push("/child-login")} />
        </Card>
      ) : null}
      {managed ? null : <Field testID="login-email-input" label={t("email")} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" inputMode="email" textContentType="emailAddress" />}
      {managed ? null : <Field testID="login-password-input" label={t("password")} value={password} onChangeText={setPassword} secureTextEntry onSubmitEditing={submit} />}
      {error ? (
        <T testID="login-error" color={colors.error}>
          {error}
        </T>
      ) : null}
      {managed ? null : <Btn testID="login-submit-button" title={t("login")} loading={busy} disabled={!email || !password} onPress={submit} />}
      {managed ? null : <Btn testID="login-forgot-button" kind="ghost" title={t("forgot_password")} onPress={() => router.push("/forgot")} />}
      {managed ? null : <Btn testID="login-register-link" kind="ghost" title={t("create_account")} onPress={() => router.replace("/register")} />}
      {managed ? null : <Btn testID="login-child-link" kind="ghost" title={t("child_login_link")} onPress={() => router.push("/child-login")} />}
      <Btn testID="login-language-button" kind="ghost" icon="translate" title={lang === "en" ? "اردو" : "English"} onPress={() => setLang(lang === "en" ? "ur" : "en")} />
    </Screen>
  );
}
