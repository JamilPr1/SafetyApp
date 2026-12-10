import React from "react";

import { useI18n } from "@/src/i18n";
import { Card, Screen, T } from "@/src/ui";

const SECTIONS = ["what", "who", "keep", "never", "rights", "limits", "terms"];

export default function Legal() {
  const { t } = useI18n();
  return (
    <Screen testID="legal-screen" title={t("privacy_terms")} back>
      {SECTIONS.map((s) => (
        <Card key={s}>
          <T v="sub">{t(`legal_${s}_title`)}</T>
          <T>{t(`legal_${s}_body`)}</T>
        </Card>
      ))}
    </Screen>
  );
}
