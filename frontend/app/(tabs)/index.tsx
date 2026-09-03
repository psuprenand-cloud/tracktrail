import Ionicons from "@react-native-vector-icons/ionicons";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/src/AuthContext";
import { apiFetch, fileUrlWithToken } from "@/src/api";
import { EVENTS, formatTime, theme } from "@/src/theme";

const HERO =
  "https://images.unsplash.com/photo-1762010297288-ca543e4f0909?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NDQ2NDN8MHwxfHNlYXJjaHwxfHxydW5uaW5nJTIwdHJhY2slMjBzdGFkaXVtJTIwbGlnaHRzJTIwY2luZW1hdGljfGVufDB8fHx8MTc4ODM1MDg5NHww&ixlib=rb-4.1.0&q=85";

type PR = { event: string; time_display: string; time_seconds: number; meet_name: string; date: string; place?: number };

export default function Home() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const [prs, setPrs] = useState<Record<string, PR>>({});
  const [races, setRaces] = useState<PR[]>([]);
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreadAlerts, setUnreadAlerts] = useState(0);

  const load = useCallback(async () => {
    try {
      const [prRes, raceRes, alertsRes] = await Promise.all([
        apiFetch("/prs/me"),
        apiFetch("/races/me"),
        apiFetch("/alerts/me").catch(() => ({ unread: 0 })),
      ]);
      setPrs(prRes.prs || {});
      setRaces(raceRes.races || []);
      setUnreadAlerts(alertsRes.unread || 0);
      if (user?.avatar_url) {
        setAvatarUri(await fileUrlWithToken(user.avatar_url));
      } else {
        setAvatarUri(null);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [user?.avatar_url]);

  useEffect(() => {
    load();
  }, [load]);

  const latest = races[0];

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={theme.color.brand} />}
      >
        {/* Header */}
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.hello}>Hey, {user?.name?.split(" ")[0] || "Runner"}</Text>
            <Text style={styles.grade}>
              {user?.grade ? `Grade ${user.grade}` : "Set your grade"} · {user?.school || "Add your school"}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Pressable onPress={() => router.push("/alerts")} hitSlop={10} testID="home-alerts">
              <View>
                <Ionicons name="notifications" size={24} color={theme.color.onSurface} />
                {unreadAlerts > 0 && (
                  <View style={styles.alertBadge}>
                    <Text style={styles.alertBadgeText}>{unreadAlerts > 9 ? "9+" : unreadAlerts}</Text>
                  </View>
                )}
              </View>
            </Pressable>
            <Pressable onPress={() => router.push("/profile")} testID="home-avatar">
              {avatarUri ? (
                <Image source={avatarUri} style={styles.avatar} contentFit="cover" />
              ) : (
                <View style={[styles.avatar, styles.avatarPlaceholder]}>
                  <Ionicons name="person" size={22} color={theme.color.onSurfaceSecondary} />
                </View>
              )}
            </Pressable>
          </View>
        </View>

        {/* Link online profile prompt */}
        {!(user?.milesplit_url || user?.athletic_net_url || user?.strava_url) ? (
          <Pressable
            style={styles.linkCard}
            onPress={() => router.push("/edit-profile")}
            testID="home-link-profile"
          >
            <Ionicons name="link" size={22} color={theme.color.brandSecondary} />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={styles.linkTitle}>Link your online profile</Text>
              <Text style={styles.linkSub}>MileSplit · Athletic.net · Strava</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={theme.color.onSurfaceSecondary} />
          </Pressable>
        ) : (
          <View style={styles.linkedRow}>
            {user?.milesplit_url ? (
              <Pressable style={styles.linkedPill} onPress={() => WebBrowser.openBrowserAsync(user.milesplit_url!)} testID="home-open-milesplit">
                <Ionicons name="open-outline" size={12} color={theme.color.onBrand} />
                <Text style={styles.linkedPillText}>MileSplit</Text>
              </Pressable>
            ) : null}
            {user?.athletic_net_url ? (
              <Pressable style={styles.linkedPill} onPress={() => WebBrowser.openBrowserAsync(user.athletic_net_url!)} testID="home-open-athleticnet">
                <Ionicons name="open-outline" size={12} color={theme.color.onBrand} />
                <Text style={styles.linkedPillText}>Athletic.net</Text>
              </Pressable>
            ) : null}
            {user?.strava_url ? (
              <Pressable style={styles.linkedPill} onPress={() => WebBrowser.openBrowserAsync(user.strava_url!)} testID="home-open-strava">
                <Ionicons name="open-outline" size={12} color={theme.color.onBrand} />
                <Text style={styles.linkedPillText}>Strava</Text>
              </Pressable>
            ) : null}
          </View>
        )}

        {/* Hero */}
        <Pressable
          style={styles.hero}
          onPress={() => router.push("/log-race")}
          testID="home-log-race-cta"
        >
          <Image source={HERO} style={StyleSheet.absoluteFillObject} contentFit="cover" />
          <LinearGradient
            colors={["rgba(13,14,18,0.15)", "rgba(13,14,18,0.85)"]}
            style={StyleSheet.absoluteFillObject}
          />
          <View style={styles.heroContent}>
            {latest ? (
              <>
                <Text style={styles.heroTag}>LATEST RACE</Text>
                <Text style={styles.heroTime}>{latest.time_display}</Text>
                <Text style={styles.heroMeet}>
                  {latest.event} · {latest.meet_name}
                </Text>
                <View style={styles.heroPill}>
                  <Ionicons name="add" size={14} color={theme.color.onBrand} />
                  <Text style={styles.heroPillText}>LOG NEW RACE</Text>
                </View>
              </>
            ) : (
              <>
                <Text style={styles.heroTag}>START YOUR SEASON</Text>
                <Text style={styles.heroTime}>—:——</Text>
                <Text style={styles.heroMeet}>No races logged yet</Text>
                <View style={styles.heroPill}>
                  <Ionicons name="add" size={14} color={theme.color.onBrand} />
                  <Text style={styles.heroPillText}>LOG FIRST RACE</Text>
                </View>
              </>
            )}
          </View>
        </Pressable>

        {/* PRs Bento */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>PERSONAL RECORDS</Text>
          <Text style={styles.sectionSub}>{Object.keys(prs).length} events</Text>
        </View>
        <View style={styles.bento}>
          {EVENTS.slice(0, 6).map((ev) => {
            const pr = prs[ev.id];
            return (
              <View key={ev.id} style={styles.prCard} testID={`pr-card-${ev.id}`}>
                <Text style={styles.prEvent}>{ev.label}</Text>
                <Text style={styles.prTime}>{pr ? pr.time_display : "—"}</Text>
                <Text style={styles.prMeet} numberOfLines={1}>
                  {pr ? pr.meet_name : "No record"}
                </Text>
              </View>
            );
          })}
        </View>

        {/* Recent races */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>RECENT RACES</Text>
          <Pressable onPress={() => router.push("/log-race")}>
            <Text style={styles.link}>+ Add</Text>
          </Pressable>
        </View>
        {loading && races.length === 0 ? (
          <ActivityIndicator color={theme.color.brand} style={{ marginTop: 16 }} />
        ) : races.length === 0 ? (
          <Text style={styles.empty}>Nothing here yet. Log a race to get ranked.</Text>
        ) : (
          races.slice(0, 5).map((r, i) => (
            <View key={i} style={styles.raceRow}>
              <View style={styles.raceLeft}>
                <Text style={styles.raceEvent}>{r.event}</Text>
                <Text style={styles.raceMeet} numberOfLines={1}>{r.meet_name}</Text>
                <Text style={styles.raceDate}>{r.date}{r.place ? ` · ${r.place}${["st","nd","rd"][r.place-1]||"th"}` : ""}</Text>
              </View>
              <Text style={styles.raceTime}>{r.time_display}</Text>
            </View>
          ))
        )}

        {/* Recruitment entry */}
        <Pressable style={styles.recruitCta} onPress={() => router.push("/recruitment")} testID="home-recruit-cta">
          <View style={{ flex: 1 }}>
            <Text style={styles.recruitTag}>AI FORECAST</Text>
            <Text style={styles.recruitTitle}>College Recruitment Fit</Text>
            <Text style={styles.recruitSub}>D1 · D2 · D3 breakdown from your PRs</Text>
          </View>
          <Ionicons name="chevron-forward" size={22} color={theme.color.brand} />
        </Pressable>

        {/* Team + Recap + Import cards */}
        <View style={styles.twoCol}>
          <Pressable style={styles.miniCard} onPress={() => router.push("/team")} testID="home-team-card">
            <Ionicons name="people" size={22} color={theme.color.brand} />
            <Text style={styles.miniTitle}>Team</Text>
            <Text style={styles.miniSub}>Invite teammates & compare PRs</Text>
          </Pressable>
          <Pressable style={styles.miniCard} onPress={() => router.push("/recap")} testID="home-recap-card">
            <Ionicons name="ribbon" size={22} color={theme.color.brand} />
            <Text style={styles.miniTitle}>Season Recap</Text>
            <Text style={styles.miniSub}>AI-written shareable highlight card</Text>
          </Pressable>
        </View>
        <View style={styles.twoCol}>
          <Pressable style={styles.miniCard} onPress={() => router.push("/coach")} testID="home-coach-card">
            <Ionicons name="school" size={22} color={theme.color.brand} />
            <Text style={styles.miniTitle}>Coach Mode</Text>
            <Text style={styles.miniSub}>Digest + workout planning</Text>
          </Pressable>
          <Pressable style={styles.miniCard} onPress={() => router.push("/recap-story")} testID="home-recap-story-card">
            <Ionicons name="play" size={22} color={theme.color.brand} />
            <Text style={styles.miniTitle}>Recap Story</Text>
            <Text style={styles.miniSub}>15-sec animated for Stories</Text>
          </Pressable>
        </View>
        {(user?.milesplit_url || user?.athletic_net_url) ? (
          <Pressable style={styles.importCta} onPress={() => router.push("/import")} testID="home-import-cta">
            <Ionicons name="cloud-download" size={20} color={theme.color.onBrand} />
            <Text style={styles.importText}>AUTO IMPORT FROM YOUR LINKED PROFILE</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
  },
  hello: { color: theme.color.onSurface, fontSize: 22, fontWeight: "800", letterSpacing: -0.5 },
  grade: { color: theme.color.onSurfaceSecondary, fontSize: 12, marginTop: 2 },
  avatar: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: theme.color.brand },
  avatarPlaceholder: { backgroundColor: theme.color.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  hero: {
    marginHorizontal: theme.spacing.lg,
    height: 220, borderRadius: theme.radius.lg, overflow: "hidden",
    backgroundColor: theme.color.surfaceSecondary,
  },
  heroContent: { flex: 1, padding: theme.spacing.lg, justifyContent: "flex-end" },
  heroTag: {
    color: theme.color.brandSecondary, fontSize: 11, fontWeight: "800", letterSpacing: 2,
  },
  heroTime: {
    color: theme.color.onSurface, fontSize: 56, fontWeight: "900", letterSpacing: -2, lineHeight: 60,
  },
  heroMeet: { color: theme.color.onSurfaceTertiary, fontSize: 14, marginBottom: theme.spacing.md },
  heroPill: {
    alignSelf: "flex-start",
    flexDirection: "row", alignItems: "center", gap: 6,
    backgroundColor: theme.color.brand,
    paddingHorizontal: theme.spacing.md, paddingVertical: 8, borderRadius: theme.radius.pill,
  },
  heroPillText: { color: theme.color.onBrand, fontSize: 12, fontWeight: "800", letterSpacing: 1 },
  sectionHeader: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: theme.spacing.lg, marginTop: theme.spacing.xl, marginBottom: theme.spacing.md,
  },
  sectionTitle: { color: theme.color.onSurface, fontSize: 13, fontWeight: "900", letterSpacing: 2 },
  sectionSub: { color: theme.color.onSurfaceSecondary, fontSize: 12 },
  link: { color: theme.color.brand, fontSize: 13, fontWeight: "700" },
  bento: {
    flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.lg,
  },
  prCard: {
    width: "48%",
    backgroundColor: theme.color.surfaceSecondary,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    borderWidth: 1, borderColor: theme.color.border,
  },
  prEvent: { color: theme.color.onSurfaceSecondary, fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  prTime: {
    color: theme.color.onSurface, fontSize: 30, fontWeight: "900", letterSpacing: -1, marginVertical: 4,
  },
  prMeet: { color: theme.color.onSurfaceTertiary, fontSize: 11 },
  empty: {
    color: theme.color.onSurfaceSecondary, fontSize: 13, textAlign: "center",
    paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.xl,
  },
  raceRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    marginHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.md,
    borderBottomWidth: 1, borderBottomColor: theme.color.divider,
  },
  raceLeft: { flex: 1, marginRight: 12 },
  raceEvent: { color: theme.color.brand, fontSize: 12, fontWeight: "800", letterSpacing: 1 },
  raceMeet: { color: theme.color.onSurface, fontSize: 15, fontWeight: "700", marginTop: 2 },
  raceDate: { color: theme.color.onSurfaceSecondary, fontSize: 11, marginTop: 2 },
  raceTime: { color: theme.color.onSurface, fontSize: 22, fontWeight: "900", letterSpacing: -0.5 },
  recruitCta: {
    marginHorizontal: theme.spacing.lg, marginTop: theme.spacing.xl,
    padding: theme.spacing.lg, borderRadius: theme.radius.md,
    backgroundColor: theme.color.brandTertiary,
    borderWidth: 1, borderColor: theme.color.brand,
    flexDirection: "row", alignItems: "center",
  },
  recruitTag: { color: theme.color.brandSecondary, fontSize: 10, fontWeight: "900", letterSpacing: 2 },
  recruitTitle: { color: theme.color.onSurface, fontSize: 18, fontWeight: "800", marginTop: 4 },
  recruitSub: { color: theme.color.onSurfaceSecondary, fontSize: 12, marginTop: 2 },
  linkCard: {
    flexDirection: "row", alignItems: "center",
    marginHorizontal: theme.spacing.lg, marginBottom: theme.spacing.md,
    padding: theme.spacing.md, borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceSecondary, borderWidth: 1, borderColor: theme.color.brand,
  },
  linkTitle: { color: theme.color.onSurface, fontSize: 15, fontWeight: "800" },
  linkSub: { color: theme.color.onSurfaceSecondary, fontSize: 11, marginTop: 2 },
  linkedRow: {
    flexDirection: "row", flexWrap: "wrap", gap: 6,
    marginHorizontal: theme.spacing.lg, marginBottom: theme.spacing.md,
  },
  linkedPill: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: theme.radius.pill,
    backgroundColor: theme.color.brand,
  },
  linkedPillText: { color: theme.color.onBrand, fontSize: 11, fontWeight: "800" },
  twoCol: { flexDirection: "row", gap: 8, paddingHorizontal: theme.spacing.lg, marginTop: theme.spacing.md },
  miniCard: {
    flex: 1, padding: theme.spacing.md, borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceSecondary, borderWidth: 1, borderColor: theme.color.border,
    gap: 4,
  },
  miniTitle: { color: theme.color.onSurface, fontSize: 15, fontWeight: "800", marginTop: 4 },
  miniSub: { color: theme.color.onSurfaceSecondary, fontSize: 11 },
  importCta: {
    marginHorizontal: theme.spacing.lg, marginTop: theme.spacing.md,
    height: 48, borderRadius: theme.radius.md, backgroundColor: theme.color.brand,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
  },
  importText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1, fontSize: 12 },
  alertBadge: {
    position: "absolute", top: -6, right: -6,
    minWidth: 18, height: 18, borderRadius: 9,
    backgroundColor: theme.color.brand,
    paddingHorizontal: 4,
    alignItems: "center", justifyContent: "center",
    borderWidth: 2, borderColor: theme.color.surface,
  },
  alertBadgeText: { color: theme.color.onBrand, fontSize: 10, fontWeight: "900" },
});
