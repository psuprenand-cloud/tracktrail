// TrackTrail design tokens — mirrors /app/design_guidelines.json
export const theme = {
  color: {
    surface: "#0D0E12",
    onSurface: "#F2F4F7",
    surfaceSecondary: "#1A1D24",
    onSurfaceSecondary: "#98A2B3",
    surfaceTertiary: "#22262F",
    onSurfaceTertiary: "#D0D5DD",
    brand: "#FF4A22",
    onBrand: "#FFFFFF",
    brandSecondary: "#FF7A59",
    brandTertiary: "rgba(255, 74, 34, 0.12)",
    success: "#32D583",
    warning: "#FDB022",
    error: "#F04438",
    info: "#2E90FA",
    border: "#22262F",
    borderStrong: "#333945",
    divider: "#1A1D24",
  },
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 },
  radius: { sm: 6, md: 12, lg: 20, pill: 999 },
  fonts: {
    display: "BarlowCondensed-Bold",
    displayMedium: "BarlowCondensed-SemiBold",
    text: "Manrope-Regular",
    textBold: "Manrope-Bold",
    textMedium: "Manrope-Medium",
  },
};

export const EVENTS = [
  { id: "100m", label: "100m", unit: "seconds" },
  { id: "200m", label: "200m", unit: "seconds" },
  { id: "400m", label: "400m", unit: "seconds" },
  { id: "800m", label: "800m", unit: "seconds" },
  { id: "1600m", label: "1600m / Mile", unit: "minutes" },
  { id: "3000m", label: "3K", unit: "minutes" },
  { id: "3200m", label: "3200m / 2 Mile", unit: "minutes" },
  { id: "5K", label: "5K (XC)", unit: "minutes" },
];

export function formatTime(seconds: number): string {
  if (seconds < 60) return seconds.toFixed(2);
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
}

export function parseTime(input: string): number | null {
  const t = input.trim();
  if (!t) return null;
  if (t.includes(":")) {
    const [m, s] = t.split(":");
    const mm = parseInt(m, 10);
    const ss = parseFloat(s);
    if (isNaN(mm) || isNaN(ss)) return null;
    return mm * 60 + ss;
  }
  const v = parseFloat(t);
  return isNaN(v) ? null : v;
}
