import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";

import { api, apiCached, authHeader, BACKEND, BASE } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useFail, useVans } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { uploadForm } from "@/src/utils/upload";
import { Btn, Card, Chip, Field, fmtTime, Icon, Screen, T, useDialog } from "@/src/ui";

const BLANK = { id: "", name: "", age: "", medical_notes: "", phone: "", van_id: null as string | null };

export default function Children() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const dialog = useDialog();
  const fail = useFail();
  const { user } = useAuth();
  const router = useRouter();
  const { data } = useQuery({ queryKey: ["children"], queryFn: () => apiCached<{ children: any[]; seats_used?: number; seats_allowed?: number; can_edit?: boolean; is_owner?: boolean }>("/children") });
  const canEdit = data?.can_edit ?? user?.role === "parent";
  const isOwner = data?.is_owner ?? user?.role === "parent";
  const vans = (useVans().data?.vans ?? []).filter((v) => v.role === "owner");
  const [form, setForm] = useState(BLANK);
  const [devicePw, setDevicePw] = useState("");
  const [deviceFor, setDeviceFor] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState("");
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["children"] }), qc.invalidateQueries({ queryKey: ["vans"] })]);

  const save = async () => {
    setBusy("save");
    try {
      const body = { name: form.name.trim(), age: form.age ? Number(form.age) : null, medical_notes: form.medical_notes, phone: form.phone.trim(), van_id: form.van_id };
      await api(form.id ? `/children/${form.id}` : "/children", { method: form.id ? "PUT" : "POST", body });
      setForm(BLANK);
      await refresh();
    } catch (e) {
      fail(e);
    }
    setBusy("");
  };

  const remove = async (c: any) => {
    if (!(await dialog.confirm(t("remove_child_title"), t("remove_child_body", { name: c.name }), { ok: t("remove"), danger: true }))) return;
    try {
      await api(`/children/${c.id}`, { method: "DELETE" });
      await refresh();
    } catch (e) {
      fail(e);
    }
  };

  const addPhoto = async (c: any) => {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.5, allowsEditing: true, aspect: [1, 1] });
    if (picked.canceled) return;
    const asset = picked.assets[0];
    setBusy(c.id);
    try {
      const res = await uploadForm(`${BASE}/children/${c.id}/photo`, { headers: authHeader(), files: { file: { uri: asset.uri, name: asset.fileName ?? "photo.jpg", mimeType: asset.mimeType ?? "image/jpeg" } } });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        await dialog.alert(t("error"), body.detail ?? t("photo_failed"));
      }
      await refresh();
    } catch {
      await dialog.alert(t("error"), t("no_connection"));
    }
    setBusy("");
  };

  const setDevice = async (c: any, enabled: boolean) => {
    setBusy(c.id + (enabled ? "on" : "off"));
    try {
      await api(`/children/${c.id}/device`, { method: "POST", body: { enabled, password: devicePw, consent: agree || !!c.track_device } });
      setDevicePw("");
      setDeviceFor("");
      await refresh();
    } catch (e) {
      fail(e);
    }
    setBusy("");
  };

  const full = !form.id && (data?.seats_used ?? 0) >= (data?.seats_allowed ?? 3);

  return (
    <Screen testID="children-screen" title={t("my_children")} back>
      <Card>
        <T v="sub">{t("seats_title")}</T>
        <T color={colors.muted}>{t("seats_body")}</T>
        <T bold testID="seats-line">{t("seats_line", { used: data?.seats_used ?? 0, allowed: data?.seats_allowed ?? 3 })}</T>
        {full && isOwner ? <Btn testID="children-buy-seat" kind="secondary" icon="account-plus" title={t("buy_seat")} onPress={() => router.push("/services")} /> : null}
      </Card>
      {(data?.children ?? []).map((c) => (
        <Card key={c.id} testID={`child-card-${c.id}`}>
          <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
            {c.photo_url ? (
              <Image testID={`child-photo-${c.id}`} source={{ uri: `${BACKEND}${c.photo_url}` }} style={{ width: 64, height: 64, borderRadius: 32 }} contentFit="cover" />
            ) : (
              <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.brandTertiary, alignItems: "center", justifyContent: "center" }}>
                <Icon name="human-child" size={36} color={colors.onBrandTertiary} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <T v="sub">{c.name}</T>
              <T v="small" color={colors.muted}>
                {c.age != null ? `${t("age")}: ${c.age} · ` : ""}
                {vans.find((v) => v.id === c.van_id)?.vehicle_id ?? t("no_van_assigned")}
              </T>
              {c.phone ? <T v="small">{c.phone}</T> : null}
              {c.medical_notes ? <T v="small">{c.medical_notes}</T> : null}
            </View>
          </View>
          {canEdit ? (
            <>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Btn testID={`child-photo-button-${c.id}`} style={{ flex: 1 }} kind="secondary" icon="camera" title={t("photo")} loading={busy === c.id} onPress={() => addPhoto(c)} />
                <Btn testID={`child-edit-button-${c.id}`} style={{ flex: 1 }} kind="secondary" title={t("edit")} onPress={() => setForm({ id: c.id, name: c.name, age: c.age != null ? String(c.age) : "", medical_notes: c.medical_notes, phone: c.phone ?? "", van_id: c.van_id })} />
                <Btn testID={`child-delete-button-${c.id}`} kind="ghost" icon="delete-outline" title="" onPress={() => remove(c)} />
              </View>
              <T v="small" color={colors.muted}>{t("track_phone_body")}</T>
              {!c.track_device ? (
                <Pressable testID={`child-consent-${c.id}`} accessibilityRole="checkbox" onPress={() => setAgree(!agree)} style={{ flexDirection: "row", gap: 12, alignItems: "center", minHeight: 48 }}>
                  <Icon name={agree ? "checkbox-marked" : "checkbox-blank-outline"} size={28} color={colors.brandPrimary} />
                  <T style={{ flex: 1 }}>{t("track_consent")}</T>
                </Pressable>
              ) : null}
              {c.linked ? (
                <>
                  <T v="small" color={colors.muted}>{t("device_code_label")}</T>
                  <T v="h" testID={`child-device-code-${c.id}`} style={{ letterSpacing: 4 }}>{c.device_code}</T>
                  <T v="small" color={colors.muted}>{t("device_code_hint")}</T>
                  <T bold color={c.track_device && !c.tracking_paused ? colors.success : colors.muted}>
                    {t(c.tracking_paused ? "child_paused_short" : c.track_device ? "tracking_on" : "tracking_off_admin")}
                  </T>
                  {c.last_location ? <T v="small" color={colors.muted}>{t("last_seen", { time: fmtTime(c.last_location.ts) })}</T> : null}
                  {deviceFor === c.id ? <Field testID={`child-device-password-${c.id}`} label={t("device_password")} value={devicePw} onChangeText={setDevicePw} secureTextEntry /> : null}
                  {c.track_device ? (
                    <Btn testID={`child-device-off-${c.id}`} kind="secondary" title={t("turn_tracking_off")} loading={busy === `${c.id}off`} onPress={() => setDevice(c, false)} />
                  ) : (
                    <Btn testID={`child-device-on-${c.id}`} title={t("turn_tracking_on")} loading={busy === `${c.id}on`} disabled={!agree} onPress={() => setDevice(c, true)} />
                  )}
                  <Btn testID={`child-device-password-button-${c.id}`} kind="ghost" title={t("change_phone_password")} onPress={() => setDeviceFor(deviceFor === c.id ? "" : c.id)} />
                  {deviceFor === c.id ? <Btn testID={`child-device-password-save-${c.id}`} title={t("save")} loading={busy === `${c.id}on`} disabled={devicePw.length < 8} onPress={() => setDevice(c, true)} /> : null}
                </>
              ) : (
                <>
                  <Field testID={`child-device-password-${c.id}`} label={t("device_password")} value={deviceFor === c.id ? devicePw : devicePw} onChangeText={(v) => { setDeviceFor(c.id); setDevicePw(v); }} secureTextEntry />
                  <Btn testID={`child-device-on-${c.id}`} title={t("track_phone")} loading={busy === `${c.id}on`} disabled={!agree || devicePw.length < 8 || deviceFor !== c.id} onPress={() => setDevice(c, true)} />
                </>
              )}
            </>
          ) : null}
        </Card>
      ))}
      {canEdit ? <Card>
        <T v="sub">{t(form.id ? "edit_child" : "add_child")}</T>
        <Field testID="child-name-input" label={t("name")} value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} />
        <Field testID="child-age-input" label={t("age")} value={form.age} onChangeText={(v) => setForm({ ...form, age: v.replace(/\D/g, "") })} keyboardType="number-pad" />
        <Field testID="child-phone-input" label={t("child_phone")} value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} keyboardType="phone-pad" placeholder="+92 300 1234567" />
        <T v="small" color={colors.muted}>{t("child_phone_hint")}</T>
        <Field testID="child-notes-input" label={t("medical_notes")} value={form.medical_notes} onChangeText={(v) => setForm({ ...form, medical_notes: v })} multiline />
        <T v="small" color={colors.onSurfaceSecondary}>
          {t("van")}
        </T>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Chip testID="child-van-none" title={t("none")} active={!form.van_id} onPress={() => setForm({ ...form, van_id: null })} />
          {vans.map((v) => (
            <Chip key={v.id} testID={`child-van-${v.id}`} title={v.vehicle_id} active={form.van_id === v.id} onPress={() => setForm({ ...form, van_id: v.id })} />
          ))}
        </View>
        <Btn testID="child-save-button" icon="plus" title={t(form.id ? "save" : "add_child")} loading={busy === "save"} disabled={!form.name.trim() || full} onPress={save} />
        {form.id ? <Btn testID="child-cancel-button" kind="ghost" title={t("cancel")} onPress={() => setForm(BLANK)} /> : null}
      </Card> : (
        <Card>
          <T color={colors.muted}>{t("admin_only_note")}</T>
          <Btn testID="children-open-family" kind="secondary" title={t("my_family")} onPress={() => router.push("/family")} />
        </Card>
      )}
    </Screen>
  );
}
