// Foreground location: permission flow with a plain-language explanation first, and a 30-second tracker.
import { useCallback, useEffect } from "react";
import { Linking } from "react-native";
import * as Location from "expo-location";

import { sendOrQueue } from "@/src/api";
import { useI18n } from "@/src/i18n";
import { useDialog } from "@/src/ui";

export type Fix = { lat: number; lng: number; ts: string };

// Never prompts: returns null when permission is missing or no position is available.
export async function getPosition(): Promise<Fix | null> {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const pos = (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null)) ?? (await Location.getLastKnownPositionAsync());
    return pos ? { lat: pos.coords.latitude, lng: pos.coords.longitude, ts: new Date(pos.timestamp || Date.now()).toISOString() } : null;
  } catch {
    return null;
  }
}

// Explains why, then asks. If the phone will not ask again, offers the Settings shortcut.
export function useLocationAccess(): () => Promise<boolean> {
  const dialog = useDialog();
  const { t } = useI18n();
  return useCallback(async () => {
    try {
      let perm = await Location.getForegroundPermissionsAsync();
      if (perm.granted) return true;
      if (perm.canAskAgain) {
        const ok = await dialog.confirm(t("loc_title"), t("loc_why"), { ok: t("allow"), cancel: t("not_now") });
        if (!ok) return false;
        perm = await Location.requestForegroundPermissionsAsync();
        if (perm.granted) return true;
        if (perm.canAskAgain) return false;
      }
      const open = await dialog.confirm(t("loc_blocked_title"), t("loc_blocked"), { ok: t("open_settings"), cancel: t("not_now") });
      if (open) Linking.openSettings().catch(() => {});
      return false;
    } catch {
      return false;
    }
  }, [dialog, t]);
}

// Sends the phone's position about every 30 seconds while `active` and the app is open.
export function useTracker(active: boolean, path: string) {
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    const tick = async () => {
      const fix = await getPosition();
      if (fix && !stopped) await sendOrQueue(path, { points: [fix] }).catch(() => {});
    };
    tick();
    const id = setInterval(tick, 30000);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [active, path]);
}

export const LANDMARKS = [
  { id: "haram", en: "Masjid al-Haram (Kaaba)", ur: "مسجد الحرام (کعبہ)", lat: 21.4225, lng: 39.8262 },
  { id: "nabawi", en: "Masjid an-Nabawi", ur: "مسجد نبوی", lat: 24.4672, lng: 39.6111 },
  { id: "mina", en: "Mina", ur: "منیٰ", lat: 21.4133, lng: 39.8933 },
  { id: "arafat", en: "Arafat", ur: "عرفات", lat: 21.3549, lng: 39.9841 },
  { id: "muzdalifah", en: "Muzdalifah", ur: "مزدلفہ", lat: 21.3833, lng: 39.9361 },
  { id: "jamarat", en: "Jamarat", ur: "جمرات", lat: 21.4203, lng: 39.8731 },
];
