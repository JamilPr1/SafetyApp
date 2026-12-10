import React from "react";
import { ActivityIndicator, Linking } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";

import { api } from "@/src/api";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { Card, Row, Screen, T } from "@/src/ui";

export default function Member() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { data, isLoading, error } = useQuery({ queryKey: ["member", id], queryFn: () => api(`/groups/members/${id}/medical`) });
  const call = (n: string) => Linking.openURL(`tel:${n}`).catch(() => {});
  return (
    <Screen testID="member-screen" title={data?.name ?? t("medical_card")} back>
      {isLoading ? <ActivityIndicator size="large" color={colors.brandPrimary} /> : null}
      {error ? <T color={colors.error}>{t("no_connection")}</T> : null}
      {data ? (
        <>
          <Card testID="member-medical-card">
            <T v="sub">{t("medical_card")}</T>
            <T>
              {t("blood_type")}: {data.medical.blood_type || "—"}
            </T>
            <T>
              {t("allergies")}: {data.medical.allergies || "—"}
            </T>
            <T>
              {t("conditions")}: {data.medical.conditions || "—"}
            </T>
          </Card>
          <Card>
            <T v="sub">{t("emergency_contacts")}</T>
            {data.phone ? <Row testID="member-call-self" icon="phone" title={data.name} subtitle={data.phone} onPress={() => call(data.phone)} /> : null}
            {data.emergency_contacts.map((c: any, i: number) => (
              <Row key={i} testID={`member-call-${i}`} icon="phone" title={c.name || c.phone} subtitle={c.phone} onPress={() => call(c.phone)} />
            ))}
            {!data.phone && data.emergency_contacts.length === 0 ? <T color={colors.muted}>{t("none_yet")}</T> : null}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
