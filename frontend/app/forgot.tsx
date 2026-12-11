import React, { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";

import { ApiError, api } from "@/src/api";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { Btn, Field, Icon, Screen, T } from "@/src/ui";

export default function Forgot() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState(false);
  const [channel, setChannel] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const ask = async () => {
    const clean = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setError(t("email_invalid"));
      return;
    }
    setError("");
    setBusy(true);
    try {
      const res = await api<{ ok: boolean; channel?: string }>("/auth/forgot", { method: "POST", body: { email: clean } });
      setEmail(clean);
      setChannel(res.channel || "none");
      setSent(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("no_connection"));
    }
    setBusy(false);
  };

  const reset = async () => {
    if (password.length < 8) {
      setError(t("password_short"));
      return;
    }
    setError("");
    setBusy(true);
    try {
      await api("/auth/reset", { method: "POST", body: { email, code: code.trim(), password } });
      router.replace("/login");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("no_connection"));
      setBusy(false);
    }
  };

  return (
    <Screen testID="forgot-screen">
      <View style={{ alignItems: "center", gap: 8, paddingTop: 24 }}>
        <Icon name="shield-check" size={64} color={colors.brandPrimary} />
        <T v="title" center>
          {t("forgot_title")}
        </T>
      </View>
      <T color={colors.muted}>{t(!sent ? "forgot_body" : channel === "email" ? "forgot_sent" : "forgot_unavailable")}</T>
      {sent ? null : <Field testID="forgot-email-input" label={t("email")} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" inputMode="email" />}
      {sent && channel === "email" ? <Field testID="forgot-code-input" label={t("forgot_code")} value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" /> : null}
      {sent && channel === "email" ? <Field testID="forgot-password-input" label={t("new_password")} value={password} onChangeText={setPassword} secureTextEntry /> : null}
      {error ? (
        <T testID="forgot-error" color={colors.error}>
          {error}
        </T>
      ) : null}
      {sent && channel === "email" ? (
        <Btn testID="forgot-reset-button" title={t("reset_password")} loading={busy} disabled={code.trim().length < 6 || password.length < 8} onPress={reset} />
      ) : sent ? null : (
        <Btn testID="forgot-send-button" title={t("forgot_password")} loading={busy} disabled={!email} onPress={ask} />
      )}
      <Btn testID="forgot-back-button" kind="ghost" title={t("login")} onPress={() => router.replace("/login")} />
    </Screen>
  );
}
