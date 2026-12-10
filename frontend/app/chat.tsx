import React, { useState } from "react";
import { View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useFail } from "@/src/hooks";
import { useI18n } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { Btn, Card, Field, Screen, T, fmtTime } from "@/src/ui";

type Msg = { id: string; sender_id: string; sender_name: string; body: string; created_at?: string };

export default function Chat() {
  const { scope, id, title } = useLocalSearchParams<{ scope: string; id: string; title?: string }>();
  const { user } = useAuth();
  const { t } = useI18n();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const fail = useFail();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const key = ["messages", scope, id];
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => api<{ messages: Msg[] }>(`/messages?scope=${scope}&id=${id}`),
    enabled: !!scope && !!id,
    refetchInterval: 5000,
  });

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try {
      await api("/messages", { body: { scope, id, body } });
      setText("");
      await qc.invalidateQueries({ queryKey: key });
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };

  return (
    <Screen testID="chat-screen" title={title || t("messages")} back>
      {(data?.messages ?? []).length === 0 ? <T color={colors.muted}>{t("no_messages")}</T> : null}
      {(data?.messages ?? []).map((m) => {
        const mine = m.sender_id === user?.id;
        return (
          <Card key={m.id} testID={`message-${m.id}`} style={{ backgroundColor: mine ? colors.brandTertiary : colors.surfaceSecondary }}>
            <T v="small" bold color={mine ? colors.onBrandTertiary : colors.muted}>
              {mine ? user?.name : m.sender_name} · {fmtTime(m.created_at)}
            </T>
            <T color={mine ? colors.onBrandTertiary : colors.onSurface}>{m.body}</T>
          </Card>
        );
      })}
      <View style={{ gap: 8 }}>
        <Field testID="message-input" label={t("messages")} value={text} onChangeText={setText} placeholder={t("message_ph")} onSubmitEditing={send} />
        <Btn testID="message-send-button" icon="send" title={t("send")} loading={busy} disabled={!text.trim()} onPress={send} />
      </View>
    </Screen>
  );
}
