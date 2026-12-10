import React from "react";
import { Linking, Pressable, useWindowDimensions, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { useRouter } from "expo-router";

import { useI18n } from "@/src/i18n";
import { ANDROID_STORE_URL, IOS_STORE_URL } from "@/src/stores";
import { useTheme } from "@/src/theme";
import { Btn, Card, Icon, IconName, Screen, T } from "@/src/ui";

const FEATURES: { icon: IconName; title: string; body: string }[] = [
  { icon: "van-passenger", title: "land_van", body: "land_van_body" },
  { icon: "mosque", title: "land_umrah", body: "land_umrah_body" },
  { icon: "alert-octagon", title: "land_sos", body: "land_sos_body" },
];

function StoreCard({ title, url, testID }: { title: string; url: string; testID: string }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const open = () => Linking.openURL(url).catch(() => {});
  return (
    <Card style={{ flexGrow: 1, flexBasis: 200, alignItems: "center", gap: 12 }}>
      <T bold>{title}</T>
      <Pressable testID={testID} accessibilityRole="link" accessibilityLabel={title} onPress={open} style={{ padding: 10, backgroundColor: "#FFFFFF", borderRadius: 12 }}>
        <QRCode value={url} size={132} />
      </Pressable>
      <T v="small" color={colors.muted} center>
        {t("land_scan")}
      </T>
      <Btn testID={`${testID}-button`} kind="secondary" icon="download" title={title} onPress={open} />
    </Card>
  );
}

export function Landing() {
  const { t, lang, setLang } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const sideBySide = width >= 720;

  return (
    <Screen testID="landing-screen" wide>
      <View style={{ alignItems: "center", gap: 12, paddingTop: 12 }}>
        <Icon name="shield-check" size={64} color={colors.brandPrimary} />
        <T v="title" center>
          Arfa Safety
        </T>
        <T center color={colors.muted}>
          {t("land_tagline")}
        </T>
      </View>
      <View style={{ flexDirection: "row", justifyContent: "center", gap: 8 }}>
        <Btn testID="landing-lang-en" title="English" kind={lang === "en" ? "primary" : "ghost"} onPress={() => setLang("en")} />
        <Btn testID="landing-lang-ur" title="اردو" kind={lang === "ur" ? "primary" : "ghost"} onPress={() => setLang("ur")} />
      </View>
      {FEATURES.map((f) => (
        <Card key={f.title}>
          <View style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
            <Icon name={f.icon} size={28} color={colors.brandPrimary} />
            <View style={{ flex: 1, gap: 4 }}>
              <T bold>{t(f.title)}</T>
              <T v="small" color={colors.muted}>
                {t(f.body)}
              </T>
            </View>
          </View>
        </Card>
      ))}
      <T center color={colors.muted}>
        {t("land_stores_note")}
      </T>
      <View style={{ flexDirection: sideBySide ? "row" : "column", gap: 12, width: "100%" }}>
        <StoreCard testID="landing-android" title={t("land_android")} url={ANDROID_STORE_URL} />
        <StoreCard testID="landing-ios" title={t("land_ios")} url={IOS_STORE_URL} />
      </View>
      <Btn testID="landing-open-button" title={t("land_open")} onPress={() => router.push("/welcome")} />
    </Screen>
  );
}
