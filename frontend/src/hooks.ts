import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";

import { ApiError, apiCached } from "@/src/api";
import { useI18n } from "@/src/i18n";
import { useDialog } from "@/src/ui";

// Shows a failed action to the user: the server's reason, or "no connection".
export function useFail() {
  const dialog = useDialog();
  const { t } = useI18n();
  return useCallback((e: unknown) => dialog.alert(t("error"), e instanceof ApiError ? e.message : t("no_connection")), [dialog, t]);
}

export function useVans(enabled = true) {
  return useQuery({ queryKey: ["vans"], queryFn: () => apiCached<{ vans: any[] }>("/vans"), refetchInterval: 10000, enabled });
}

export function useGroup(enabled = true) {
  return useQuery({ queryKey: ["group"], queryFn: () => apiCached<{ group: any | null }>("/group"), refetchInterval: 10000, enabled });
}

export function useFamily(enabled = true) {
  return useQuery({ queryKey: ["family"], queryFn: () => apiCached<{ family: any | null }>("/family"), refetchInterval: 15000, enabled });
}
