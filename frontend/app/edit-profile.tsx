import Ionicons from "@react-native-vector-icons/ionicons";
import { useRouter } from "expo-router";
import { useState } from "react";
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

import { useAuth } from "@/src/AuthContext";
import { apiFetch } from "@/src/api";
import { theme } from "@/src/theme";

export default function EditProfile() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, refresh } = useAuth();
  const [name, setName] = useState(user?.name || "");
  const [grade, setGrade] = useState(user?.grade || "");
  const [school, setSchool] = useState(user?.school || "");
  const [county, setCounty] = useState(user?.county || "");
  const [state, setState] = useState(user?.state || "");
  const [region, setRegion] = useState(user?.region || "");
  const [gender, setGender] = useState<string | undefined>(user?.gender);
  const [role, setRole] = useState<string>(user?.role || "athlete");
  const [milesplit, setMilesplit] = useState(user?.milesplit_url || "");
  const [athleticNet, setAthleticNet] = useState(user?.athletic_net_url || "");
  const [strava, setStrava] = useState(user?.strava_url || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    setError("");
    setBusy(true);
    try {
      await apiFetch("/users/me", {
        method: "PUT",
        body: JSON.stringify({
          name, grade, school, county, state, region, gender, role,
          milesplit_url: milesplit, athletic_net_url: athleticNet, strava_url: strava,
        }),
      });
      await refresh();
      router.back();
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.color.surface }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 40 }}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} testID="edit-close">
            <Ionicons name="close" size={26} color={theme.color.onSurface} />
          </Pressable>
          <Text style={styles.title}>EDIT PROFILE</Text>
          <View style={{ width: 26 }} />
        </View>

        <View style={styles.form}>
          <Field label="Name" value={name} onChangeText={setName} testID="edit-name" />
          <Field label="Grade (8-12)" value={grade} onChangeText={setGrade} keyboardType="number-pad" testID="edit-grade" />
          <Field label="School" value={school} onChangeText={setSchool} testID="edit-school" />
          <Field label="County" value={county} onChangeText={setCounty} testID="edit-county" />
          <Field label="State (e.g. FL)" value={state} onChangeText={setState} testID="edit-state" />
          <Field label="Region" value={region} onChangeText={setRegion} testID="edit-region" />

          <Text style={styles.label}>GENDER</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {[
              { id: "M", label: "Male" },
              { id: "F", label: "Female" },
            ].map((g) => (
              <Pressable
                key={g.id}
                style={[styles.gender, gender === g.id && styles.genderActive]}
                onPress={() => setGender(g.id)}
                testID={`edit-gender-${g.id}`}
              >
                <Text style={[styles.genderText, gender === g.id && { color: theme.color.onBrand }]}>{g.label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>ROLE</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {[
              { id: "athlete", label: "Athlete" },
              { id: "coach", label: "Coach" },
            ].map((r) => (
              <Pressable
                key={r.id}
                style={[styles.gender, role === r.id && styles.genderActive]}
                onPress={() => setRole(r.id)}
                testID={`edit-role-${r.id}`}
              >
                <Text style={[styles.genderText, role === r.id && { color: theme.color.onBrand }]}>{r.label}</Text>
              </Pressable>
            ))}
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Text style={[styles.label, { marginTop: theme.spacing.xl }]}>ONLINE PROFILES (OPTIONAL)</Text>
          <Text style={{ color: theme.color.onSurfaceSecondary, fontSize: 11, marginBottom: 8 }}>
            Paste your public profile URL so coaches & scouts can find you.
          </Text>
          <Field label="MileSplit URL" value={milesplit} onChangeText={setMilesplit} autoCapitalize="none" placeholder="https://fl.milesplit.com/athletes/..." testID="edit-milesplit" />
          <Field label="Athletic.net URL" value={athleticNet} onChangeText={setAthleticNet} autoCapitalize="none" placeholder="https://www.athletic.net/..." testID="edit-athleticnet" />
          <Field label="Strava URL" value={strava} onChangeText={setStrava} autoCapitalize="none" placeholder="https://www.strava.com/athletes/..." testID="edit-strava" />

          <Pressable style={styles.save} onPress={save} disabled={busy} testID="edit-save">
            {busy ? <ActivityIndicator color={theme.color.onBrand} /> : (
              <>
                <Ionicons name="checkmark" size={20} color={theme.color.onBrand} />
                <Text style={styles.saveText}>SAVE</Text>
              </>
            )}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({ label, ...rest }: any) {
  return (
    <>
      <Text style={styles.label}>{label.toUpperCase()}</Text>
      <TextInput
        style={styles.input}
        placeholderTextColor={theme.color.onSurfaceSecondary}
        {...rest}
      />
    </>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md },
  title: { color: theme.color.onSurface, fontSize: 18, fontWeight: "900", letterSpacing: 2 },
  form: { paddingHorizontal: theme.spacing.lg },
  label: { color: theme.color.onSurfaceSecondary, fontSize: 11, fontWeight: "900", letterSpacing: 2, marginTop: theme.spacing.md, marginBottom: 6 },
  input: {
    backgroundColor: theme.color.surfaceSecondary, color: theme.color.onSurface,
    borderRadius: theme.radius.md, paddingHorizontal: 14, height: 48, fontSize: 15,
    borderWidth: 1, borderColor: theme.color.border,
  },
  gender: {
    flex: 1, height: 48, borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceSecondary,
    borderWidth: 1, borderColor: theme.color.border,
    alignItems: "center", justifyContent: "center",
  },
  genderActive: { backgroundColor: theme.color.brand, borderColor: theme.color.brand },
  genderText: { color: theme.color.onSurface, fontWeight: "800" },
  error: { color: theme.color.error, marginTop: 10, fontSize: 12 },
  save: {
    height: 52, borderRadius: theme.radius.md, backgroundColor: theme.color.brand,
    marginTop: theme.spacing.xl,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
  },
  saveText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1 },
});
