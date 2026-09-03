import Ionicons from "@react-native-vector-icons/ionicons";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Pressable, StyleSheet, Text, View, ActivityIndicator } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useState } from "react";

import { useAuth } from "@/src/AuthContext";
import { theme } from "@/src/theme";

const HERO =
  "https://images.unsplash.com/photo-1762010297288-ca543e4f0909?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NDQ2NDN8MHwxfHNlYXJjaHwxfHxydW5uaW5nJTIwdHJhY2slMjBzdGFkaXVtJTIwbGlnaHRzJTIwY2luZW1hdGljfGVufDB8fHx8MTc4ODM1MDg5NHww&ixlib=rb-4.1.0&q=85";

export default function Login() {
  const { signIn } = useAuth();
  const [busy, setBusy] = useState(false);
  const insets = useSafeAreaInsets();

  const onSignIn = async () => {
    setBusy(true);
    try {
      await signIn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <Image source={HERO} style={StyleSheet.absoluteFillObject} contentFit="cover" />
      <LinearGradient
        colors={["rgba(13,14,18,0.55)", "rgba(13,14,18,0.95)", theme.color.surface]}
        style={StyleSheet.absoluteFillObject}
      />
      <View style={[styles.content, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.brandRow}>
          <View style={styles.badge}>
            <Ionicons name="flash" size={20} color={theme.color.onBrand} />
          </View>
          <Text style={styles.brand}>TRACKTRAIL</Text>
        </View>

        <View style={{ flex: 1 }} />

        <Text style={styles.headline} testID="login-headline">
          RUN.{"\n"}RANK.{"\n"}RECRUIT.
        </Text>
        <Text style={styles.sub}>
          Track your times from middle school to college. See where you stand — county, state, national. AI-powered recruitment forecast.
        </Text>

        <Pressable style={styles.cta} onPress={onSignIn} disabled={busy} testID="login-google-button">
          {busy ? (
            <ActivityIndicator color={theme.color.onBrand} />
          ) : (
            <>
              <Ionicons name="logo-google" size={20} color={theme.color.onBrand} />
              <Text style={styles.ctaText}>Continue with Google</Text>
            </>
          )}
        </Pressable>
        <View style={styles.linkNote} testID="login-link-note">
          <Ionicons name="link" size={14} color={theme.color.brandSecondary} />
          <Text style={styles.linkNoteText}>
            After sign-in you can link your <Text style={{ fontWeight: "800" }}>MileSplit</Text> or <Text style={{ fontWeight: "800" }}>Athletic.net</Text> profile so coaches can find you.
          </Text>
        </View>
        <Text style={styles.tos}>By continuing you agree to age-appropriate use. Ages 11-18.</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.surface },
  content: { flex: 1, paddingHorizontal: theme.spacing.xl },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  badge: {
    width: 32, height: 32, borderRadius: 8, backgroundColor: theme.color.brand,
    alignItems: "center", justifyContent: "center",
  },
  brand: { color: theme.color.onSurface, fontSize: 18, fontWeight: "900", letterSpacing: 2 },
  headline: {
    color: theme.color.onSurface,
    fontSize: 64,
    lineHeight: 62,
    fontWeight: "900",
    letterSpacing: -2,
    marginBottom: theme.spacing.md,
  },
  sub: { color: theme.color.onSurfaceSecondary, fontSize: 15, lineHeight: 22, marginBottom: theme.spacing.xl },
  cta: {
    backgroundColor: theme.color.brand,
    height: 56, borderRadius: theme.radius.md,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10,
  },
  ctaText: { color: theme.color.onBrand, fontSize: 16, fontWeight: "800", letterSpacing: 0.5 },
  linkNote: {
    flexDirection: "row", alignItems: "flex-start", gap: 8,
    marginTop: theme.spacing.md, padding: theme.spacing.md,
    borderRadius: theme.radius.md, backgroundColor: "rgba(255,74,34,0.08)",
    borderWidth: 1, borderColor: "rgba(255,74,34,0.3)",
  },
  linkNoteText: { color: theme.color.onSurfaceTertiary, fontSize: 12, lineHeight: 18, flex: 1 },
  tos: { color: theme.color.onSurfaceSecondary, fontSize: 11, textAlign: "center", marginTop: theme.spacing.md },
});
