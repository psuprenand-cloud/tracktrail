import Ionicons from "@react-native-vector-icons/ionicons";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useState } from "react";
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

const BG =
  "https://images.unsplash.com/photo-1549896869-ca27eeffe4fb?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA1MTN8MHwxfHNlYXJjaHwxfHxyZWQlMjBydW5uaW5nJTIwdHJhY2slMjBsYW5lcyUyMGF0aGxldGljfGVufDB8fHx8MTc4ODM1MDkyOXww&ixlib=rb-4.1.0&q=85";

type Tier = { fit_pct: number; tier: string; notes: string; example_schools: string[] };
type Forecast = {
  d1?: Tier; d2?: Tier; d3?: Tier;
  focus_event?: string; one_line_summary?: string; next_milestone?: string;
  raw?: string;
};

export default function Recruitment() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [focus, setFocus] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [forecast, setForecast] = useState<Forecast | null>(null);

  const run = async () => {
    setError("");
    setBusy(true);
    setForecast(null);
    try {
      const data = await apiFetch("/recruitment/forecast", {
        method: "POST",
        body: JSON.stringify({ focus_event: focus || undefined }),
      });
      setForecast(data.forecast);
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <View style={{ height: 260, width: "100%" }}>
        <Image source={BG} style={StyleSheet.absoluteFillObject} contentFit="cover" />
        <LinearGradient
          colors={["rgba(13,14,18,0.2)", "rgba(13,14,18,0.85)", theme.color.surface]}
          style={StyleSheet.absoluteFillObject}
        />
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <Pressable onPress={() => router.back()} testID="recruit-back" hitSlop={12}>
            <Ionicons name="chevron-back" size={28} color={theme.color.onSurface} />
          </Pressable>
        </View>
        <View style={styles.heroContent}>
          <Text style={styles.heroTag}>AI FORECAST</Text>
          <Text style={styles.heroTitle}>College Recruitment{"\n"}Fit</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 40 }}>
        <Text style={styles.section}>FOCUS EVENT</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          <Pressable onPress={() => setFocus("")} style={[styles.chip, !focus && styles.chipActive]}>
            <Text style={[styles.chipText, !focus && styles.chipTextActive]}>Auto</Text>
          </Pressable>
          {EVENTS.map((e) => (
            <Pressable
              key={e.id}
              onPress={() => setFocus(e.id)}
              style={[styles.chip, focus === e.id && styles.chipActive]}
              testID={`recruit-focus-${e.id}`}
            >
              <Text style={[styles.chipText, focus === e.id && styles.chipTextActive]}>{e.label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <Pressable style={styles.cta} onPress={run} disabled={busy} testID="recruit-run">
          {busy ? <ActivityIndicator color={theme.color.onBrand} /> : (
            <>
              <Ionicons name="sparkles" size={16} color={theme.color.onBrand} />
              <Text style={styles.ctaText}>ANALYZE MY POTENTIAL</Text>
            </>
          )}
        </Pressable>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        {forecast && (
          <View style={{ marginTop: 20 }}>
            {forecast.one_line_summary && (
              <Text style={styles.summary}>{forecast.one_line_summary}</Text>
            )}
            {(["d1", "d2", "d3"] as const).map((k) => {
              const t = forecast[k];
              if (!t) return null;
              return (
                <View key={k} style={styles.tierCard} testID={`recruit-tier-${k}`}>
                  <View style={styles.tierHead}>
                    <Text style={styles.tierName}>{k.toUpperCase()}</Text>
                    <View style={styles.pctBadge}>
                      <Text style={styles.pctText}>{t.fit_pct}%</Text>
                    </View>
                  </View>
                  <Text style={styles.tierTier}>{(t.tier || "").toUpperCase()}</Text>
                  <Text style={styles.tierNotes}>{t.notes}</Text>
                  {t.example_schools?.length ? (
                    <View style={styles.schoolWrap}>
                      {t.example_schools.map((s) => (
                        <View key={s} style={styles.schoolPill}>
                          <Text style={styles.schoolText}>{s}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })}
            {forecast.next_milestone ? (
              <View style={styles.milestone}>
                <Ionicons name="trending-up" size={16} color={theme.color.brand} />
                <Text style={styles.milestoneText}>{forecast.next_milestone}</Text>
              </View>
            ) : null}
            {forecast.raw ? <Text style={styles.raw}>{forecast.raw}</Text> : null}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { position: "absolute", top: 0, left: theme.spacing.lg, right: theme.spacing.lg },
  heroContent: { position: "absolute", left: theme.spacing.lg, bottom: theme.spacing.lg },
  heroTag: { color: theme.color.brandSecondary, fontSize: 11, fontWeight: "900", letterSpacing: 2 },
  heroTitle: { color: theme.color.onSurface, fontSize: 32, fontWeight: "900", letterSpacing: -1, lineHeight: 34, marginTop: 4 },
  section: { color: theme.color.onSurfaceSecondary, fontSize: 11, fontWeight: "900", letterSpacing: 2 },
  chipRow: { paddingVertical: theme.spacing.sm, gap: theme.spacing.sm, alignItems: "center", height: 52 },
  chip: {
    height: 36, paddingHorizontal: theme.spacing.md, flexShrink: 0,
    backgroundColor: theme.color.surfaceSecondary, borderRadius: theme.radius.pill,
    borderWidth: 1, borderColor: theme.color.border,
    alignItems: "center", justifyContent: "center",
  },
  chipActive: { backgroundColor: theme.color.brand, borderColor: theme.color.brand },
  chipText: { color: theme.color.onSurfaceSecondary, fontSize: 12, fontWeight: "700" },
  chipTextActive: { color: theme.color.onBrand },
  cta: {
    height: 52, borderRadius: theme.radius.md, backgroundColor: theme.color.brand,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: theme.spacing.md,
  },
  ctaText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1 },
  error: { color: theme.color.error, fontSize: 13, marginTop: 12 },
  summary: {
    color: theme.color.onSurface, fontSize: 15, fontWeight: "600", lineHeight: 22, marginBottom: 12,
    padding: 12, backgroundColor: theme.color.brandTertiary, borderRadius: theme.radius.md,
    borderWidth: 1, borderColor: theme.color.brand,
  },
  tierCard: {
    backgroundColor: theme.color.surfaceSecondary, borderRadius: theme.radius.md,
    padding: theme.spacing.md, marginBottom: theme.spacing.md, borderWidth: 1, borderColor: theme.color.border,
  },
  tierHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tierName: { color: theme.color.onSurface, fontSize: 22, fontWeight: "900", letterSpacing: 1 },
  pctBadge: { paddingHorizontal: 10, paddingVertical: 4, backgroundColor: theme.color.brand, borderRadius: theme.radius.pill },
  pctText: { color: theme.color.onBrand, fontWeight: "900", fontSize: 14 },
  tierTier: { color: theme.color.brandSecondary, fontSize: 11, fontWeight: "800", letterSpacing: 2, marginTop: 4 },
  tierNotes: { color: theme.color.onSurfaceTertiary, fontSize: 13, lineHeight: 19, marginTop: 8 },
  schoolWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  schoolPill: { paddingHorizontal: 10, paddingVertical: 5, backgroundColor: theme.color.surfaceTertiary, borderRadius: theme.radius.pill },
  schoolText: { color: theme.color.onSurface, fontSize: 11, fontWeight: "700" },
  milestone: {
    flexDirection: "row", alignItems: "center", gap: 8,
    padding: 12, backgroundColor: theme.color.surfaceSecondary, borderRadius: theme.radius.md, marginTop: 8,
  },
  milestoneText: { color: theme.color.onSurface, fontSize: 13, flex: 1 },
  raw: { color: theme.color.onSurfaceSecondary, fontSize: 11, marginTop: 12 },
});
