import Ionicons from "@react-native-vector-icons/ionicons";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system/legacy";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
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

import { apiFetch, apiUpload } from "@/src/api";
import { EVENTS, formatTime, parseTime, theme } from "@/src/theme";

export default function LogRace() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [event, setEvent] = useState("1600m");
  const [time, setTime] = useState("");
  const [meet, setMeet] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [place, setPlace] = useState("");
  const [selfieUri, setSelfieUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pickSelfie = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== "granted") {
      // fall back to library
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (perm.status !== "granted") return;
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7 });
      if (!r.canceled && r.assets[0]) setSelfieUri(r.assets[0].uri);
      return;
    }
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.7, cameraType: ImagePicker.CameraType.front });
    if (!r.canceled && r.assets[0]) setSelfieUri(r.assets[0].uri);
  };

  const uploadSelfie = async (uri: string) => {
    const form = new FormData();
    const name = `race_${Date.now()}.jpg`;
    if (Platform.OS === "web") {
      const blob = await (await fetch(uri)).blob();
      form.append("file", blob, name);
    } else {
      form.append("file", { uri, name, type: "image/jpeg" } as any);
    }
    const data = await apiUpload("/upload", form);
    return data.path as string;
  };

  const save = async () => {
    setError("");
    const seconds = parseTime(time);
    if (!seconds) return setError("Enter a valid time (e.g. 4:15.30 or 55.2)");
    if (!meet.trim()) return setError("Enter the meet name");
    setBusy(true);
    try {
      let photo_path: string | undefined;
      if (selfieUri) {
        try { photo_path = await uploadSelfie(selfieUri); } catch { /* keep going */ }
      }
      await apiFetch("/races", {
        method: "POST",
        body: JSON.stringify({
          event,
          time_seconds: seconds,
          time_display: formatTime(seconds),
          meet_name: meet.trim(),
          date,
          place: place ? parseInt(place, 10) : undefined,
          photo_path,
        }),
      });
      router.back();
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  const shareCard = async () => {
    if (!selfieUri) {
      setError("Add a selfie first to share!");
      return;
    }
    const seconds = parseTime(time);
    if (!seconds) { setError("Enter your time first"); return; }
    // On mobile share the selfie via the native share sheet with a caption
    try {
      const caption = `🔥 New ${event} PR: ${formatTime(seconds)} at ${meet || "the meet"}! #TrackTrail`;
      if (Platform.OS === "web") {
        if ((navigator as any).share) {
          await (navigator as any).share({ title: "My race result", text: caption, url: selfieUri });
        } else {
          setError("Sharing not supported in this browser");
        }
      } else {
        // ensure a local file url
        let uri = selfieUri;
        if (!uri.startsWith("file://")) {
          const dl = await FileSystem.downloadAsync(uri, `${FileSystem.cacheDirectory}share.jpg`);
          uri = dl.uri;
        }
        await Sharing.shareAsync(uri, { dialogTitle: caption, mimeType: "image/jpeg" });
      }
    } catch (e: any) {
      setError(String(e?.message || e));
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.color.surface }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 40 }}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} testID="log-race-close">
            <Ionicons name="close" size={26} color={theme.color.onSurface} />
          </Pressable>
          <Text style={styles.title}>LOG RACE</Text>
          <View style={{ width: 26 }} />
        </View>

        {/* Selfie / Share Card */}
        <Pressable style={styles.card} onPress={pickSelfie} testID="log-race-selfie">
          {selfieUri ? (
            <>
              <Image source={selfieUri} style={StyleSheet.absoluteFillObject} contentFit="cover" />
              <LinearGradient colors={["rgba(13,14,18,0.1)", "rgba(13,14,18,0.85)"]} style={StyleSheet.absoluteFillObject} />
              <View style={styles.cardContent}>
                <Text style={styles.cardTag}>{event}</Text>
                <Text style={styles.cardTime}>{parseTime(time) ? formatTime(parseTime(time)!) : "—:——"}</Text>
                <Text style={styles.cardMeet}>{meet || "TAP TO CHANGE PHOTO"}</Text>
              </View>
            </>
          ) : (
            <View style={[styles.cardContent, { alignItems: "center", justifyContent: "center" }]}>
              <Ionicons name="camera" size={36} color={theme.color.brand} />
              <Text style={styles.cardEmpty}>ADD A SELFIE</Text>
            </View>
          )}
        </Pressable>

        {/* Event selector */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {EVENTS.map((e) => (
            <Pressable key={e.id} onPress={() => setEvent(e.id)} style={[styles.chip, event === e.id && styles.chipActive]} testID={`log-event-${e.id}`}>
              <Text style={[styles.chipText, event === e.id && styles.chipTextActive]}>{e.label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={styles.form}>
          <Label>Time</Label>
          <TextInput
            style={[styles.input, styles.timeInput]}
            placeholder="4:15.30"
            placeholderTextColor={theme.color.onSurfaceSecondary}
            value={time}
            onChangeText={setTime}
            testID="log-race-time"
          />
          <Label>Meet Name</Label>
          <TextInput
            style={styles.input}
            placeholder="County Championships"
            placeholderTextColor={theme.color.onSurfaceSecondary}
            value={meet}
            onChangeText={setMeet}
            testID="log-race-meet"
          />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Label>Date</Label>
              <TextInput
                style={styles.input}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={theme.color.onSurfaceSecondary}
                value={date}
                onChangeText={setDate}
                testID="log-race-date"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Label>Place</Label>
              <TextInput
                style={styles.input}
                placeholder="1"
                placeholderTextColor={theme.color.onSurfaceSecondary}
                value={place}
                onChangeText={setPlace}
                keyboardType="number-pad"
                testID="log-race-place"
              />
            </View>
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>

        <View style={styles.actions}>
          <Pressable style={styles.shareBtn} onPress={shareCard} testID="log-race-share">
            <Ionicons name="share-social" size={18} color={theme.color.onSurface} />
            <Text style={styles.shareText}>SHARE</Text>
          </Pressable>
          <Pressable style={styles.saveBtn} onPress={save} disabled={busy} testID="log-race-save">
            {busy ? <ActivityIndicator color={theme.color.onBrand} /> : (
              <>
                <Ionicons name="checkmark" size={20} color={theme.color.onBrand} />
                <Text style={styles.saveText}>SAVE RACE</Text>
              </>
            )}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <Text style={styles.label}>{String(children).toUpperCase()}</Text>;
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md,
  },
  title: { color: theme.color.onSurface, fontSize: 18, fontWeight: "900", letterSpacing: 2 },
  card: {
    marginHorizontal: theme.spacing.lg, height: 260,
    borderRadius: theme.radius.lg, overflow: "hidden",
    backgroundColor: theme.color.surfaceSecondary,
  },
  cardContent: { flex: 1, padding: theme.spacing.lg, justifyContent: "flex-end" },
  cardTag: { color: theme.color.brandSecondary, fontSize: 12, fontWeight: "900", letterSpacing: 2 },
  cardTime: { color: theme.color.onSurface, fontSize: 64, fontWeight: "900", letterSpacing: -3, lineHeight: 66 },
  cardMeet: { color: theme.color.onSurfaceTertiary, fontSize: 14 },
  cardEmpty: { color: theme.color.brand, fontSize: 14, fontWeight: "800", letterSpacing: 2, marginTop: 12 },
  chipRow: { paddingHorizontal: theme.spacing.lg, gap: theme.spacing.sm, height: 56, alignItems: "center" },
  chip: {
    height: 36, paddingHorizontal: theme.spacing.md, flexShrink: 0,
    backgroundColor: theme.color.surfaceSecondary, borderRadius: theme.radius.pill,
    borderWidth: 1, borderColor: theme.color.border,
    alignItems: "center", justifyContent: "center",
  },
  chipActive: { backgroundColor: theme.color.brand, borderColor: theme.color.brand },
  chipText: { color: theme.color.onSurfaceSecondary, fontSize: 13, fontWeight: "700" },
  chipTextActive: { color: theme.color.onBrand },
  form: { paddingHorizontal: theme.spacing.lg, marginTop: theme.spacing.sm },
  label: { color: theme.color.onSurfaceSecondary, fontSize: 11, fontWeight: "900", letterSpacing: 2, marginTop: theme.spacing.md, marginBottom: 6 },
  input: {
    backgroundColor: theme.color.surfaceSecondary, color: theme.color.onSurface,
    borderRadius: theme.radius.md, paddingHorizontal: 14, height: 48, fontSize: 15,
    borderWidth: 1, borderColor: theme.color.border,
  },
  timeInput: { fontSize: 28, height: 64, fontWeight: "900", letterSpacing: -1 },
  error: { color: theme.color.error, fontSize: 12, marginTop: 10 },
  actions: { flexDirection: "row", gap: 8, paddingHorizontal: theme.spacing.lg, marginTop: theme.spacing.lg },
  shareBtn: {
    flex: 1, height: 52, borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceSecondary, borderWidth: 1, borderColor: theme.color.border,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
  },
  shareText: { color: theme.color.onSurface, fontWeight: "900", letterSpacing: 1, fontSize: 13 },
  saveBtn: {
    flex: 2, height: 52, borderRadius: theme.radius.md, backgroundColor: theme.color.brand,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
  },
  saveText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1 },
});
