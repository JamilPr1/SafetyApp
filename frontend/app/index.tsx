import { Redirect } from "expo-router";

import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";

export default function Index() {
  const { user } = useAuth();
  const { onboarded } = useI18n();
  return <Redirect href={user ? "/map" : onboarded ? "/login" : "/welcome"} />;
}
