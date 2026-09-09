import Ionicons from "@react-native-vector-icons/ionicons";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/src/AuthContext";
import { API, apiFetch, getToken } from "@/src/api";
import { theme } from "@/src/theme";

type ImportedRace = {
  event: string;
  time_seconds: number;
  time_display: string;
  meet_name: string;
  date: string;
};

export default function Import() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const [source, setSource] = useState<"milesplit" | "athleticnet" | "strava">("milesplit");
  const [races, setRaces] = useState<ImportedRace[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [stravaConnected, setStravaConnected] = useState(false);
  const [stravaConfigured, setStravaConfigured] = useState(false);

  const refreshStrava = useCallback(async () => {
    try {
      const s = await apiFetch("/strava/status");
      setStravaConnected(!!s.connected);
      setStravaConfigured(!!s.configured);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { refreshStrava(); }, [refreshStrava]);

  const preview = async () => {
    setError(""); setMessage(""); setRaces([]); setSelected(new Set()); setBusy(true);
    try {
      const data = await apiFetch("/import/preview", {
        method: "POST",
        body: JSON.stringify({ source }),
      });
      if (!data.ok) setMessage(data.reason);
      else {
        setRaces(data.races);
        setSelected(new Set(data.races.map((_: any, i: number) => i)));
      }
    } catch (e: any) { setError(String(e?.message || e)); } finally { setBusy(false); }
  };

  const toggle = (i: number) => {
    const next = new Set(selected);
    next.has(i) ? next.delete(i) : next.add(i);
    setSelected(next);
  };

  const confirm = async () => {
    setBusy(true); setError("");
    try {
      const picked = races.filter((_, i) => selected.has(i));
      const data = await apiFetch("/import/confirm", {
        method: "POST",
        body: JSON.stringify({ races: picked }),
      });
      setMessage(`Imported ${data.inserted} races. 🎉`);
      setRaces([]);
      setTimeout(() => router.back(), 1200);
    } catch (e: any) { setError(String(e?.message || e)); } finally { setBusy(false); }
  };

  const connectStrava = async () => {
    setError(""); setMessage("");
    if (!stravaConfigured) {
      setMessage("Strava OAuth keys aren't set on the server yet. See STRAVA_SETUP.md.");
      return;
    }
    const token = await getToken();
    const returnTo =
      Platform.OS === "web" && typeof window !== "undefined"
        ? window.location.origin + "/import"
        : Linking.createURL("import");
    const authUrl = `${API}/strava/start?token=${encodeURIComponent(token || "")}&return_to=${encodeURIComponent(returnTo)}`;
    if (Platform.OS === "web") {
      window.location.href = authUrl;
      return;
    }
    await WebBrowser.openAuthSessionAsync(authUrl, returnTo);
    await refreshStrava();
  };

  const importFromStrava = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      const data = await apiFetch("/strava/import", { method: "POST" });
      setMessage(`Imported ${data.inserted} new races (${data.skipped} skipped as non-race).`);
      setTimeout(() => router.back(), 1400);
    } catch (e: any) { setError(String(e?.message || e)); } finally { setBusy(false); }
  };

  const disconnectStrava = async () => {
    try { await apiFetch("/strava/disconnect", { method: "POST" }); setStravaConnected(false); } catch {}
  };

  const currentUrl = source === "milesplit" ? user?.milesplit_url : source === "athleticnet" ? user?.athletic_net_url : null;

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 40 }}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} testID="import-close">
            <Ionicons name="close" size={26} color={theme.color.onSurface} />
          </Pressable>
          <Text style={styles.title}>IMPORT RACES</Text>
          <View style={{ width: 26 }} />
        </View>

        <View style={styles.sourceRow}>
          {(["milesplit", "athleticnet", "strava"] as const).map((s) => (
            <Pressable
              key={s}
              style={[styles.sourceChip, source === s && styles.sourceChipActive]}
              onPress={() => setSource(s)}
              testID={`import-source-${s}`}
            >
              <Text style={[styles.sourceText, source === s && { color: theme.color.onBrand }]}>
                {s === "milesplit" ? "MileSplit" : s === "athleticnet" ? "Athletic.net" : "Strava"}
              </Text>
            </Pressable>
          ))}
        </View>

        {source === "strava" ? (
          <View style={{ paddingHorizontal: theme.spacing.lg, marginTop: theme.spacing.md }}>
            <View style={styles.urlCard}>
              <Ionicons name="fitness" size={16} color={theme.color.brandSecondary} />
              <Text style={styles.urlText}>
                {stravaConnected
                  ? "Strava connected. Import pulls your last 50 activities; runs that match 100m/200m/400m/800m/1600m/3000m/3200m/5K (±3%) become races."
                  : stravaConfigured
                  ? "Log in with Strava to auto-import your runs."
                  : "Strava OAuth not configured. Add STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET to backend .env."}
              </Text>
            </View>
            {!stravaConnected ? (
              <Pressable style={[styles.cta, !stravaConfigured && { opacity: 0.5 }]} onPress={connectStrava} disabled={!stravaConfigured || busy} testID="import-strava-connect">
                <Ionicons name="logo-electron" size={16} color={theme.color.onBrand} />
                <Text style={styles.ctaText}>CONNECT STRAVA</Text>
              </Pressable>
            ) : (
              <>
                <Pressable style={styles.cta} onPress={importFromStrava} disabled={busy} testID="import-strava-fetch">
                  {busy ? <ActivityIndicator color={theme.color.onBrand} /> : (
                    <>
                      <Ionicons name="cloud-download" size={18} color={theme.color.onBrand} />
                      <Text style={styles.ctaText}>IMPORT LAST 50 RUNS</Text>
                    </>
                  )}
                </Pressable>
                <Pressable onPress={disconnectStrava} style={{ alignSelf: "center", marginTop: 12 }} testID="import-strava-disconnect">
                  <Text style={{ color: theme.color.onSurfaceSecondary, fontSize: 12 }}>Disconnect Strava</Text>
                </Pressable>
              </>
            )}
          </View>
        ) : (
          <>
            <View style={styles.urlCard}>
              <Ionicons name="link" size={16} color={theme.color.brandSecondary} />
              <Text style={styles.urlText} numberOfLines={2}>
                {currentUrl || "No URL set — open Edit Profile and add your public URL."}
              </Text>
            </View>

            <Pressable
              style={[styles.cta, !currentUrl && { opacity: 0.5 }]}
              onPress={preview}
              disabled={busy || !currentUrl}
              testID="import-fetch"
            >
              {busy ? <ActivityIndicator color={theme.color.onBrand} /> : (
                <>
                  <Ionicons name="cloud-download" size={18} color={theme.color.onBrand} />
                  <Text style={styles.ctaText}>FETCH RACES</Text>
                </>
              )}
            </Pressable>
          </>
        )}

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {message ? <Text style={styles.info}>{message}</Text> : null}

        {races.length > 0 && (
          <>
            <Text style={styles.section}>SELECT RACES TO IMPORT ({selected.size}/{races.length})</Text>
            {races.map((r, i) => (
              <Pressable
                key={`${i}-${r.event}`}
                style={[styles.raceRow, selected.has(i) && styles.raceRowActive]}
                onPress={() => toggle(i)}
                testID={`import-race-${i}`}
              >
                <Ionicons
                  name={selected.has(i) ? "checkbox" : "square-outline"}
                  size={22}
                  color={selected.has(i) ? theme.color.brand : theme.color.onSurfaceSecondary}
                />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.raceEvent}>{r.event}</Text>
                  <Text style={styles.raceMeet} numberOfLines={1}>{r.meet_name}</Text>
                  <Text style={styles.raceDate}>{r.date}</Text>
                </View>
                <Text style={styles.raceTime}>{r.time_display}</Text>
              </Pressable>
            ))}
            <Pressable style={styles.confirm} onPress={confirm} disabled={busy || selected.size === 0} testID="import-confirm">
              {busy ? <ActivityIndicator color={theme.color.onBrand} /> : (
                <>
                  <Ionicons name="checkmark" size={18} color={theme.color.onBrand} />
                  <Text style={styles.ctaText}>IMPORT {selected.size} RACES</Text>
                </>
              )}
            </Pressable>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md },
  title: { color: theme.color.onSurface, fontSize: 18, fontWeight: "900", letterSpacing: 2 },
  sourceRow: { flexDirection: "row", gap: 8, paddingHorizontal: theme.spacing.lg },
  sourceChip: {
    flex: 1, height: 44, borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceSecondary, borderWidth: 1, borderColor: theme.color.border,
    alignItems: "center", justifyContent: "center",
  },
  sourceChipActive: { backgroundColor: theme.color.brand, borderColor: theme.color.brand },
  sourceText: { color: theme.color.onSurface, fontWeight: "800" },
  urlCard: {
    flexDirection: "row", gap: 8, alignItems: "center",
    marginHorizontal: theme.spacing.lg, marginTop: theme.spacing.md,
    padding: theme.spacing.md, borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceSecondary, borderWidth: 1, borderColor: theme.color.border,
  },
  urlText: { color: theme.color.onSurfaceTertiary, fontSize: 12, flex: 1, lineHeight: 18 },
  cta: {
    marginHorizontal: theme.spacing.lg, marginTop: theme.spacing.md,
    height: 52, borderRadius: theme.radius.md, backgroundColor: theme.color.brand,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
  },
  ctaText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1 },
  error: { color: theme.color.error, fontSize: 13, marginTop: 12, paddingHorizontal: theme.spacing.lg },
  info: { color: theme.color.onSurfaceTertiary, fontSize: 13, marginTop: 12, paddingHorizontal: theme.spacing.lg, lineHeight: 20 },
  section: { color: theme.color.onSurfaceSecondary, fontSize: 11, fontWeight: "900", letterSpacing: 2, marginTop: theme.spacing.xl, marginBottom: theme.spacing.sm, paddingHorizontal: theme.spacing.lg },
  raceRow: {
    flexDirection: "row", alignItems: "center",
    marginHorizontal: theme.spacing.lg, padding: theme.spacing.md, marginBottom: 6,
    borderRadius: theme.radius.md, backgroundColor: theme.color.surfaceSecondary,
    borderWidth: 1, borderColor: theme.color.border,
  },
  raceRowActive: { borderColor: theme.color.brand },
  raceEvent: { color: theme.color.brand, fontSize: 12, fontWeight: "900", letterSpacing: 1 },
  raceMeet: { color: theme.color.onSurface, fontSize: 14, fontWeight: "700", marginTop: 2 },
  raceDate: { color: theme.color.onSurfaceSecondary, fontSize: 11, marginTop: 1 },
  raceTime: { color: theme.color.onSurface, fontSize: 20, fontWeight: "900" },
  confirm: {
    marginHorizontal: theme.spacing.lg, marginTop: theme.spacing.md,
    height: 52, borderRadius: theme.radius.md, backgroundColor: theme.color.brand,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
  },
});
