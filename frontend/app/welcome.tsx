import React, { useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";

import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { Btn, Card, Icon, IconName, Screen, T } from "@/src/ui";

const FAMILY = "https://images.unsplash.com/photo-1622996061359-0da030a44e6b?crop=entropy&cs=srgb&fm=jpg&q=60&w=900";
const HAJJ = "https://images.unsplash.com/photo-1723640321874-c2bd2cead914?crop=entropy&cs=srgb&fm=jpg&q=60&w=900";

const SLIDES: { icon: IconName; title: string; body: string; image?: string }[] = [
  { icon: "map-marker-radius", title: "ob1_title", body: "ob1_body", image: FAMILY },
  { icon: "phone", title: "ob2_title", body: "ob2_body", image: HAJJ },
  { icon: "shield-check", title: "ob3_title", body: "ob3_body" },
];

export default function Welcome() {
  const { t, lang, setLang, setOnboarded } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const [step, setStep] = useState(0);
  const { width } = useWindowDimensions();
  const imageHeight = Math.min(220, Math.max(140, Math.round(width * 0.42)));

  if (step === 0) {
    return (
      <Screen testID="welcome-language-screen">
        <View style={{ alignItems: "center", gap: 12, paddingTop: 32 }}>
          <Icon name="shield-check" size={72} color={colors.brandPrimary} />
          <T v="title" center>
            Arfa Safety
          </T>
          <T center color={colors.muted}>
            Choose your language / اپنی زبان منتخب کریں
          </T>
        </View>
        <Btn testID="lang-en-button" title="English" kind={lang === "en" ? "primary" : "ghost"} onPress={() => setLang("en")} />
        <Btn testID="lang-ur-button" title="اردو" kind={lang === "ur" ? "primary" : "ghost"} onPress={() => setLang("ur")} />
        <Btn testID="welcome-continue-button" title={t("continue")} onPress={() => setStep(1)} />
      </Screen>
    );
  }

  if (step <= SLIDES.length) {
    const s = SLIDES[step - 1];
    return (
      <Screen testID={`welcome-slide-${step}`}>
        {s.image ? <Image source={{ uri: s.image }} style={{ width: "100%", height: imageHeight, borderRadius: 24 }} contentFit="cover" /> : null}
        <Icon name={s.icon} size={56} color={colors.brandPrimary} />
        <T v="title">{t(s.title)}</T>
        <T v="sub" style={{ fontWeight: "400" }}>
          {t(s.body)}
        </T>
        <Btn testID="welcome-next-button" title={t("continue")} onPress={() => setStep(step + 1)} />
        <Btn testID="welcome-back-button" title={t("back")} kind="ghost" onPress={() => setStep(step - 1)} />
      </Screen>
    );
  }

  const done = async (to: "/register" | "/login") => {
    await setOnboarded();
    router.replace(to);
  };
  return (
    <Screen testID="welcome-consent-screen">
      <T v="title">{t("consent_title")}</T>
      <Card>
        <T>{t("consent_body")}</T>
      </Card>
      <Card style={{ backgroundColor: colors.brandTertiary }}>
        <T color={colors.onBrandTertiary}>{t("limits_note")}</T>
      </Card>
      <Btn testID="consent-privacy-link" kind="ghost" icon="file-document-outline" title={t("privacy_policy")} onPress={() => router.push("/legal")} />
      <Btn testID="consent-agree-button" title={t("consent_agree")} onPress={() => done("/register")} />
      <Btn testID="consent-login-button" kind="ghost" title={t("have_account")} onPress={() => done("/login")} />
    </Screen>
  );
}
