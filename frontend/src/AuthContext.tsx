import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";

import { apiFetch, setToken } from "@/src/api";

WebBrowser.maybeCompleteAuthSession();

type User = {
  user_id: string;
  email: string;
  name: string;
  picture?: string;
  avatar_url?: string;
  grade?: string;
  school?: string;
  county?: string;
  state?: string;
  region?: string;
  gender?: string;
  role?: string;
  milesplit_url?: string;
  athletic_net_url?: string;
  strava_url?: string;
};

type Ctx = {
  user: User | null;
  loading: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthCtx = createContext<Ctx>({} as Ctx);
export const useAuth = () => useContext(AuthCtx);

const processed = new Set<string>();

async function exchangeSessionId(sessionId: string): Promise<User | null> {
  if (processed.has(sessionId)) return null;
  processed.add(sessionId);
  const data = await apiFetch("/auth/session", {
    method: "POST",
    body: JSON.stringify({ session_id: sessionId }),
  });
  await setToken(data.session_token);
  return data.user;
}

function extractSessionId(url: string | null): string | null {
  if (!url) return null;
  const m = url.match(/[?#&]session_id=([^&#]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const capturedUrlRef = useRef<string | null>(null);

  const refresh = async () => {
    try {
      const data = await apiFetch("/auth/me");
      setUser(data.user);
    } catch {
      setUser(null);
    }
  };

  // Handle web callback fragment on mount
  useEffect(() => {
    const boot = async () => {
      try {
        if (Platform.OS === "web" && typeof window !== "undefined") {
          const raw = window.location.href;
          const sid = extractSessionId(raw);
          if (sid) {
            try {
              const u = await exchangeSessionId(sid);
              if (u) setUser(u);
              // clean the hash / query for session_id only
              const url = new URL(window.location.href);
              url.hash = url.hash.replace(/session_id=[^&]*&?/, "").replace(/^#$/, "");
              url.searchParams.delete("session_id");
              window.history.replaceState(window.history.state, "", url.toString());
            } catch {
              /* silent */
            }
          }
        } else {
          const initial = await Linking.getInitialURL();
          const sid = extractSessionId(initial);
          if (sid) {
            const u = await exchangeSessionId(sid);
            if (u) setUser(u);
          }
        }
        if (!user) await refresh();
      } finally {
        setLoading(false);
      }
    };
    boot();

    if (Platform.OS !== "web") {
      const sub = Linking.addEventListener("url", async (e) => {
        capturedUrlRef.current = e.url;
        const sid = extractSessionId(e.url);
        if (sid) {
          const u = await exchangeSessionId(sid);
          if (u) setUser(u);
        }
      });
      return () => sub.remove();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signIn = async () => {
    const redirectUrl =
      Platform.OS === "web" && typeof window !== "undefined"
        ? window.location.origin + "/"
        : Linking.createURL("");
    const authUrl = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;

    if (Platform.OS === "web") {
      window.location.href = authUrl;
      return;
    }

    const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUrl);
    let url: string | null = null;
    if (result.type === "success" && (result as any).url) {
      url = (result as any).url;
    }
    if (!url) url = capturedUrlRef.current;
    if (!url) url = await Linking.getInitialURL();
    const sid = extractSessionId(url);
    if (sid) {
      try {
        const u = await exchangeSessionId(sid);
        if (u) setUser(u);
      } catch {
        /* silent */
      }
    }
  };

  const signOut = async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    await setToken(null);
    setUser(null);
  };

  const value = useMemo(
    () => ({ user, loading, signIn, signOut, refresh }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, loading]
  );

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
