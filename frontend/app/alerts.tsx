import Ionicons from "@react-native-vector-icons/ionicons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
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
import { theme } from "@/src/theme";

type Alert = {
  alert_id: string;
  rival_name: string;
  event: string;
  rival_time_display: string;
  your_time_display: string;
  county: string;
  meet_name?: string;
  read: boolean;
  created_at: string;
};

export default function Alerts() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch("/alerts/me");
      setAlerts(data.alerts || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const markRead = async (id: string) => {
    try { await apiFetch(`/alerts/${id}/read`, { method: "POST" }); await load(); } catch {}
  };

  const readAll = async () => {
    try { await apiFetch("/alerts/read-all", { method: "POST" }); await load(); } catch {}
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} testID="alerts-close">
          <Ionicons name="chevron-back" size={26} color={theme.color.onSurface} />
        </Pressable>
        <Text style={styles.title}>RIVAL ALERTS</Text>
        <Pressable onPress={readAll} testID="alerts-read-all" hitSlop={10}>
          <Ionicons name="checkmark-done" size={22} color={theme.color.brand} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        {loading ? (
          <ActivityIndicator color={theme.color.brand} style={{ marginTop: 40 }} />
        ) : alerts.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="notifications-off" size={44} color={theme.color.onSurfaceSecondary} />
            <Text style={styles.emptyText}>No rivals faster than you. Yet 💥</Text>
            <Text style={styles.emptySub}>You'll get pinged when someone in your county posts a faster time in your event.</Text>
          </View>
        ) : (
          alerts.map((a) => (
            <Pressable
              key={a.alert_id}
              style={[styles.card, !a.read && styles.cardUnread]}
              onPress={() => markRead(a.alert_id)}
              testID={`alert-${a.alert_id}`}
            >
              <View style={styles.dotWrap}>
                <View style={[styles.dot, a.read && { backgroundColor: theme.color.onSurfaceSecondary }]} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rivalLine}>
                  <Text style={{ fontWeight: "900" }}>{a.rival_name}</Text> just ran{" "}
                  <Text style={{ color: theme.color.brand, fontWeight: "900" }}>{a.rival_time_display}</Text> in the {a.event}.
                </Text>
                <Text style={styles.sub}>
                  Your PR: {a.your_time_display} · {a.county}{a.meet_name ? ` · ${a.meet_name}` : ""}
                </Text>
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md },
  title: { color: theme.color.onSurface, fontSize: 18, fontWeight: "900", letterSpacing: 2 },
  card: {
    flexDirection: "row", padding: theme.spacing.md,
    marginHorizontal: theme.spacing.lg, marginBottom: 8,
    borderRadius: theme.radius.md, backgroundColor: theme.color.surfaceSecondary,
    borderWidth: 1, borderColor: theme.color.border,
  },
  cardUnread: { borderColor: theme.color.brand, backgroundColor: theme.color.brandTertiary },
  dotWrap: { width: 20, alignItems: "center", paddingTop: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.color.brand },
  rivalLine: { color: theme.color.onSurface, fontSize: 14, lineHeight: 20 },
  sub: { color: theme.color.onSurfaceSecondary, fontSize: 11, marginTop: 6 },
  empty: { alignItems: "center", paddingTop: 80, paddingHorizontal: 30, gap: 10 },
  emptyText: { color: theme.color.onSurface, fontSize: 16, fontWeight: "700" },
  emptySub: { color: theme.color.onSurfaceSecondary, fontSize: 13, textAlign: "center", lineHeight: 20 },
});
