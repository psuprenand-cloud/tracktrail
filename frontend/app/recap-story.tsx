import Ionicons from "@react-native-vector-icons/ionicons";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/src/AuthContext";
import { apiFetch, fileUrlWithToken } from "@/src/api";
import { theme } from "@/src/theme";

const BG =
  "https://images.unsplash.com/photo-1762010297288-ca543e4f0909?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NDQ2NDN8MHwxfHNlYXJjaHwxfHxydW5uaW5nJTIwdHJhY2slMjBzdGFkaXVtJTIwbGlnaHRzJTIwY2luZW1hdGljfGVufDB8fHx8MTc4ODM1MDg5NHww&ixlib=rb-4.1.0&q=85";

type Frame =
  | { kind: "intro"; duration_ms: number; headline: string; subline: string }
  | { kind: "stat"; duration_ms: number; big: string; label: string }
  | { kind: "pr"; duration_ms: number; event: string; time_display: string; label: string }
  | { kind: "outro"; duration_ms: number; headline: string; subline: string };

export default function RecapStory() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const [frames, setFrames] = useState<Frame[]>([]);
  const [idx, setIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);

  const fade = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.94)).current;
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    (async () => {
      try {
        const data = await apiFetch("/recap/script");
        setFrames(data.frames || []);
        if (user?.avatar_url) setAvatarUri(await fileUrlWithToken(user.avatar_url));
      } catch (e: any) {
        setError(String(e?.message || e));
      } finally {
        setLoading(false);
      }
    })();
  }, [user?.avatar_url]);

  useEffect(() => {
    if (loading || paused || frames.length === 0) return;
    const frame = frames[idx];
    fade.setValue(0);
    scale.setValue(0.94);
    progress.setValue(0);
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 400, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(progress, { toValue: 1, duration: frame.duration_ms, easing: Easing.linear, useNativeDriver: false }),
    ]).start();
    const t = setTimeout(() => {
      if (idx < frames.length - 1) setIdx(idx + 1);
      else setPaused(true);
    }, frame.duration_ms);
    return () => clearTimeout(t);
  }, [idx, frames, loading, paused, fade, scale, progress]);

  const restart = () => { setIdx(0); setPaused(false); };
  const skip = () => { if (idx < frames.length - 1) setIdx(idx + 1); else restart(); };
  const back = () => { if (idx > 0) setIdx(idx - 1); };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={theme.color.brand} size="large" />
        <Text style={styles.centerText}>Building your recap…</Text>
      </View>
    );
  }
  if (error || frames.length === 0) {
    return (
      <View style={styles.center}>
        <Ionicons name="alert-circle" size={40} color={theme.color.error} />
        <Text style={styles.centerText}>{error || "No recap available yet."}</Text>
        <Pressable style={styles.backBtn} onPress={() => router.back()} testID="story-back">
          <Text style={styles.backText}>BACK</Text>
        </Pressable>
      </View>
    );
  }

  const frame = frames[idx];
  const progressWidth = progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] });

  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <Image source={BG} style={StyleSheet.absoluteFillObject} contentFit="cover" />
      <LinearGradient colors={["rgba(13,14,18,0.5)", "rgba(13,14,18,0.9)"]} style={StyleSheet.absoluteFillObject} />

      {/* Progress bars */}
      <View style={[styles.progressRow, { top: insets.top + 12 }]}>
        {frames.map((_, i) => (
          <View key={i} style={styles.progressBar}>
            <Animated.View
              style={[
                styles.progressFill,
                i < idx && { width: "100%" },
                i === idx && { width: progressWidth as any },
              ]}
            />
          </View>
        ))}
      </View>

      {/* Top bar */}
      <View style={[styles.topBar, { top: insets.top + 32 }]}>
        <View style={styles.avatarRow}>
          {avatarUri ? (
            <Image source={avatarUri} style={styles.avatar} contentFit="cover" />
          ) : (
            <View style={[styles.avatar, styles.avatarBlank]}>
              <Ionicons name="person" size={14} color={theme.color.onSurfaceSecondary} />
            </View>
          )}
          <Text style={styles.avatarName}>{(user?.name || "You").toUpperCase()}</Text>
        </View>
        <Pressable onPress={() => router.back()} hitSlop={12} testID="story-close">
          <Ionicons name="close" size={26} color={theme.color.onSurface} />
        </Pressable>
      </View>

      {/* Tap zones */}
      <Pressable style={styles.leftTap} onPress={back} testID="story-back-tap" />
      <Pressable style={styles.rightTap} onPress={skip} testID="story-skip-tap" />
      <Pressable
        style={styles.centerHold}
        onLongPress={() => setPaused(true)}
        onPressOut={() => paused && idx < frames.length - 1 && setPaused(false)}
        delayLongPress={200}
      />

      {/* Frame content */}
      <Animated.View style={[styles.frameWrap, { opacity: fade, transform: [{ scale }] }]}>
        {frame.kind === "intro" && (
          <>
            <Text style={styles.tag}>{(frame as any).subline}</Text>
            <Text style={styles.megaHeadline}>{(frame as any).headline}</Text>
          </>
        )}
        {frame.kind === "stat" && (
          <>
            <Text style={styles.tag}>{(frame as any).label}</Text>
            <Text style={styles.megaStat}>{(frame as any).big}</Text>
          </>
        )}
        {frame.kind === "pr" && (
          <>
            <Text style={styles.tag}>{(frame as any).label} · {(frame as any).event}</Text>
            <Text style={styles.megaStat}>{(frame as any).time_display}</Text>
          </>
        )}
        {frame.kind === "outro" && (
          <>
            <Text style={styles.megaHeadline}>{(frame as any).headline}</Text>
            <Text style={[styles.tag, { marginTop: 12 }]}>{(frame as any).subline}</Text>
          </>
        )}
      </Animated.View>

      {/* Bottom action */}
      {paused && idx === frames.length - 1 ? (
        <View style={[styles.bottomBar, { bottom: insets.bottom + 24 }]}>
          <Pressable style={styles.replay} onPress={restart} testID="story-replay">
            <Ionicons name="refresh" size={16} color={theme.color.onSurface} />
            <Text style={styles.replayText}>REPLAY</Text>
          </Pressable>
          <View style={styles.captureHint}>
            <Ionicons name="videocam" size={14} color={theme.color.brand} />
            <Text style={styles.hintText}>
              Screen-record this to save as video for {Platform.OS === "ios" ? "Instagram Stories" : "your feed"}.
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, backgroundColor: theme.color.surface, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 },
  centerText: { color: theme.color.onSurface, textAlign: "center" },
  progressRow: { position: "absolute", left: 12, right: 12, flexDirection: "row", gap: 4 },
  progressBar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.2)", overflow: "hidden" },
  progressFill: { height: "100%", backgroundColor: theme.color.onSurface },
  topBar: { position: "absolute", left: 12, right: 12, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  avatarRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  avatar: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: theme.color.brand },
  avatarBlank: { backgroundColor: theme.color.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  avatarName: { color: theme.color.onSurface, fontSize: 12, fontWeight: "900", letterSpacing: 1 },
  leftTap: { position: "absolute", top: 100, bottom: 100, left: 0, width: "30%" },
  rightTap: { position: "absolute", top: 100, bottom: 100, right: 0, width: "30%" },
  centerHold: { position: "absolute", top: 100, bottom: 100, left: "30%", right: "30%" },
  frameWrap: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  tag: { color: theme.color.brandSecondary, fontSize: 12, fontWeight: "900", letterSpacing: 3, textAlign: "center" },
  megaHeadline: { color: theme.color.onSurface, fontSize: 64, fontWeight: "900", letterSpacing: -2, textAlign: "center", marginTop: 12, lineHeight: 66 },
  megaStat: { color: theme.color.onSurface, fontSize: 96, fontWeight: "900", letterSpacing: -4, textAlign: "center", marginTop: 8, lineHeight: 96 },
  bottomBar: { position: "absolute", left: 16, right: 16, gap: 10 },
  replay: {
    alignSelf: "center",
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingHorizontal: 18, height: 44, borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceSecondary, borderWidth: 1, borderColor: theme.color.border,
  },
  replayText: { color: theme.color.onSurface, fontWeight: "900", letterSpacing: 1, fontSize: 12 },
  captureHint: {
    flexDirection: "row", alignItems: "center", gap: 8,
    padding: 12, borderRadius: theme.radius.md,
    backgroundColor: "rgba(0,0,0,0.5)", borderWidth: 1, borderColor: theme.color.brand,
  },
  hintText: { color: theme.color.onSurface, fontSize: 12, flex: 1, lineHeight: 18 },
  backBtn: { paddingHorizontal: 18, height: 44, borderRadius: theme.radius.md, backgroundColor: theme.color.brand, alignItems: "center", justifyContent: "center" },
  backText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1 },
});
