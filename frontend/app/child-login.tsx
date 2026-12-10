import React, { useState } from "react";
import { useRouter } from "expo-router";

import { ApiError } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { Btn, Field, Screen, T } from "@/src/ui";

export default function ChildLogin() {
  const { signInChild } = useAuth();
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError("");
    setBusy(true);
    try {
      await signInChild(code, password);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("no_connection"));
      setBusy(false);
    }
  };

  return (
    <Screen testID="child-login-screen" title={t("child_login_title")} back>
      <T color={colors.muted}>{t("child_login_body")}</T>
      <Field testID="child-login-code" label={t("child_code")} value={code} onChangeText={(v) => setCode(v.toUpperCase())} autoCapitalize="characters" maxLength={8} />
      <Field testID="child-login-password" label={t("password")} value={password} onChangeText={setPassword} secureTextEntry />
      {error ? (
        <T testID="child-login-error" color={colors.error}>
          {error}
        </T>
      ) : null}
      <Btn testID="child-login-submit" title={t("login")} loading={busy} disabled={code.trim().length < 4 || password.length < 8} onPress={submit} />
      <Btn testID="child-login-back" kind="ghost" title={t("have_account")} onPress={() => router.replace("/login")} />
    </Screen>
  );
}
