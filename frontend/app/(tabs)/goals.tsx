import Ionicons from "@react-native-vector-icons/ionicons";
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
import { LineChart } from "react-native-gifted-charts";

import { apiFetch } from "@/src/api";
import { EVENTS, formatTime, parseTime, theme } from "@/src/theme";

type Goal = {
  goal_id: string;
  event: string;
  target_time_seconds: number;
  target_time_display: string;
  target_date: string;
  current_pr_seconds?: number | null;
  trajectory: { week: number; seconds: number }[];
};

export default function Goals() {
  const insets = useSafeAreaInsets();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [event, setEvent] = useState("1600m");
  const [target, setTarget] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await apiFetch("/goals/me");
      setGoals(data.goals || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const create = async () => {
    setError("");
    const seconds = parseTime(target);
    if (!seconds) return setError("Enter a valid time like 4:15 or 55.3");
    if (!date) return setError("Enter a target date");
    setBusy(true);
    try {
      await apiFetch("/goals", {
        method: "POST",
        body: JSON.stringify({
          event,
          target_time_seconds: seconds,
          target_time_display: formatTime(seconds),
          target_date: date,
        }),
      });
      setTarget("");
      setDate("");
      await load();
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  const del = async (id: string) => {
    await apiFetch(`/goals/${id}`, { method: "DELETE" });
    await load();
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.color.surface }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 40 }}>
        <View style={styles.header}>
          <Text style={styles.title}>GOALS</Text>
          <Text style={styles.sub}>Set a target PR, watch your trajectory</Text>
        </View>

        {/* Form */}
        <View style={styles.form}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {EVENTS.map((e) => (
              <Pressable
                key={e.id}
                onPress={() => setEvent(e.id)}
                style={[styles.chip, event === e.id && styles.chipActive]}
                testID={`goal-event-${e.id}`}
              >
                <Text style={[styles.chipText, event === e.id && styles.chipTextActive]}>
                  {e.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          <TextInput
            style={styles.input}
            placeholder="Target time (e.g. 4:15 or 55.3)"
            placeholderTextColor={theme.color.onSurfaceSecondary}
            value={target}
            onChangeText={setTarget}
            testID="goal-time-input"
          />
          <TextInput
            style={styles.input}
            placeholder="Target date (YYYY-MM-DD)"
            placeholderTextColor={theme.color.onSurfaceSecondary}
            value={date}
            onChangeText={setDate}
            testID="goal-date-input"
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable style={styles.cta} onPress={create} disabled={busy} testID="goal-create-button">
            {busy ? <ActivityIndicator color={theme.color.onBrand} /> : (
              <>
                <Ionicons name="flag" size={16} color={theme.color.onBrand} />
                <Text style={styles.ctaText}>SET GOAL</Text>
              </>
            )}
          </Pressable>
        </View>

        {/* Goals list */}
        <Text style={styles.sectionTitle}>YOUR GOALS</Text>
        {loading ? (
          <ActivityIndicator color={theme.color.brand} style={{ marginTop: 16 }} />
        ) : goals.length === 0 ? (
          <Text style={styles.empty}>No goals yet. Set your first one above.</Text>
        ) : (
          goals.map((g) => {
            const chartData = g.trajectory.map((p) => ({ value: p.seconds, label: `W${p.week}` }));
            return (
              <View key={g.goal_id} style={styles.goalCard}>
                <View style={styles.goalHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.goalEvent}>{g.event}</Text>
                    <Text style={styles.goalTime}>{g.target_time_display}</Text>
                    <Text style={styles.goalDate}>by {g.target_date}</Text>
                  </View>
                  <Pressable onPress={() => del(g.goal_id)} hitSlop={10} testID={`goal-delete-${g.goal_id}`}>
                    <Ionicons name="trash-outline" size={18} color={theme.color.onSurfaceSecondary} />
                  </Pressable>
                </View>
                {g.current_pr_seconds != null && chartData.length > 1 ? (
                  <View style={{ marginTop: 12, alignItems: "flex-start" }}>
                    <LineChart
                      data={chartData}
                      thickness={3}
                      color={theme.color.brand}
                      hideDataPoints={false}
                      dataPointsColor={theme.color.brandSecondary}
                      hideRules
                      yAxisColor={theme.color.border}
                      xAxisColor={theme.color.border}
                      yAxisTextStyle={{ color: theme.color.onSurfaceSecondary, fontSize: 10 }}
                      xAxisLabelTextStyle={{ color: theme.color.onSurfaceSecondary, fontSize: 10 }}
                      curved
                      height={140}
                      width={260}
                      initialSpacing={10}
                      spacing={40}
                    />
                    <Text style={styles.trajNote}>
                      From {formatTime(g.current_pr_seconds)} → {g.target_time_display}
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.trajNote}>Log a race for this event to see your trajectory.</Text>
                )}
              </View>
            );
          })
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md },
  title: { color: theme.color.onSurface, fontSize: 28, fontWeight: "900", letterSpacing: -1 },
  sub: { color: theme.color.onSurfaceSecondary, fontSize: 13, marginTop: 2 },
  form: {
    marginHorizontal: theme.spacing.lg,
    padding: theme.spacing.md,
    backgroundColor: theme.color.surfaceSecondary,
    borderRadius: theme.radius.md,
    borderWidth: 1, borderColor: theme.color.border,
  },
  chipRow: { gap: theme.spacing.sm, paddingVertical: theme.spacing.xs, height: 52, alignItems: "center" },
  chip: {
    height: 36, paddingHorizontal: theme.spacing.md,
    backgroundColor: theme.color.surfaceTertiary,
    borderRadius: theme.radius.pill, alignItems: "center", justifyContent: "center",
    flexShrink: 0,
  },
  chipActive: { backgroundColor: theme.color.brand },
  chipText: { color: theme.color.onSurfaceSecondary, fontSize: 12, fontWeight: "700" },
  chipTextActive: { color: theme.color.onBrand },
  input: {
    backgroundColor: theme.color.surfaceTertiary,
    color: theme.color.onSurface,
    borderRadius: theme.radius.md, paddingHorizontal: 14, height: 48,
    marginTop: theme.spacing.sm,
    fontSize: 15,
  },
  error: { color: theme.color.error, fontSize: 12, marginTop: 8 },
  cta: {
    height: 48, borderRadius: theme.radius.md, backgroundColor: theme.color.brand,
    marginTop: theme.spacing.md,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
  },
  ctaText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1, fontSize: 14 },
  sectionTitle: {
    color: theme.color.onSurface, fontSize: 13, fontWeight: "900", letterSpacing: 2,
    marginTop: theme.spacing.xl, marginBottom: theme.spacing.md, paddingHorizontal: theme.spacing.lg,
  },
  empty: { color: theme.color.onSurfaceSecondary, textAlign: "center", padding: 24 },
  goalCard: {
    marginHorizontal: theme.spacing.lg,
    padding: theme.spacing.md, marginBottom: theme.spacing.md,
    backgroundColor: theme.color.surfaceSecondary,
    borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.border,
  },
  goalHead: { flexDirection: "row", alignItems: "flex-start" },
  goalEvent: { color: theme.color.brand, fontSize: 12, fontWeight: "900", letterSpacing: 1 },
  goalTime: { color: theme.color.onSurface, fontSize: 32, fontWeight: "900", letterSpacing: -1, marginTop: 4 },
  goalDate: { color: theme.color.onSurfaceSecondary, fontSize: 12, marginTop: 2 },
  trajNote: { color: theme.color.onSurfaceSecondary, fontSize: 11, marginTop: 8 },
});
