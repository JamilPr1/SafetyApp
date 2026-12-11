import React, { useCallback, useRef } from "react";
import { Linking, Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import QRCode from "react-native-qrcode-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";

import { APK_REMOTE, downloadApk } from "@/src/apk";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { Btn, Icon, T } from "@/src/ui";

const hero = require("../assets/images/landing/hero.jpg");
const umrah = require("../assets/images/landing/umrah.jpg");
const family = require("../assets/images/landing/family.jpg");
const driver = require("../assets/images/landing/driver.jpg");
const offerVan = require("../assets/images/landing/offer-van.jpg");
const offerUmrah = require("../assets/images/landing/offer-umrah.jpg");
const offerSos = require("../assets/images/landing/offer-sos.jpg");
const offerMonitor = require("../assets/images/landing/offer-monitor.jpg");
const mark = require("../assets/images/landing/mark.png");

const STORIES = [
  { photo: driver, title: "land_story1_title", feel: "land_story1_feel", offer: "land_story1_offer" },
  { photo: umrah, title: "land_story2_title", feel: "land_story2_feel", offer: "land_story2_offer" },
  { photo: family, title: "land_story3_title", feel: "land_story3_feel", offer: "land_story3_offer" },
] as const;

const OFFERS = [
  { photo: offerVan, title: "land_van", body: "land_van_body" },
  { photo: offerUmrah, title: "land_umrah", body: "land_umrah_body" },
  { photo: offerSos, title: "land_sos", body: "land_sos_body" },
  { photo: offerMonitor, title: "land_pro_title", body: "land_pro_body" },
] as const;

function StoreCard({ title, url, testID, onPress, soon }: { title: string; url?: string; testID: string; onPress?: () => void; soon?: boolean }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  if (soon) {
    return (
      <View style={{ flexGrow: 1, flexBasis: 220, alignItems: "center", gap: 12, backgroundColor: colors.surfaceSecondary, borderRadius: 24, padding: 20 }}>
        <T bold>{title}</T>
        <T v="small" color={colors.muted} center>
          {t("land_ios_soon_body")}
        </T>
        <Btn testID={`${testID}-button`} kind="secondary" title={t("land_ios_soon")} disabled />
      </View>
    );
  }
  const open = () => (onPress ? onPress() : url ? Linking.openURL(url).catch(() => {}) : undefined);
  return (
    <View style={{ flexGrow: 1, flexBasis: 220, alignItems: "center", gap: 12, backgroundColor: colors.surfaceSecondary, borderRadius: 24, padding: 20 }}>
      <T bold>{title}</T>
      <Pressable testID={testID} accessibilityRole="link" accessibilityLabel={title} onPress={open} style={{ padding: 10, backgroundColor: "#FFFFFF", borderRadius: 12 }}>
        <QRCode value={url} size={132} />
      </Pressable>
      <T v="small" color={colors.muted} center>
        {t("land_scan")}
      </T>
      <Btn testID={`${testID}-button`} kind="secondary" icon="download" title={title} onPress={open} />
    </View>
  );
}

export function Landing() {
  const { t, lang, rtl, setLang } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= 960;
  const showNav = width >= 1100;
  const scroll = useRef<ScrollView>(null);
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "web" || typeof document === "undefined") return;
      const id = "adsbygoogle-js";
      if (!document.getElementById(id)) {
        const script = document.createElement("script");
        script.id = id;
        script.async = true;
        script.dataset.arfaAds = "landing";
        script.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6342089266816059";
        script.crossOrigin = "anonymous";
        document.head.appendChild(script);
      }
      return () => {
        document.getElementById(id)?.remove();
        document
          .querySelectorAll(".google-auto-placed, ins.adsbygoogle, iframe[id^='google_ads_iframe'], iframe[id^='aswift_'], iframe[src*='doubleclick.net'], iframe[src*='googlesyndication.com'], iframe[src*='recaptcha']")
          .forEach((node) => node.remove());
      };
    }, []),
  );
  const spots = useRef({ stories: 0, offer: 0, download: 0 });
  const pad = width < 380 ? 16 : 28;
  const headline = lang === "ur" ? 30 : wide ? 52 : 36;

  const jump = (key: keyof typeof spots.current) => scroll.current?.scrollTo({ y: spots.current[key], animated: true });

  return (
    <SafeAreaView testID="landing-screen" edges={["top"]} style={{ flex: 1, backgroundColor: colors.surface, direction: rtl ? "rtl" : "ltr" }}>
      <View style={{ width: "100%", maxWidth: 1120, alignSelf: "center", paddingHorizontal: pad, paddingVertical: 8, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        <Image source={mark} style={{ width: 40, height: 40, borderRadius: 10 }} contentFit="cover" />
        <T bold style={{ flexGrow: 1 }}>
          Arfa Safety
        </T>
        {showNav ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Btn kind="ghost" title={t("land_nav_stories")} onPress={() => jump("stories")} />
            <Btn kind="ghost" title={t("land_nav_offer")} onPress={() => jump("offer")} />
            <Btn kind="ghost" title={t("land_nav_get")} onPress={() => jump("download")} />
          </View>
        ) : null}
        <Btn testID="landing-header-login" kind="ghost" title={t("land_login")} onPress={() => router.push("/login")} />
        <Btn testID="landing-lang-en" title="English" kind={lang === "en" ? "primary" : "ghost"} onPress={() => setLang("en")} />
        <Btn testID="landing-lang-ur" title="اردو" kind={lang === "ur" ? "primary" : "ghost"} onPress={() => setLang("ur")} />
      </View>
      <ScrollView ref={scroll} contentContainerStyle={{ paddingBottom: 64 }}>
        <View style={{ width: "100%", maxWidth: 1120, alignSelf: "center", paddingHorizontal: pad, paddingTop: 12, gap: 28 }}>
          <View style={{ flexDirection: wide ? "row" : "column", gap: 28, alignItems: wide ? "center" : "stretch" }}>
            <View style={{ flex: 1, gap: 16 }}>
              <T v="small" bold color={colors.brandPrimary}>
                {t("land_kicker")}
              </T>
              <T style={{ fontSize: headline, lineHeight: Math.round(headline * (lang === "ur" ? 1.8 : 1.15)), fontWeight: "700" }}>{t("land_hero_title")}</T>
              <T v="sub" style={{ fontWeight: "400" }} color={colors.muted}>
                {t("land_hero_body")}
              </T>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                <Btn testID="landing-login-button" title={t("land_login")} onPress={() => router.push("/login")} />
                <Btn testID="landing-download-jump" kind="secondary" icon="download" title={t("land_download")} onPress={() => void downloadApk()} />
                <Btn testID="landing-open-button" kind="ghost" title={t("land_open")} onPress={() => router.push("/welcome")} />
              </View>
            </View>
            <View style={{ flex: wide ? 1 : undefined, width: wide ? undefined : "100%", minWidth: wide ? 300 : undefined, height: wide ? 480 : 280, borderRadius: 28, overflow: "hidden" }}>
              <Image source={hero} accessibilityLabel={t("land_story1_title")} style={{ width: "100%", height: "100%" }} contentFit="cover" />
            </View>
          </View>

          <View onLayout={(e) => (spots.current.stories = e.nativeEvent.layout.y)} style={{ gap: 28, paddingTop: 24 }}>
            <T style={{ fontSize: lang === "ur" ? 26 : 34, fontWeight: "700", lineHeight: lang === "ur" ? 48 : 40 }}>{t("land_familiar")}</T>
            {STORIES.map((story) => (
              <View key={story.title} style={{ flexDirection: wide ? "row" : "column", gap: 20, alignItems: wide ? "center" : "stretch", backgroundColor: colors.surfaceSecondary, borderRadius: 28, overflow: "hidden" }}>
                <Image source={story.photo} style={{ width: wide ? 340 : "100%", height: wide ? 380 : 240 }} contentFit="cover" />
                <View style={{ flex: 1, gap: 12, padding: wide ? 28 : 18, paddingTop: wide ? 28 : 4 }}>
                  <T style={{ fontSize: lang === "ur" ? 24 : 28, fontWeight: "700", lineHeight: lang === "ur" ? 44 : 34 }}>{t(story.title)}</T>
                  <T color={colors.onSurface}>{t(story.feel)}</T>
                  <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
                    <Icon name="shield-check" size={22} color={colors.brandPrimary} />
                    <T style={{ flex: 1 }} color={colors.brandPrimary}>
                      {t(story.offer)}
                    </T>
                  </View>
                </View>
              </View>
            ))}
          </View>

          <View onLayout={(e) => (spots.current.offer = e.nativeEvent.layout.y)} style={{ gap: 16, paddingTop: 12 }}>
            <T style={{ fontSize: lang === "ur" ? 26 : 34, fontWeight: "700", lineHeight: lang === "ur" ? 48 : 40 }}>{t("land_offer_title")}</T>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
              {OFFERS.map((item) => (
                <View key={item.title} style={{ flexGrow: 1, flexBasis: wide ? 460 : "100%", backgroundColor: colors.surfaceSecondary, borderRadius: 24, overflow: "hidden" }}>
                  <Image source={item.photo} style={{ width: "100%", height: 200 }} contentFit="cover" />
                  <View style={{ gap: 8, padding: 18 }}>
                    <T v="sub">{t(item.title)}</T>
                    <T color={colors.muted}>{t(item.body)}</T>
                  </View>
                </View>
              ))}
            </View>
          </View>

          <View style={{ gap: 12, paddingTop: 8 }}>
            <T style={{ fontSize: lang === "ur" ? 26 : 34, fontWeight: "700", lineHeight: lang === "ur" ? 48 : 40 }}>{t("land_steps_title")}</T>
            {(["land_step1", "land_step2", "land_step3"] as const).map((key, i) => (
              <View key={key} style={{ flexDirection: "row", gap: 14, alignItems: "center", backgroundColor: colors.surfaceSecondary, borderRadius: 20, padding: 16 }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.brandPrimary, alignItems: "center", justifyContent: "center" }}>
                  <T bold color={colors.onBrandPrimary}>
                    {i + 1}
                  </T>
                </View>
                <T style={{ flex: 1 }}>{t(key)}</T>
              </View>
            ))}
          </View>
        </View>

        <View onLayout={(e) => (spots.current.download = e.nativeEvent.layout.y)} style={{ marginTop: 36, backgroundColor: colors.surfaceSecondary, paddingVertical: 36 }}>
          <View style={{ width: "100%", maxWidth: 1120, alignSelf: "center", paddingHorizontal: pad, gap: 16 }}>
            <T style={{ fontSize: lang === "ur" ? 26 : 34, fontWeight: "700", lineHeight: lang === "ur" ? 48 : 40 }}>{t("land_choice_title")}</T>
            <T color={colors.muted}>{t("land_choice_body")}</T>
            <View style={{ flexDirection: wide ? "row" : "column", gap: 16 }}>
              <StoreCard testID="landing-android" title={t("land_android")} url={APK_REMOTE} onPress={() => void downloadApk()} />
              <StoreCard testID="landing-ios" title={t("land_ios")} soon />
            </View>
            <Btn testID="landing-login-footer" title={t("land_login")} onPress={() => router.push("/login")} />
            <Btn testID="landing-open-footer" kind="secondary" title={t("land_open")} onPress={() => router.push("/welcome")} />
            <T v="small" color={colors.muted}>
              {t("land_fine")}
            </T>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
