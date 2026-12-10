// Shared building blocks: themed text, buttons, inputs, screen frame and in-app dialogs.
import React, { createContext, PropsWithChildren, ReactNode, useCallback, useContext, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleProp, Text, TextInput, TextInputProps, TextProps, TextStyle, useWindowDimensions, View, ViewStyle } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { MaterialDesignIcons as Icon } from "@react-native-vector-icons/material-design-icons";

import { useOffline } from "@/src/api";
import { useI18n } from "@/src/i18n";
import { makeStyles, useTheme } from "@/src/theme";

export { Icon };
export type IconName = React.ComponentProps<typeof Icon>["name"];

const SIZES = { title: 28, h: 22, sub: 18, body: 16, small: 14 };

type TProps = TextProps & { v?: keyof typeof SIZES; color?: string; center?: boolean; bold?: boolean };

export function T({ v = "body", color, center, bold, style, ...rest }: TProps) {
  const { colors } = useTheme();
  const { rtl, lang } = useI18n();
  const size = SIZES[v];
  const ur = lang === "ur";
  const base: TextStyle = {
    color: color ?? colors.onSurface,
    fontSize: size,
    fontFamily: ur ? "NotoNastaliqUrdu" : "PlusJakartaSans",
    fontWeight: bold || v === "title" || v === "h" || v === "sub" ? "700" : "400",
    lineHeight: Math.round(size * (ur ? 2.2 : 1.4)), // Nastaliq needs tall lines or it is clipped
    textAlign: center ? "center" : rtl ? "right" : "left",
    writingDirection: rtl ? "rtl" : "ltr",
  };
  return <Text {...rest} style={[base, style]} />;
}

const useStyles = makeStyles((c) => ({
  btn: { minHeight: 52, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  input: { minHeight: 52, borderRadius: 12, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface, color: c.onSurface, paddingHorizontal: 14, fontSize: 16 },
  card: { backgroundColor: c.surfaceSecondary, borderRadius: 16, padding: 16, gap: 8 },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  header: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16 },
  iconBtn: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 24 },
  chip: { minHeight: 48, paddingHorizontal: 16, borderRadius: 999, justifyContent: "center", borderWidth: 1 },
  banner: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.warning, paddingHorizontal: 16, paddingVertical: 8 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", padding: 24 },
  dialog: { backgroundColor: c.surface, borderRadius: 24, padding: 24, gap: 12 },
}));

type BtnProps = { title: string; onPress?: () => void; kind?: "primary" | "secondary" | "danger" | "ghost"; icon?: IconName; loading?: boolean; disabled?: boolean; testID?: string; style?: StyleProp<ViewStyle> };

export function Btn({ title, onPress, kind = "primary", icon, loading, disabled, testID, style }: BtnProps) {
  const { colors } = useTheme();
  const s = useStyles();
  const [bg, fg] = {
    primary: [colors.brandPrimary, colors.onBrandPrimary],
    secondary: [colors.brandTertiary, colors.onBrandTertiary],
    danger: [colors.sos, colors.onSos],
    ghost: ["transparent", colors.brandPrimary],
  }[kind];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }, kind === "ghost" && { borderWidth: 1, borderColor: colors.borderStrong }, style]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={22} color={fg} /> : null}
      <T bold color={fg} center style={{ flexShrink: 1 }}>
        {title}
      </T>
    </Pressable>
  );
}

export function Field({ label, style, ...rest }: TextInputProps & { label: string }) {
  const { colors } = useTheme();
  const { rtl } = useI18n();
  const s = useStyles();
  return (
    <View style={{ gap: 4 }}>
      <T v="small" color={colors.onSurfaceSecondary}>
        {label}
      </T>
      <TextInput placeholderTextColor={colors.muted} {...rest} style={[s.input, { textAlign: rtl ? "right" : "left" }, style]} />
    </View>
  );
}

export function Card({ children, style, testID }: PropsWithChildren<{ style?: StyleProp<ViewStyle>; testID?: string }>) {
  const s = useStyles();
  return (
    <View testID={testID} style={[s.card, style]}>
      {children}
    </View>
  );
}

export function Chip({ title, active, onPress, testID }: { title: string; active?: boolean; onPress?: () => void; testID?: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <Pressable testID={testID} onPress={onPress} style={[s.chip, { backgroundColor: active ? colors.brandPrimary : colors.surface, borderColor: active ? colors.brandPrimary : colors.borderStrong }]}>
      <T v="small" bold color={active ? colors.onBrandPrimary : colors.onSurface}>
        {title}
      </T>
    </Pressable>
  );
}

type RowProps = { icon: IconName; title: string; subtitle?: string; onPress?: () => void; testID?: string; danger?: boolean; right?: ReactNode };

