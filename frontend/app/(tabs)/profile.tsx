import Ionicons from "@react-native-vector-icons/ionicons";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/src/AuthContext";
import { fileUrlWithToken } from "@/src/api";
import { theme } from "@/src/theme";

export default function Profile() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, signOut, refresh } = useAuth();
  const [avatarUri, setAvatarUri] = useState<string | null>(null);

  const loadAvatar = useCallback(async () => {
    if (user?.avatar_url) setAvatarUri(await fileUrlWithToken(user.avatar_url));
    else setAvatarUri(null);
  }, [user?.avatar_url]);

  useEffect(() => { loadAvatar(); }, [loadAvatar]);
  useEffect(() => { refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 32 }}>
        <View style={styles.header}>
          <Text style={styles.title}>PROFILE</Text>
        </View>

        <View style={styles.avatarWrap}>
          {avatarUri ? (
            <Image source={avatarUri} style={styles.avatar} contentFit="cover" />
          ) : (
            <View style={[styles.avatar, styles.avatarPlaceholder]}>
              <Ionicons name="person" size={56} color={theme.color.onSurfaceSecondary} />
            </View>
          )}
          <Text style={styles.name}>{user?.name}</Text>
          <Text style={styles.email}>{user?.email}</Text>
          <Pressable
            style={styles.avatarCta}
            onPress={() => router.push("/avatar-create")}
            testID="profile-create-avatar"
          >
            <Ionicons name="sparkles" size={14} color={theme.color.onBrand} />
            <Text style={styles.avatarCtaText}>
              {user?.avatar_url ? "REGENERATE AVATAR" : "CREATE AI AVATAR"}
            </Text>
          </Pressable>
        </View>

        <View style={styles.fieldsCard}>
          <Field label="Grade" value={user?.grade || "Not set"} />
          <Field label="School" value={user?.school || "Not set"} />
          <Field label="County" value={user?.county || "Not set"} />
          <Field label="State" value={user?.state || "Not set"} />
          <Field label="Gender" value={user?.gender === "M" ? "Male" : user?.gender === "F" ? "Female" : "Not set"} />
        </View>

        <Pressable
          style={styles.editBtn}
          onPress={() => router.push("/edit-profile")}
          testID="profile-edit-button"
        >
          <Ionicons name="create" size={16} color={theme.color.onBrand} />
          <Text style={styles.editBtnText}>EDIT PROFILE</Text>
        </Pressable>

        <Pressable
          style={styles.logoutBtn}
          onPress={signOut}
          testID="profile-logout-button"
        >
          <Ionicons name="log-out-outline" size={16} color={theme.color.error} />
          <Text style={styles.logoutText}>Sign out</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fieldRow}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.fieldValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md },
  title: { color: theme.color.onSurface, fontSize: 28, fontWeight: "900", letterSpacing: -1 },
  avatarWrap: { alignItems: "center", paddingVertical: theme.spacing.lg },
  avatar: { width: 140, height: 140, borderRadius: 70, borderWidth: 3, borderColor: theme.color.brand },
  avatarPlaceholder: { backgroundColor: theme.color.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  name: { color: theme.color.onSurface, fontSize: 22, fontWeight: "800", marginTop: 12 },
  email: { color: theme.color.onSurfaceSecondary, fontSize: 13, marginTop: 2 },
  avatarCta: {
    flexDirection: "row", alignItems: "center", gap: 6,
    marginTop: 12,
    paddingHorizontal: theme.spacing.md, height: 36,
    backgroundColor: theme.color.brand, borderRadius: theme.radius.pill,
  },
  avatarCtaText: { color: theme.color.onBrand, fontWeight: "900", fontSize: 11, letterSpacing: 1 },
  fieldsCard: {
    marginHorizontal: theme.spacing.lg, marginTop: theme.spacing.md,
    borderRadius: theme.radius.md, backgroundColor: theme.color.surfaceSecondary,
    borderWidth: 1, borderColor: theme.color.border,
  },
  fieldRow: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.md,
    borderBottomWidth: 1, borderBottomColor: theme.color.divider,
  },
  fieldLabel: { color: theme.color.onSurfaceSecondary, fontSize: 13, fontWeight: "600" },
  fieldValue: { color: theme.color.onSurface, fontSize: 14, fontWeight: "700" },
  editBtn: {
    marginHorizontal: theme.spacing.lg, marginTop: theme.spacing.lg,
    height: 48, borderRadius: theme.radius.md, backgroundColor: theme.color.brand,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
  },
  editBtnText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1 },
  logoutBtn: {
    marginHorizontal: theme.spacing.lg, marginTop: theme.spacing.md,
    height: 44, borderRadius: theme.radius.md,
    borderWidth: 1, borderColor: theme.color.error,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
  },
  logoutText: { color: theme.color.error, fontWeight: "700" },
});
