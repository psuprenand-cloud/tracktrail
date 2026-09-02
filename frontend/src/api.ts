import { storage } from "@/src/utils/storage";

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL || "";
export const API = `${BACKEND}/api`;
export const SESSION_KEY = "tt_session_token";

let inMemToken: string | null = null;

export async function getToken(): Promise<string | null> {
  if (inMemToken) return inMemToken;
  const t = await storage.secureGet(SESSION_KEY, "");
  inMemToken = t || null;
  return inMemToken;
}

export async function setToken(t: string | null) {
  inMemToken = t;
  if (t) await storage.secureSet(SESSION_KEY, t);
  else await storage.secureRemove(SESSION_KEY);
}

export async function apiFetch(path: string, opts: RequestInit = {}) {
  const token = await getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(opts.headers as Record<string, string> | undefined),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, { ...opts, headers });
  if (res.status === 401) {
    await setToken(null);
    throw new Error("unauthorized");
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(text || `HTTP ${res.status}`);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return res.json();
  return res.text();
}

export async function apiUpload(path: string, formData: FormData) {
  const token = await getToken();
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  // never set Content-Type — runtime adds boundary
  const res = await fetch(`${API}${path}`, { method: "POST", body: formData, headers });
  if (!res.ok) throw new Error(await res.text().catch(() => `HTTP ${res.status}`));
  return res.json();
}

export function fileUrl(path: string): string {
  return `${API}/files/${path}`;
}

export async function fileUrlWithToken(path: string): Promise<string> {
  const t = await getToken();
  return t ? `${API}/files/${path}?token=${encodeURIComponent(t)}` : `${API}/files/${path}`;
}
