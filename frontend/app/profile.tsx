import React, { useState } from "react";
import { View } from "react-native";

import { api } from "@/src/api";
import { Contact, useAuth } from "@/src/auth";
import { useFail } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";
import { Btn, Card, Field, Screen, T, useDialog } from "@/src/ui";

export default function Profile() {
  const { user, setUser } = useAuth();
  const { t } = useI18n();
  const { colors } = useTheme();
  const dialog = useDialog();
  const fail = useFail();
  const [name, setName] = useState(user?.name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [medical, setMedical] = useState(user?.medical ?? { blood_type: "", allergies: "", conditions: "" });
  const [contacts, setContacts] = useState<Contact[]>(() => [0, 1, 2].map((i) => user?.emergency_contacts[i] ?? { name: "", phone: "" }));
  const [busy, setBusy] = useState(false);

  const setContact = (i: number, k: keyof Contact) => (v: string) => setContacts((cs) => cs.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  const setMed = (k: keyof typeof medical) => (v: string) => setMedical((m) => ({ ...m, [k]: v }));

  const save = async () => {
    setBusy(true);
    try {
      const updated = await api("/me", { method: "PUT", body: { name, phone, medical, emergency_contacts: contacts.filter((c) => c.phone.trim()) } });
      setUser(updated);
      await storage.setItem("cache_/auth/me", JSON.stringify(updated));
      await dialog.alert(t("saved"), t("saved_body"));
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };

  if (user?.role === "child") {
    return (
      <Screen testID="profile-screen" title={t("profile_medical")} back>
        <Card>
          <T v="sub">{user.name}</T>
          <T color={colors.muted}>{t("child_locked")}</T>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen testID="profile-screen" title={t("profile_medical")} back>
      <Card>
        <T v="sub">{t("about_me")}</T>
        <Field testID="profile-name-input" label={t("full_name")} value={name} onChangeText={setName} />
        <Field testID="profile-phone-input" label={t("phone")} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+92 300 1234567" />
      </Card>
      <Card testID="medical-card">
        <T v="sub">{t("medical_card")}</T>
        <T v="small" color={colors.muted}>
          {t("medical_hint")}
        </T>
        <Field testID="medical-blood-input" label={t("blood_type")} value={medical.blood_type} onChangeText={setMed("blood_type")} placeholder="O+" />
        <Field testID="medical-allergies-input" label={t("allergies")} value={medical.allergies} onChangeText={setMed("allergies")} multiline />
        <Field testID="medical-conditions-input" label={t("conditions")} value={medical.conditions} onChangeText={setMed("conditions")} multiline />
      </Card>
      <Card>
        <T v="sub">{t("emergency_contacts")}</T>
        <T v="small" color={colors.muted}>
          {t("contacts_hint")}
        </T>
        {contacts.map((c, i) => (
          <View key={i} style={{ gap: 8 }}>
            <Field testID={`contact-name-${i}`} label={`${t("contact")} ${i + 1} — ${t("name")}`} value={c.name} onChangeText={setContact(i, "name")} />
            <Field testID={`contact-phone-${i}`} label={t("phone")} value={c.phone} onChangeText={setContact(i, "phone")} keyboardType="phone-pad" placeholder="+92 300 1234567" />
          </View>
        ))}
      </Card>
      <Btn testID="profile-save-button" title={t("save")} loading={busy} disabled={!name.trim()} onPress={save} />
    </Screen>
  );
}
