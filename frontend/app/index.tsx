import { Platform } from "react-native";
import { Redirect } from "expo-router";

import { useAuth } from "@/src/auth";
import { useI18n } from "@/src/i18n";
import { Landing } from "@/src/landing";

export default function Index() {
  const { user } = useAuth();
  const { onboarded } = useI18n();
  if (user) return <Redirect href="/map" />;
  if (Platform.OS === "web") return <Landing />;
  return <Redirect href={onboarded ? "/login" : "/welcome"} />;
}
