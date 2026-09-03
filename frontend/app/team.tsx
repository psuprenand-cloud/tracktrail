import Ionicons from "@react-native-vector-icons/ionicons";
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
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

import { apiFetch, fileUrlWithToken } from "@/src/api";
import { EVENTS, theme } from "@/src/theme";

type Team = { team_id: string; name: string; code: string; owner_id: string };
type Member = { user_id: string; name: string; avatar_url?: string; grade?: string; prs: Record<string, { time_display: string; time_seconds: number }> };

export default function TeamScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [teams, setTeams] = useState<Team[]>([]);
  const [activeTeam, setActiveTeam] = useState<Team | null>(null);
  const [roster, setRoster] = useState<Member[]>([]);
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [event, setEvent] = useState("1600m");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loadTeams = useCallback(async () => {
    try {
      const data = await apiFetch("/teams/me");
      setTeams(data.teams || []);
      if (data.teams?.length && !activeTeam) setActiveTeam(data.teams[0]);
    } catch { /* ignore */ }
  }, [activeTeam]);

  const loadRoster = useCallback(async () => {
    if (!activeTeam) return;
    try {
      const data = await apiFetch(`/teams/${activeTeam.team_id}/roster`);
      setRoster(data.roster || []);
      // resolve avatar URLs
      const avatarMap: Record<string, string> = {};
      for (const m of data.roster || []) {
        if (m.avatar_url) avatarMap[m.user_id] = await fileUrlWithToken(m.avatar_url);
      }
      setAvatars(avatarMap);
    } catch { /* ignore */ }
  }, [activeTeam]);

  useEffect(() => { loadTeams(); }, [loadTeams]);
  useEffect(() => { loadRoster(); }, [loadRoster]);

  const create = async () => {
    setError("");
    if (!name.trim()) return setError("Team name required");
    setBusy(true);
    try {
      const data = await apiFetch("/teams", { method: "POST", body: JSON.stringify({ name }) });
      setName("");
      setActiveTeam(data.team);
      await loadTeams();
    } catch (e: any) { setError(String(e?.message || e)); } finally { setBusy(false); }
  };

  const join = async () => {
    setError("");
    if (!code.trim()) return setError("Team code required");
    setBusy(true);
    try {
      const data = await apiFetch("/teams/join", { method: "POST", body: JSON.stringify({ code }) });
      setCode("");
      setActiveTeam(data.team);
      await loadTeams();
    } catch (e: any) { setError(String(e?.message || e)); } finally { setBusy(false); }
  };

  const shareCode = async () => {
    if (!activeTeam) return;
    await Clipboard.setStringAsync(activeTeam.code);
    setError(""); setName(`Copied ${activeTeam.code} to clipboard.`);
    setTimeout(() => setName(""), 2000);
  };

  const sorted = [...roster].sort((a, b) => {
    const at = a.prs[event]?.time_seconds ?? Number.POSITIVE_INFINITY;
    const bt = b.prs[event]?.time_seconds ?? Number.POSITIVE_INFINITY;
    return at - bt;
  });

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: theme.color.surface }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 40 }}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} testID="team-close">
            <Ionicons name="chevron-back" size={26} color={theme.color.onSurface} />
          </Pressable>
          <Text style={styles.title}>TEAM</Text>
          <View style={{ width: 26 }} />
        </View>

        {/* Team switcher / create-join */}
        {teams.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {teams.map((t) => (
              <Pressable
                key={t.team_id}
                style={[styles.chip, activeTeam?.team_id === t.team_id && styles.chipActive]}
                onPress={() => setActiveTeam(t)}
                testID={`team-tab-${t.team_id}`}
              >
                <Text style={[styles.chipText, activeTeam?.team_id === t.team_id && { color: theme.color.onBrand }]}>
                  {t.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        {activeTeam ? (
          <>
            <View style={styles.codeCard}>
              <View>
                <Text style={styles.codeLabel}>INVITE CODE</Text>
                <Text style={styles.code}>{activeTeam.code}</Text>
              </View>
              <Pressable style={styles.copyBtn} onPress={shareCode} testID="team-copy-code">
                <Ionicons name="copy" size={16} color={theme.color.onBrand} />
                <Text style={styles.copyText}>COPY</Text>
              </Pressable>
            </View>

            <Text style={styles.section}>COMPARE BY EVENT</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {EVENTS.map((e) => (
                <Pressable
                  key={e.id}
                  style={[styles.chip, event === e.id && styles.chipActive]}
                  onPress={() => setEvent(e.id)}
                  testID={`team-event-${e.id}`}
                >
                  <Text style={[styles.chipText, event === e.id && { color: theme.color.onBrand }]}>{e.label}</Text>
                </Pressable>
              ))}
            </ScrollView>

            {sorted.map((m, i) => {
              const pr = m.prs[event];
              return (
                <View key={m.user_id} style={styles.memberRow}>
                  <Text style={styles.rank}>#{i + 1}</Text>
                  {avatars[m.user_id] ? (
                    <Image source={avatars[m.user_id]} style={styles.avatar} contentFit="cover" />
                  ) : (
                    <View style={[styles.avatar, styles.avatarBlank]}>
                      <Ionicons name="person" size={16} color={theme.color.onSurfaceSecondary} />
                    </View>
                  )}
                  <View style={{ flex: 1, marginHorizontal: 10 }}>
                    <Text style={styles.memberName} numberOfLines={1}>{m.name}</Text>
                    <Text style={styles.memberGrade}>{m.grade ? `Grade ${m.grade}` : "—"}</Text>
                  </View>
                  <Text style={[styles.time, !pr && { color: theme.color.onSurfaceSecondary }]}>
                    {pr ? pr.time_display : "—"}
                  </Text>
                </View>
              );
            })}
          </>
        ) : (
          <View style={styles.emptyWrap}>
            <Ionicons name="people" size={48} color={theme.color.brand} />
            <Text style={styles.emptyText}>No team yet. Create one or join with a code.</Text>
          </View>
        )}

        <View style={styles.divider} />

        <Text style={styles.section}>CREATE A TEAM</Text>
        <View style={styles.formRow}>
          <TextInput
            style={styles.input}
            placeholder="Team name"
            placeholderTextColor={theme.color.onSurfaceSecondary}
            value={name}
            onChangeText={setName}
            testID="team-create-name"
          />
          <Pressable style={styles.smallCta} onPress={create} disabled={busy} testID="team-create-button">
            {busy ? <ActivityIndicator color={theme.color.onBrand} /> : <Text style={styles.smallCtaText}>CREATE</Text>}
          </Pressable>
        </View>

        <Text style={styles.section}>JOIN WITH CODE</Text>
        <View style={styles.formRow}>
          <TextInput
            style={styles.input}
            placeholder="6-letter code"
            placeholderTextColor={theme.color.onSurfaceSecondary}
            value={code}
            onChangeText={(v) => setCode(v.toUpperCase())}
            autoCapitalize="characters"
            maxLength={6}
            testID="team-join-code"
          />
          <Pressable style={styles.smallCta} onPress={join} disabled={busy} testID="team-join-button">
            {busy ? <ActivityIndicator color={theme.color.onBrand} /> : <Text style={styles.smallCtaText}>JOIN</Text>}
          </Pressable>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md },
  title: { color: theme.color.onSurface, fontSize: 18, fontWeight: "900", letterSpacing: 2 },
  chipRow: { paddingHorizontal: theme.spacing.lg, gap: theme.spacing.sm, alignItems: "center", height: 56 },
  chip: {
    height: 36, paddingHorizontal: theme.spacing.md, flexShrink: 0,
    backgroundColor: theme.color.surfaceSecondary, borderRadius: theme.radius.pill,
    borderWidth: 1, borderColor: theme.color.border, alignItems: "center", justifyContent: "center",
  },
  chipActive: { backgroundColor: theme.color.brand, borderColor: theme.color.brand },
  chipText: { color: theme.color.onSurfaceSecondary, fontSize: 13, fontWeight: "700" },
  codeCard: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    marginHorizontal: theme.spacing.lg, padding: theme.spacing.md,
    borderRadius: theme.radius.md, backgroundColor: theme.color.brandTertiary,
    borderWidth: 1, borderColor: theme.color.brand,
  },
  codeLabel: { color: theme.color.brandSecondary, fontSize: 11, fontWeight: "900", letterSpacing: 2 },
  code: { color: theme.color.onSurface, fontSize: 30, fontWeight: "900", letterSpacing: 3, marginTop: 2 },
  copyBtn: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingHorizontal: 14, height: 40, borderRadius: theme.radius.pill,
    backgroundColor: theme.color.brand,
  },
  copyText: { color: theme.color.onBrand, fontWeight: "900", fontSize: 12 },
  section: { color: theme.color.onSurfaceSecondary, fontSize: 11, fontWeight: "900", letterSpacing: 2, marginTop: theme.spacing.xl, marginBottom: theme.spacing.sm, paddingHorizontal: theme.spacing.lg },
  memberRow: {
    flexDirection: "row", alignItems: "center",
    marginHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.md,
    borderBottomWidth: 1, borderBottomColor: theme.color.divider,
  },
  rank: { color: theme.color.onSurfaceSecondary, fontSize: 13, fontWeight: "800", width: 36 },
  avatar: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: theme.color.border },
  avatarBlank: { backgroundColor: theme.color.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  memberName: { color: theme.color.onSurface, fontSize: 15, fontWeight: "700" },
  memberGrade: { color: theme.color.onSurfaceSecondary, fontSize: 11, marginTop: 2 },
  time: { color: theme.color.onSurface, fontSize: 20, fontWeight: "900", letterSpacing: -0.5 },
  emptyWrap: { alignItems: "center", paddingVertical: theme.spacing.xxl, gap: 12 },
  emptyText: { color: theme.color.onSurfaceSecondary, fontSize: 14, paddingHorizontal: theme.spacing.xl, textAlign: "center" },
  divider: { height: 1, backgroundColor: theme.color.divider, marginTop: theme.spacing.xl, marginHorizontal: theme.spacing.lg },
  formRow: { flexDirection: "row", gap: 8, paddingHorizontal: theme.spacing.lg },
  input: {
    flex: 1, height: 48, borderRadius: theme.radius.md, paddingHorizontal: 14,
    backgroundColor: theme.color.surfaceSecondary, color: theme.color.onSurface, fontSize: 15,
    borderWidth: 1, borderColor: theme.color.border,
  },
  smallCta: {
    height: 48, paddingHorizontal: 18, borderRadius: theme.radius.md, backgroundColor: theme.color.brand,
    alignItems: "center", justifyContent: "center",
  },
  smallCtaText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1, fontSize: 13 },
  error: { color: theme.color.error, marginTop: 10, paddingHorizontal: theme.spacing.lg, fontSize: 13 },
});
