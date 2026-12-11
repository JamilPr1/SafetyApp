import React, { createContext, PropsWithChildren, useCallback, useContext, useEffect, useState } from "react";
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";

import { api, apiCached, clearLocalData, flushQueue, setToken, setUnauthorizedHandler, TOKEN_KEY } from "@/src/api";
import { queryClient } from "@/src/query-client";
import { storage } from "@/src/utils/storage";

export type Role = "parent" | "driver" | "pilgrim" | "child";
export type Contact = { name: string; phone: string };
export type User = {
  id: string;
  email: string;
  name: string;
  role: Role;
  phone: string;
  emergency_contacts: Contact[];
  medical: { blood_type: string; allergies: string; conditions: string };
  share_location: boolean;
  location_requested?: boolean;
  tracking_paused?: boolean;
  checkin_interval_min: number;
  last_checkin_at?: string | null;
  pro?: boolean;
  pro_until?: string | null;
  extra_seats?: number;
};
export type RegisterInput = { email: string; password: string; name: string; role: Role; phone: string; consent: boolean };

type Auth = {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signInChild: (code: string, password: string) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  signOut: () => Promise<void>;
  setUser: (u: User) => void;
};

const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be inside AuthProvider");
  return value;
}

// Phone push only exists in a published build on a real device; it never blocks sign-in.
async function registerForPush(userId: string) {
  if (Platform.OS === "web" || !Device.isDevice) return;
  try {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId) return;
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== "granted") return;
    const tokenResp = await Notifications.getExpoPushTokenAsync({ projectId });
    await api("/register-push", { body: { user_id: userId, platform: Platform.OS, device_token: tokenResp.data } });
  } catch (e) {
    console.log("push registration skipped", e);
  }
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const signOut = useCallback(async () => {
    setToken("");
    await storage.secureRemove(TOKEN_KEY);
    await clearLocalData();
    queryClient.clear();
    setUser(null);
  }, []);

  const start = useCallback(async (res: { access_token: string; user: User }) => {
    setToken(res.access_token);
    await storage.secureSet(TOKEN_KEY, res.access_token);
    await storage.setItem("cache_/auth/me", JSON.stringify(res.user));
    setUser(res.user);
    registerForPush(res.user.id);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      signOut();
    });
    (async () => {
      const saved = await storage.secureGet(TOKEN_KEY, "");
      if (saved) {
        setToken(saved);
        try {
          const me = await apiCached<User>("/auth/me");
          setUser(me);
          registerForPush(me.id);
          flushQueue();
        } catch {
          setToken("");
          await storage.secureRemove(TOKEN_KEY);
        }
      }
      setLoading(false);
    })();
  }, [signOut]);

  const signIn = useCallback(
    async (email: string, password: string) => start(await api("/auth/login", { form: { username: email.trim().toLowerCase(), password } })),
    [start],
  );
  const signInChild = useCallback(async (code: string, password: string) => {
    await start(await api("/auth/child", { body: { code: code.trim().toUpperCase(), password } }));
    await storage.setItem("managed_device", true);
  }, [start]);
  const register = useCallback(async (input: RegisterInput) => start(await api("/auth/register", { body: input })), [start]);

  return <AuthContext.Provider value={{ user, loading, signIn, signInChild, register, signOut, setUser }}>{children}</AuthContext.Provider>;
}
