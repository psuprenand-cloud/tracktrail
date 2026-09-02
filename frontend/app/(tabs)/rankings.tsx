import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { apiFetch } from "@/src/api";
import { EVENTS, theme } from "@/src/theme";

type Row = {
  rank: number;
  name: string;
  school?: string;
  time_display: string;
  is_you: boolean;
};

const SCOPES = [
  { id: "county", label: "County" },
  { id: "region", label: "Region" },
  { id: "state", label: "State" },
  { id: "national", label: "National" },
];

export default function Rankings() {
  const insets = useSafeAreaInsets();
  const [event, setEvent] = useState("1600m");
  const [scope, setScope] = useState("state");
  const [rows, setRows] = useState<Row[]>([]);
  const [myRank, setMyRank] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const data = await apiFetch(`/rankings?event=${encodeURIComponent(event)}&scope=${scope}`);
        if (!cancelled) {
          setRows(data.rows || []);
          setMyRank(data.my_rank);
        }
      } catch {
        if (!cancelled) setRows([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [event, scope]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Text style={styles.title}>RANKINGS</Text>
        <Text style={styles.sub}>Your standing across the ladder</Text>
      </View>

      {/* Scope chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}
      >
        {SCOPES.map((s) => (
          <Pressable
            key={s.id}
            onPress={() => setScope(s.id)}
            style={[styles.chip, scope === s.id && styles.chipActive]}
            testID={`rank-scope-${s.id}`}
          >
            <Text style={[styles.chipText, scope === s.id && styles.chipTextActive]}>
              {s.label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {/* Event chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}
      >
        {EVENTS.map((e) => (
          <Pressable
            key={e.id}
            onPress={() => setEvent(e.id)}
            style={[styles.chip, event === e.id && styles.chipActive]}
            testID={`rank-event-${e.id}`}
          >
            <Text style={[styles.chipText, event === e.id && styles.chipTextActive]}>
              {e.label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {myRank ? (
        <View style={styles.myRank}>
          <Text style={styles.myRankLabel}>YOUR RANK</Text>
          <Text style={styles.myRankNum}>#{myRank}</Text>
        </View>
      ) : null}

      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        {loading ? (
          <ActivityIndicator color={theme.color.brand} style={{ marginTop: 32 }} />
        ) : rows.length === 0 ? (
          <Text style={styles.empty}>No athletes yet in this scope. Log a race!</Text>
        ) : (
          rows.map((r) => (
            <View
              key={`${r.rank}-${r.name}`}
              style={[styles.row, r.is_you && styles.rowYou]}
            >
              <Text style={[styles.rank, r.is_you && styles.rankYou]}>#{r.rank}</Text>
              <View style={{ flex: 1, marginHorizontal: 12 }}>
                <Text style={[styles.name, r.is_you && { color: theme.color.brand }]} numberOfLines={1}>
                  {r.name}
                </Text>
                <Text style={styles.school} numberOfLines={1}>{r.school || "—"}</Text>
              </View>
              <Text style={styles.time}>{r.time_display}</Text>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.sm },
  title: { color: theme.color.onSurface, fontSize: 28, fontWeight: "900", letterSpacing: -1 },
  sub: { color: theme.color.onSurfaceSecondary, fontSize: 13, marginTop: 2 },
  chipRow: {
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
    gap: theme.spacing.sm,
    alignItems: "center",
    height: 56,
  },
  chip: {
    height: 36, paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceSecondary,
    borderWidth: 1, borderColor: theme.color.border,
    alignItems: "center", justifyContent: "center",
    flexShrink: 0,
  },
  chipActive: { backgroundColor: theme.color.brand, borderColor: theme.color.brand },
  chipText: { color: theme.color.onSurfaceSecondary, fontSize: 13, fontWeight: "700" },
  chipTextActive: { color: theme.color.onBrand },
  myRank: {
    flexDirection: "row", alignItems: "baseline", gap: 10,
    marginHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderTopWidth: 1, borderBottomWidth: 1, borderColor: theme.color.border,
  },
  myRankLabel: { color: theme.color.brandSecondary, fontSize: 11, fontWeight: "900", letterSpacing: 2 },
  myRankNum: { color: theme.color.onSurface, fontSize: 32, fontWeight: "900", letterSpacing: -1 },
  row: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.md,
    borderBottomWidth: 1, borderBottomColor: theme.color.divider,
  },
  rowYou: {
    backgroundColor: theme.color.surfaceTertiary,
    borderLeftWidth: 3, borderLeftColor: theme.color.brand,
  },
  rank: { color: theme.color.onSurfaceSecondary, fontSize: 14, fontWeight: "800", width: 44 },
  rankYou: { color: theme.color.brand },
  name: { color: theme.color.onSurface, fontSize: 15, fontWeight: "700" },
  school: { color: theme.color.onSurfaceSecondary, fontSize: 11, marginTop: 2 },
  time: { color: theme.color.onSurface, fontSize: 18, fontWeight: "900", letterSpacing: -0.5 },
  empty: { color: theme.color.onSurfaceSecondary, textAlign: "center", padding: 24 },
});
