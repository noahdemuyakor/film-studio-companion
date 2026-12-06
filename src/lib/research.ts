"use client";
/** Public YouTube research through the local bridge: Google Trends (YouTube), search suggestions, channel stats. */
import { useStudio } from "./store";
import { bridgeHeaders } from "./bridge";

export interface TrendResult {
  keywords: string[];
  geo: string;
  time: string;
  points: { t: number; label: string; v: number[] }[];
  series: { keyword: string; growth: number | null; recentAvg: number; peak: number }[];
  rising: { q: string; v: string }[];
  top: { q: string; v: string }[];
}
export interface ChannelHit {
  id: string;
  title: string;
  handle: string;
  subscribersText: string;
  subscribers: number | null;
  description: string;
  avatar: string;
}
export interface ChannelStats {
  id: string;
  title: string;
  handle: string;
  avatar: string;
  description: string;
  subscribersText: string;
  subscribers: number | null;
  videoCount: number | null;
  recent: { id: string; title: string; published: string; views: number; short: boolean }[];
  medianViews: number;
  avgViews: number;
  uploadsPerWeek: number;
  uploads30d: number;
  lastUpload: string | null;
  monthlyViewsEstimate: number;
  checkedAt: string;
  niche?: string; // your own tag
  note?: string;
}

async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const st = useStudio.getState();
  let res: Response;
  try {
    res = await fetch(`${st.bridgeUrl}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(await bridgeHeaders()) }, body: JSON.stringify(body) });
  } catch {
    throw new Error("The local bridge isn't running: start it with start-bridge.ps1.");
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `Bridge ${res.status}${res.status === 404 ? " (restart the bridge to load the research tools)" : ""}`);
  return j as T;
}

export const getTrends = (keywords: string[], geo: string, time: string) => post<TrendResult>("/research/trends", { keywords, geo, time });
export const getSuggestions = (q: string, geo = "") => post<{ suggestions: string[] }>("/research/suggest", { q, geo });
export const getDaily = (geo: string) => post<{ geo: string; items: { title: string; traffic?: string }[] }>("/research/daily", { geo });
export const searchChannels = (q: string) => post<{ q: string; channels: ChannelHit[] }>("/research/channels", { q });
export const getChannel = (ref: string) => post<ChannelStats>("/research/channel", { ref });

export const compact = (n?: number | null) => (n == null ? "—" : n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n));

export const REGIONS: [string, string][] = [
  ["", "Worldwide"],
  ["US", "United States"],
  ["GB", "United Kingdom"],
  ["GH", "Ghana"],
  ["NG", "Nigeria"],
  ["KE", "Kenya"],
  ["ZA", "South Africa"],
  ["IN", "India"],
  ["CA", "Canada"],
  ["AU", "Australia"],
  ["DE", "Germany"],
  ["FR", "France"],
  ["BR", "Brazil"],
];

/** Niches checked by "Fastest growing niches" (five per Trends request). */
export const NICHES = [
  "personal finance", "stoicism", "history documentary", "ancient egypt", "vikings", "cold war", "true crime", "scary stories",
  "space facts", "animal facts", "sleep stories", "ai tools", "tech news", "motivation", "psychology facts", "geography",
  "mythology", "bible stories", "african history", "cooking recipes", "kids stories", "minecraft", "cars", "travel",
];
