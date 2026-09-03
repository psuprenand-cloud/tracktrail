import Ionicons from "@react-native-vector-icons/ionicons";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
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
import ViewShot, { captureRef } from "react-native-view-shot";

import { useAuth } from "@/src/AuthContext";
import { apiFetch, fileUrlWithToken } from "@/src/api";
import { theme } from "@/src/theme";

const BG =
  "https://images.unsplash.com/photo-1762010297288-ca543e4f0909?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NDQ2NDN8MHwxfHNlYXJjaHwxfHxydW5uaW5nJTIwdHJhY2slMjBzdGFkaXVtJTIwbGlnaHRzJTIwY2luZW1hdGljfGVufDB8fHx8MTc4ODM1MDg5NHww&ixlib=rb-4.1.0&q=85";

type Stats = { year: any; total_races: number; events_run: number; prs: Record<string, string>; improvements: Record<string, { seconds_dropped: number; from: string; to: string }> };
type Narrative = { headline: string; body: string; hashtag: string };

export default function Recap() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [narrative, setNarrative] = useState<Narrative | null>(null);
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const cardRef = useRef<any>(null);

  useEffect(() => {
    (async () => {
      try {
        const data = await apiFetch("/recap/me");
        setStats(data.stats);
        setNarrative(data.narrative);
        if (user?.avatar_url) setAvatarUri(await fileUrlWithToken(user.avatar_url));
      } catch (e: any) {
        setError(String(e?.message || e));
      } finally {
        setBusy(false);
      }
    })();
  }, [user?.avatar_url]);

  const share = async () => {
    try {
      const uri = await captureRef(cardRef, { format: "png", quality: 0.95, result: "tmpfile" });
      const caption = `${narrative?.headline || "SEASON RECAP"} — ${narrative?.hashtag || "#TrackTrail"}`;
      if (Platform.OS === "web") {
        if ((navigator as any).share) {
          await (navigator as any).share({ title: "Season Recap", text: caption });
        } else {
          setError("Sharing not supported on this browser");
        }
      } else {
        let path = uri;
        if (!path.startsWith("file://")) {
          const dl = await FileSystem.downloadAsync(uri, `${FileSystem.cacheDirectory}recap.png`);
          path = dl.uri;
        }
        await Sharing.shareAsync(path, { dialogTitle: caption, mimeType: "image/png" });
      }
    } catch (e: any) {
      setError(String(e?.message || e));
    }
  };

  if (busy) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.color.surface, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={theme.color.brand} size="large" />
        <Text style={{ color: theme.color.onSurfaceSecondary, marginTop: 12 }}>Building your recap…</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.color.surface, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Ionicons name="alert-circle" size={40} color={theme.color.error} />
        <Text style={{ color: theme.color.onSurface, marginTop: 12, textAlign: "center" }}>{error}</Text>
        <Pressable style={styles.back} onPress={() => router.back()} testID="recap-back">
          <Text style={styles.backText}>GO BACK</Text>
        </Pressable>
      </View>
    );
  }

  const prEntries = Object.entries(stats?.prs || {}).slice(0, 4);
  const bestImp = Object.entries(stats?.improvements || {}).sort((a, b) => b[1].seconds_dropped - a[1].seconds_dropped)[0];

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} testID="recap-close" hitSlop={12}>
          <Ionicons name="close" size={26} color={theme.color.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>RECAP</Text>
        <View style={{ width: 26 }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 40 }}>
        {/* Shareable Card */}
        <ViewShot ref={cardRef} style={styles.card}>
          <Image source={BG} style={StyleSheet.absoluteFillObject} contentFit="cover" />
          <LinearGradient
            colors={["rgba(13,14,18,0.35)", "rgba(13,14,18,0.9)"]}
            style={StyleSheet.absoluteFillObject}
          />
          <View style={styles.cardHeaderRow}>
            {avatarUri ? (
              <Image source={avatarUri} style={styles.cardAvatar} contentFit="cover" />
            ) : (
              <View style={[styles.cardAvatar, { backgroundColor: theme.color.surfaceSecondary, alignItems: "center", justifyContent: "center" }]}>
                <Ionicons name="person" size={22} color={theme.color.onSurfaceSecondary} />
              </View>
            )}
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text style={styles.cardName}>{user?.name?.toUpperCase()}</Text>
              <Text style={styles.cardSub}>{user?.school || "TrackTrail"} · {user?.grade ? `Grade ${user.grade}` : ""}</Text>
            </View>
          </View>

          <View style={{ flex: 1 }} />

          <Text style={styles.headline}>{narrative?.headline || "STRONG SEASON"}</Text>

          <View style={styles.statRow}>
            <StatBlock label="RACES" value={String(stats?.total_races || 0)} />
            <StatBlock label="EVENTS" value={String(stats?.events_run || 0)} />
            {bestImp ? (
              <StatBlock label={`${bestImp[0]} DROP`} value={`-${bestImp[1].seconds_dropped.toFixed(1)}s`} />
            ) : null}
          </View>

          {prEntries.length > 0 && (
            <View style={styles.prsWrap}>
              {prEntries.map(([ev, t]) => (
                <View key={ev} style={styles.prPill}>
                  <Text style={styles.prEvent}>{ev}</Text>
                  <Text style={styles.prTime}>{t}</Text>
                </View>
              ))}
            </View>
          )}

          <View style={styles.brandRow}>
            <View style={styles.brandBadge}>
              <Ionicons name="flash" size={12} color={theme.color.onBrand} />
            </View>
            <Text style={styles.brandText}>TRACKTRAIL · {narrative?.hashtag || "#TrackTrail"}</Text>
          </View>
        </ViewShot>

        <Text style={styles.body}>{narrative?.body}</Text>

        <Pressable style={styles.shareBtn} onPress={share} testID="recap-share">
          <Ionicons name="share-social" size={18} color={theme.color.onBrand} />
          <Text style={styles.shareText}>SHARE MY RECAP</Text>
        </Pressable>

        <Pressable style={styles.playBtn} onPress={() => router.push("/recap-story")} testID="recap-play-story">
          <Ionicons name="play-circle" size={18} color={theme.color.onSurface} />
          <Text style={styles.playText}>PLAY AS STORY</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function StatBlock({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md },
  headerTitle: { color: theme.color.onSurface, fontSize: 18, fontWeight: "900", letterSpacing: 2 },
  card: {
    borderRadius: theme.radius.lg, overflow: "hidden",
    minHeight: 480, padding: theme.spacing.lg, backgroundColor: theme.color.surfaceSecondary,
  },
  cardHeaderRow: { flexDirection: "row", alignItems: "center" },
  cardAvatar: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: theme.color.brand },
  cardName: { color: theme.color.onSurface, fontSize: 15, fontWeight: "900", letterSpacing: 1 },
  cardSub: { color: theme.color.onSurfaceTertiary, fontSize: 11, marginTop: 2 },
  headline: { color: theme.color.onSurface, fontSize: 40, fontWeight: "900", letterSpacing: -1, lineHeight: 42, marginTop: theme.spacing.lg },
  statRow: { flexDirection: "row", gap: 8, marginTop: theme.spacing.lg },
  stat: {
    flex: 1, backgroundColor: "rgba(255,255,255,0.06)", padding: 10,
    borderRadius: theme.radius.md, borderWidth: 1, borderColor: "rgba(255,255,255,0.12)",
  },
  statValue: { color: theme.color.onSurface, fontSize: 22, fontWeight: "900", letterSpacing: -0.5 },
  statLabel: { color: theme.color.brandSecondary, fontSize: 9, fontWeight: "900", letterSpacing: 2, marginTop: 2 },
  prsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: theme.spacing.md },
  prPill: {
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: theme.radius.pill,
    backgroundColor: "rgba(255,74,34,0.18)", borderWidth: 1, borderColor: theme.color.brand,
    flexDirection: "row", alignItems: "center", gap: 6,
  },
  prEvent: { color: theme.color.brandSecondary, fontSize: 10, fontWeight: "900", letterSpacing: 1 },
  prTime: { color: theme.color.onSurface, fontSize: 12, fontWeight: "800" },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: theme.spacing.lg },
  brandBadge: { width: 18, height: 18, borderRadius: 4, backgroundColor: theme.color.brand, alignItems: "center", justifyContent: "center" },
  brandText: { color: theme.color.onSurfaceTertiary, fontSize: 10, fontWeight: "800", letterSpacing: 2 },
  body: { color: theme.color.onSurfaceTertiary, fontSize: 14, lineHeight: 22, marginTop: theme.spacing.md },
  shareBtn: {
    height: 56, borderRadius: theme.radius.md, backgroundColor: theme.color.brand,
    marginTop: theme.spacing.lg,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10,
  },
  shareText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1 },
  playBtn: {
    height: 52, borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceSecondary, borderWidth: 1, borderColor: theme.color.border,
    marginTop: theme.spacing.sm,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10,
  },
  playText: { color: theme.color.onSurface, fontWeight: "900", letterSpacing: 1 },
  back: { marginTop: 16, paddingHorizontal: 18, height: 44, borderRadius: theme.radius.md, backgroundColor: theme.color.brand, alignItems: "center", justifyContent: "center" },
  backText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1 },
});