export function Row({ icon, title, subtitle, onPress, testID, danger, right }: RowProps) {
  const { colors } = useTheme();
  const { rtl } = useI18n();
  const s = useStyles();
  const color = danger ? colors.error : colors.onSurface;
  return (
    <Pressable testID={testID} onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.row, { opacity: pressed ? 0.6 : 1 }]}>
      <Icon name={icon} size={26} color={danger ? colors.error : colors.brandPrimary} />
      <View style={{ flex: 1 }}>
        <T color={color}>{title}</T>
        {subtitle ? (
          <T v="small" color={colors.muted}>
            {subtitle}
          </T>
        ) : null}
      </View>
      {right ?? (onPress ? <Icon name={rtl ? "chevron-left" : "chevron-right"} size={24} color={colors.muted} /> : null)}
    </Pressable>
  );
}

export function OfflineBanner() {
  const offline = useOffline();
  const { colors } = useTheme();
  const { t } = useI18n();
  const s = useStyles();
  if (!offline) return null;
  return (
    <View testID="offline-banner" style={s.banner}>
      <Icon name="wifi-off" size={20} color={colors.onWarning} />
      <T v="small" color={colors.onWarning} style={{ flex: 1 }}>
        {t("offline_banner")}
      </T>
    </View>
  );
}

type ScreenProps = PropsWithChildren<{ title?: string; back?: boolean; profile?: boolean; scroll?: boolean; wide?: boolean; testID?: string }>;

export function Screen({ title, back, profile, scroll = true, wide, children, testID }: ScreenProps) {
  const { colors } = useTheme();
  const { rtl } = useI18n();
  const router = useRouter();
  const s = useStyles();
  const { width } = useWindowDimensions();
  const pad = width < 380 ? 12 : width < 768 ? 20 : 28;
  const max = wide || width >= 768 ? Math.min(width - pad * 2, wide ? 1040 : 880) : 480;
  const frame: ViewStyle = { width: "100%", maxWidth: scroll ? max : undefined, alignSelf: "center", padding: pad, gap: 16, paddingBottom: 48 };
  const headerStyle = scroll ? [s.header, { width: "100%" as const, maxWidth: max, alignSelf: "center" as const, paddingHorizontal: pad }] : s.header;
  return (
    <SafeAreaView testID={testID} edges={back ? ["top", "bottom"] : ["top"]} style={{ flex: 1, backgroundColor: colors.surface, direction: rtl ? "rtl" : "ltr" }}>
      {title !== undefined ? (
        <View style={headerStyle}>
          {back ? (
            <Pressable testID="back-button" accessibilityRole="button" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={s.iconBtn}>
              <Icon name={rtl ? "arrow-right" : "arrow-left"} size={26} color={colors.onSurface} />
            </Pressable>
          ) : null}
          <T v="h" style={{ flex: 1 }} numberOfLines={1}>
            {title}
          </T>
          {profile ? (
            <Pressable testID="header-profile-button" accessibilityRole="button" onPress={() => router.push("/profile")} style={s.iconBtn}>
              <Icon name="account-circle" size={32} color={colors.brandPrimary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <OfflineBanner />
      {scroll ? (
        <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={frame}>
          {children}
        </KeyboardAwareScrollView>
      ) : (
        <View style={{ flex: 1 }}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function fmtTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString()} ${time}`;
}

// In-app dialogs (Alert.alert does nothing in the web preview).
type DialogOpts = { ok?: string; cancel?: string; danger?: boolean };
type DialogState = { title: string; message: string; opts: DialogOpts; confirm: boolean; resolve: (v: boolean) => void };
type DialogApi = { confirm: (title: string, message: string, opts?: DialogOpts) => Promise<boolean>; alert: (title: string, message: string) => Promise<boolean> };

const DialogContext = createContext<DialogApi | null>(null);

export function useDialog(): DialogApi {
  const value = useContext(DialogContext);
  if (!value) throw new Error("useDialog must be inside DialogProvider");
  return value;
}

export function DialogProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<DialogState | null>(null);
  const { t, rtl } = useI18n();
  const s = useStyles();
  const open = useCallback(
    (confirm: boolean) => (title: string, message: string, opts: DialogOpts = {}) => new Promise<boolean>((resolve) => setState({ title, message, opts, confirm, resolve })),
    [],
  );
  const [value] = useState<DialogApi>(() => ({ confirm: open(true), alert: open(false) }));
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <DialogContext.Provider value={value}>
      {children}
      <Modal visible={!!state} transparent animationType="fade" onRequestClose={() => close(false)}>
        <View style={s.backdrop}>
          <View testID="dialog" style={[s.dialog, { direction: rtl ? "rtl" : "ltr", width: "100%", maxWidth: 480, alignSelf: "center" }]}>
            <T v="sub">{state?.title}</T>
            <T testID="dialog-message">{state?.message}</T>
            <Btn testID="dialog-ok" title={state?.opts.ok ?? t("ok")} kind={state?.opts.danger ? "danger" : "primary"} onPress={() => close(true)} />
            {state?.confirm ? <Btn testID="dialog-cancel" title={state.opts.cancel ?? t("cancel")} kind="ghost" onPress={() => close(false)} /> : null}
          </View>
        </View>
      </Modal>
    </DialogContext.Provider>
  );
}
