import Ionicons from "@react-native-vector-icons/ionicons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { apiFetch } from "@/src/api";
import { EVENTS, theme } from "@/src/theme";

type Team = { team_id: string; name: string; code: string; owner_id: string };
type Digest = {
  week_race_count: number;
  athlete_count: number;
  top_athletes: {
    user_id: string; name: string; grade?: string; avatar_url?: string;
    week_race_count: number; prs: Record<string, string>;
  }[];
};
type Workout = {
  workout_id: string; team_id: string; coach_id: string;
  title: string; description: string; date: string;
  target_event?: string; target_pace?: string;
};

export default function Coach() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [teams, setTeams] = useState<Team[]>([]);
  const [team, setTeam] = useState<Team | null>(null);
  const [digest, setDigest] = useState<Digest | null>(null);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [tab, setTab] = useState<"digest" | "workouts">("digest");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // workout form
  const [wTitle, setWTitle] = useState("");
  const [wDesc, setWDesc] = useState("");
  const [wDate, setWDate] = useState(new Date().toISOString().slice(0, 10));
  const [wEvent, setWEvent] = useState<string>("");
  const [wPace, setWPace] = useState("");
  const [wBusy, setWBusy] = useState(false);

  const loadTeams = useCallback(async () => {
    try {
      const data = await apiFetch("/teams/me");
      setTeams(data.teams || []);
      if (data.teams?.length && !team) setTeam(data.teams[0]);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [team]);

  const loadTeamData = useCallback(async () => {
    if (!team) return;
    try {
      const [d, w] = await Promise.all([
        apiFetch(`/teams/${team.team_id}/digest`),
        apiFetch(`/workouts/team/${team.team_id}`),
      ]);
      setDigest(d);
      setWorkouts(w.workouts || []);
    } catch (e: any) {
      setError(String(e?.message || e));
    }
  }, [team]);

  useEffect(() => { loadTeams(); }, [loadTeams]);
  useEffect(() => { loadTeamData(); }, [loadTeamData]);

  const createWorkout = async () => {
    if (!team) return;
    if (!wTitle.trim() || !wDesc.trim()) return setError("Title and description required");
    setWBusy(true); setError("");
    try {
      await apiFetch("/workouts", {
        method: "POST",
        body: JSON.stringify({
          team_id: team.team_id,
          title: wTitle, description: wDesc, date: wDate,
          target_event: wEvent || undefined, target_pace: wPace || undefined,
        }),
      });
      setWTitle(""); setWDesc(""); setWPace(""); setWEvent("");
      await loadTeamData();
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setWBusy(false);
    }
  };

  const deleteWorkout = async (id: string) => {
    try { await apiFetch(`/workouts/${id}`, { method: "DELETE" }); await loadTeamData(); } catch {}
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: theme.color.surface }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 40 }}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} testID="coach-close">
            <Ionicons name="chevron-back" size={26} color={theme.color.onSurface} />
          </Pressable>
          <Text style={styles.title}>COACH</Text>
          <View style={{ width: 26 }} />
        </View>

        {loading ? (
          <ActivityIndicator color={theme.color.brand} style={{ marginTop: 24 }} />
        ) : teams.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="school" size={48} color={theme.color.brand} />
            <Text style={styles.emptyText}>Create a team first to unlock Coach Mode.</Text>
            <Pressable style={styles.cta} onPress={() => router.replace("/team")} testID="coach-open-team">
              <Text style={styles.ctaText}>GO TO TEAMS</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {teams.length > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {teams.map((t) => (
                  <Pressable
                    key={t.team_id}
                    style={[styles.chip, team?.team_id === t.team_id && styles.chipActive]}
                    onPress={() => setTeam(t)}
                    testID={`coach-team-${t.team_id}`}
                  >
                    <Text style={[styles.chipText, team?.team_id === t.team_id && { color: theme.color.onBrand }]}>{t.name}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}

            <View style={styles.segment}>
              <Pressable style={[styles.segItem, tab === "digest" && styles.segActive]} onPress={() => setTab("digest")} testID="coach-tab-digest">
                <Text style={[styles.segText, tab === "digest" && { color: theme.color.onBrand }]}>WEEKLY DIGEST</Text>
              </Pressable>
              <Pressable style={[styles.segItem, tab === "workouts" && styles.segActive]} onPress={() => setTab("workouts")} testID="coach-tab-workouts">
                <Text style={[styles.segText, tab === "workouts" && { color: theme.color.onBrand }]}>WORKOUTS</Text>
              </Pressable>
            </View>

            {tab === "digest" && digest && (
              <>
                <View style={styles.summaryRow}>
                  <Stat label="ATHLETES" value={String(digest.athlete_count)} />
                  <Stat label="WEEK RACES" value={String(digest.week_race_count)} />
                </View>
                <Text style={styles.section}>TOP ATHLETES (7 DAYS)</Text>
                {digest.top_athletes.map((a) => (
                  <View key={a.user_id} style={styles.athleteRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.athleteName}>{a.name}</Text>
                      <Text style={styles.athleteSub}>
                        {a.week_race_count} race{a.week_race_count === 1 ? "" : "s"} this week · {Object.keys(a.prs).length} PR{Object.keys(a.prs).length === 1 ? "" : "s"}
                      </Text>
                    </View>
                    <Text style={styles.badge}>{a.week_race_count}</Text>
                  </View>
                ))}
              </>
            )}

            {tab === "workouts" && (
              <>
                {team && team.owner_id ? (
                  <View style={styles.form}>
                    <Text style={styles.formTitle}>NEW WORKOUT</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="Title (e.g. Tempo 4 × 800m)"
                      placeholderTextColor={theme.color.onSurfaceSecondary}
                      value={wTitle}
                      onChangeText={setWTitle}
                      testID="coach-w-title"
                    />
                    <TextInput
                      style={[styles.input, { height: 84, textAlignVertical: "top", paddingTop: 12 }]}
                      placeholder="Description / splits / notes"
                      placeholderTextColor={theme.color.onSurfaceSecondary}
                      value={wDesc}
                      onChangeText={setWDesc}
                      multiline
                      testID="coach-w-desc"
                    />
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        placeholder="Date"
                        placeholderTextColor={theme.color.onSurfaceSecondary}
                        value={wDate}
                        onChangeText={setWDate}
                        testID="coach-w-date"
                      />
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        placeholder="Target pace (opt)"
                        placeholderTextColor={theme.color.onSurfaceSecondary}
                        value={wPace}
                        onChangeText={setWPace}
                        testID="coach-w-pace"
                      />
                    </View>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 8, alignItems: "center" }}>
                      {EVENTS.map((e) => (
                        <Pressable key={e.id} style={[styles.miniChip, wEvent === e.id && styles.miniChipActive]} onPress={() => setWEvent(wEvent === e.id ? "" : e.id)}>
                          <Text style={[styles.miniChipText, wEvent === e.id && { color: theme.color.onBrand }]}>{e.label}</Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                    <Pressable style={styles.cta} onPress={createWorkout} disabled={wBusy} testID="coach-w-save">
                      {wBusy ? <ActivityIndicator color={theme.color.onBrand} /> : (
                        <>
                          <Ionicons name="add" size={18} color={theme.color.onBrand} />
                          <Text style={styles.ctaText}>ADD WORKOUT</Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                ) : null}

                <Text style={styles.section}>UPCOMING & PAST</Text>
                {workouts.length === 0 ? (
                  <Text style={styles.emptyLine}>No workouts yet.</Text>
                ) : workouts.map((w) => (
                  <View key={w.workout_id} style={styles.workoutCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.wDate}>{w.date}</Text>
                      <Text style={styles.wTitle}>{w.title}</Text>
                      <Text style={styles.wDesc}>{w.description}</Text>
                      {(w.target_event || w.target_pace) ? (
                        <Text style={styles.wMeta}>{w.target_event || ""}{w.target_event && w.target_pace ? " · " : ""}{w.target_pace ? `Pace ${w.target_pace}` : ""}</Text>
                      ) : null}
                    </View>
                    <Pressable onPress={() => deleteWorkout(w.workout_id)} hitSlop={10} testID={`coach-w-delete-${w.workout_id}`}>
                      <Ionicons name="trash-outline" size={18} color={theme.color.onSurfaceSecondary} />
                    </Pressable>
                  </View>
                ))}
              </>
            )}

            {error ? <Text style={styles.error}>{error}</Text> : null}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md },
  title: { color: theme.color.onSurface, fontSize: 18, fontWeight: "900", letterSpacing: 2 },
  chipRow: { paddingHorizontal: theme.spacing.lg, gap: theme.spacing.sm, alignItems: "center", height: 56 },
  chip: { height: 36, paddingHorizontal: theme.spacing.md, flexShrink: 0, backgroundColor: theme.color.surfaceSecondary, borderRadius: theme.radius.pill, borderWidth: 1, borderColor: theme.color.border, alignItems: "center", justifyContent: "center" },
  chipActive: { backgroundColor: theme.color.brand, borderColor: theme.color.brand },
  chipText: { color: theme.color.onSurfaceSecondary, fontSize: 13, fontWeight: "700" },
  segment: {
    flexDirection: "row", marginHorizontal: theme.spacing.lg, marginTop: theme.spacing.md,
    backgroundColor: theme.color.surfaceSecondary, borderRadius: theme.radius.md, padding: 4,
    borderWidth: 1, borderColor: theme.color.border,
  },
  segItem: { flex: 1, height: 40, borderRadius: theme.radius.md, alignItems: "center", justifyContent: "center" },
  segActive: { backgroundColor: theme.color.brand },
  segText: { color: theme.color.onSurfaceSecondary, fontWeight: "800", fontSize: 12, letterSpacing: 1 },
  summaryRow: { flexDirection: "row", gap: 8, paddingHorizontal: theme.spacing.lg, marginTop: theme.spacing.lg },
  stat: { flex: 1, padding: theme.spacing.md, borderRadius: theme.radius.md, backgroundColor: theme.color.surfaceSecondary, borderWidth: 1, borderColor: theme.color.border },
  statValue: { color: theme.color.onSurface, fontSize: 28, fontWeight: "900", letterSpacing: -1 },
  statLabel: { color: theme.color.brandSecondary, fontSize: 10, fontWeight: "900", letterSpacing: 2, marginTop: 2 },
  section: { color: theme.color.onSurfaceSecondary, fontSize: 11, fontWeight: "900", letterSpacing: 2, marginTop: theme.spacing.xl, marginBottom: theme.spacing.sm, paddingHorizontal: theme.spacing.lg },
  athleteRow: {
    flexDirection: "row", alignItems: "center", marginHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md, borderBottomWidth: 1, borderBottomColor: theme.color.divider,
  },
  athleteName: { color: theme.color.onSurface, fontSize: 15, fontWeight: "700" },
  athleteSub: { color: theme.color.onSurfaceSecondary, fontSize: 11, marginTop: 2 },
  badge: {
    color: theme.color.onBrand, backgroundColor: theme.color.brand,
    fontWeight: "900", fontSize: 12, paddingHorizontal: 10, paddingVertical: 4, borderRadius: theme.radius.pill,
    overflow: "hidden",
  },
  form: { paddingHorizontal: theme.spacing.lg, marginTop: theme.spacing.md, gap: 8 },
  formTitle: { color: theme.color.onSurfaceSecondary, fontSize: 11, fontWeight: "900", letterSpacing: 2 },
  input: {
    height: 48, borderRadius: theme.radius.md, paddingHorizontal: 14,
    backgroundColor: theme.color.surfaceSecondary, color: theme.color.onSurface, fontSize: 15,
    borderWidth: 1, borderColor: theme.color.border,
  },
  miniChip: {
    height: 32, paddingHorizontal: 12, borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceSecondary, borderWidth: 1, borderColor: theme.color.border,
    alignItems: "center", justifyContent: "center", flexShrink: 0,
  },
  miniChipActive: { backgroundColor: theme.color.brand, borderColor: theme.color.brand },
  miniChipText: { color: theme.color.onSurfaceSecondary, fontSize: 11, fontWeight: "700" },
  cta: {
    height: 48, borderRadius: theme.radius.md, backgroundColor: theme.color.brand,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 8,
  },
  ctaText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1 },
  workoutCard: {
    flexDirection: "row", marginHorizontal: theme.spacing.lg, marginBottom: 8,
    padding: theme.spacing.md, borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceSecondary, borderWidth: 1, borderColor: theme.color.border,
    gap: 10,
  },
  wDate: { color: theme.color.brand, fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  wTitle: { color: theme.color.onSurface, fontSize: 15, fontWeight: "800", marginTop: 2 },
  wDesc: { color: theme.color.onSurfaceTertiary, fontSize: 13, marginTop: 4, lineHeight: 18 },
  wMeta: { color: theme.color.onSurfaceSecondary, fontSize: 11, marginTop: 6 },
  emptyLine: { color: theme.color.onSurfaceSecondary, textAlign: "center", padding: 20 },
  empty: { alignItems: "center", paddingVertical: theme.spacing.xxl, gap: 12 },
  emptyText: { color: theme.color.onSurfaceSecondary, fontSize: 14, paddingHorizontal: theme.spacing.xl, textAlign: "center" },
  error: { color: theme.color.error, marginTop: 10, paddingHorizontal: theme.spacing.lg, fontSize: 13 },
});
