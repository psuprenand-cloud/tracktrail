import Ionicons from "@react-native-vector-icons/ionicons";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/src/AuthContext";
import { apiFetch, fileUrlWithToken } from "@/src/api";
import { theme } from "@/src/theme";

const STYLES = [
  { id: "vibrant", label: "Vibrant" },
  { id: "cinematic", label: "Cinematic" },
  { id: "cartoon", label: "Cartoon" },
];
const KITS = [
  { id: "coral", label: "Coral", color: theme.color.brand },
  { id: "blue", label: "Blue", color: "#2E90FA" },
  { id: "green", label: "Green", color: "#32D583" },
  { id: "purple", label: "Purple", color: "#8B5CF6" },
  { id: "yellow", label: "Yellow", color: "#FDB022" },
];
const BGS = [
  { id: "stadium", label: "Stadium" },
  { id: "track", label: "Track" },
  { id: "sunset", label: "Sunset" },
  { id: "minimal", label: "Minimal" },
];

export default function AvatarCreate() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { refresh } = useAuth();
  const [style, setStyle] = useState("vibrant");
  const [kit, setKit] = useState("coral");
  const [bg, setBg] = useState("stadium");
  const [selfieUri, setSelfieUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resultUri, setResultUri] = useState<string | null>(null);

  const pick = async () => {
    setError("");
    const cam = await ImagePicker.requestCameraPermissionsAsync();
    if (cam.status !== "granted") {
      const lib = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (lib.status !== "granted") return;
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7, base64: false });
      if (!r.canceled) setSelfieUri(r.assets[0].uri);
      return;
    }
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.7, cameraType: ImagePicker.CameraType.front });
    if (!r.canceled) setSelfieUri(r.assets[0].uri);
  };

  const toBase64 = async (uri: string) => {
    if (Platform.OS === "web") {
      const blob = await (await fetch(uri)).blob();
      return await new Promise<string>((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => {
          const s = (fr.result as string) || "";
          res(s.split(",")[1] || s);
        };
        fr.onerror = rej;
        fr.readAsDataURL(blob);
      });
    }
    return await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  };

  const generate = async () => {
    setError("");
    if (!selfieUri) return setError("Pick a selfie first!");
    setBusy(true);
    setResultUri(null);
    try {
      const b64 = await toBase64(selfieUri);
      const data = await apiFetch("/avatar/generate", {
        method: "POST",
        body: JSON.stringify({ selfie_base64: b64, style, kit_color: kit, background: bg }),
      });
      const url = await fileUrlWithToken(data.avatar_path);
      setResultUri(url);
      await refresh();
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 40 }}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} testID="avatar-close"><Ionicons name="close" size={26} color={theme.color.onSurface} /></Pressable>
          <Text style={styles.title}>AI AVATAR</Text>
          <View style={{ width: 26 }} />
        </View>

        <View style={styles.previewWrap}>
          {resultUri ? (
            <Image source={resultUri} style={styles.preview} contentFit="cover" />
          ) : selfieUri ? (
            <Image source={selfieUri} style={styles.preview} contentFit="cover" />
          ) : (
            <View style={[styles.preview, { alignItems: "center", justifyContent: "center", backgroundColor: theme.color.surfaceSecondary }]}>
              <Ionicons name="person" size={72} color={theme.color.onSurfaceSecondary} />
            </View>
          )}
        </View>

        <Pressable style={styles.pickBtn} onPress={pick} testID="avatar-pick-selfie">
          <Ionicons name="camera" size={16} color={theme.color.onBrand} />
          <Text style={styles.pickText}>{selfieUri ? "CHANGE SELFIE" : "TAKE / PICK SELFIE"}</Text>
        </Pressable>

        <Section title="STYLE" data={STYLES} value={style} setValue={setStyle} />
        <Section title="KIT COLOR" data={KITS} value={kit} setValue={setKit} showColor />
        <Section title="BACKGROUND" data={BGS} value={bg} setValue={setBg} />

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Pressable style={styles.gen} onPress={generate} disabled={busy || !selfieUri} testID="avatar-generate">
          {busy ? <ActivityIndicator color={theme.color.onBrand} /> : (
            <>
              <Ionicons name="sparkles" size={18} color={theme.color.onBrand} />
              <Text style={styles.genText}>GENERATE AVATAR</Text>
            </>
          )}
        </Pressable>

        {resultUri && (
          <Pressable style={styles.done} onPress={() => router.back()} testID="avatar-done">
            <Text style={styles.doneText}>DONE</Text>
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}

function Section({ title, data, value, setValue, showColor }: any) {
  return (
    <View style={{ marginTop: theme.spacing.lg, paddingHorizontal: theme.spacing.lg }}>
      <Text style={styles.section}>{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {data.map((d: any) => (
          <Pressable
            key={d.id}
            onPress={() => setValue(d.id)}
            style={[styles.chip, value === d.id && styles.chipActive]}
            testID={`avatar-${title}-${d.id}`}
          >
            {showColor ? <View style={[styles.dot, { backgroundColor: d.color }]} /> : null}
            <Text style={[styles.chipText, value === d.id && styles.chipTextActive]}>{d.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md },
  title: { color: theme.color.onSurface, fontSize: 18, fontWeight: "900", letterSpacing: 2 },
  previewWrap: { alignItems: "center", paddingVertical: theme.spacing.lg },
  preview: { width: 220, height: 220, borderRadius: 110, borderWidth: 3, borderColor: theme.color.brand },
  pickBtn: {
    alignSelf: "center",
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingHorizontal: 16, height: 40, borderRadius: theme.radius.pill,
    backgroundColor: theme.color.brand,
  },
  pickText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1, fontSize: 12 },
  section: { color: theme.color.onSurfaceSecondary, fontSize: 11, fontWeight: "900", letterSpacing: 2 },
  chipRow: { paddingVertical: theme.spacing.sm, gap: theme.spacing.sm, alignItems: "center", height: 52 },
  chip: {
    height: 36, paddingHorizontal: theme.spacing.md, flexShrink: 0,
    backgroundColor: theme.color.surfaceSecondary, borderRadius: theme.radius.pill,
    borderWidth: 1, borderColor: theme.color.border,
    flexDirection: "row", alignItems: "center", gap: 6,
  },
  chipActive: { backgroundColor: theme.color.brand, borderColor: theme.color.brand },
  chipText: { color: theme.color.onSurfaceSecondary, fontSize: 12, fontWeight: "700" },
  chipTextActive: { color: theme.color.onBrand },
  dot: { width: 12, height: 12, borderRadius: 6 },
  error: { color: theme.color.error, fontSize: 12, marginTop: 10, paddingHorizontal: theme.spacing.lg },
  gen: {
    marginHorizontal: theme.spacing.lg, marginTop: theme.spacing.xl,
    height: 56, borderRadius: theme.radius.md, backgroundColor: theme.color.brand,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10,
  },
  genText: { color: theme.color.onBrand, fontWeight: "900", letterSpacing: 1 },
  done: { marginHorizontal: theme.spacing.lg, marginTop: theme.spacing.md, height: 48, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.border, alignItems: "center", justifyContent: "center" },
  doneText: { color: theme.color.onSurface, fontWeight: "800", letterSpacing: 1 },
});
