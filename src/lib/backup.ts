/** Save the whole studio to a file and bring it back. Keys, tokens and platform sign-ins never go in the file. */
import { useStudio, type StudioState } from "./store";

const KEYS = ["models", "settings", "prompt", "modelId", "imageModelId", "refIds", "castIds", "shots", "images", "vault", "cast", "episodes", "activeEpisode", "nodes", "edges", "clips", "burnSubtitles", "topicProjects", "activeTopic", "autopilots", "coachChat", "canvasChat", "finderChannels"] as const;

export function makeBackup() {
  const st = useStudio.getState();
  const data: Record<string, unknown> = Object.fromEntries(KEYS.map((k) => [k, st[k]]));
  data.models = st.models.map((m) => ({ ...m, apiKeyEnc: undefined }));
  return JSON.stringify({ app: "film-studio-companion", backup: 1, saved: new Date().toISOString(), data });
}

/** Checks a backup file and returns what it would restore. The file is treated as untrusted. */
export function readBackup(text: string): Partial<StudioState> {
  let file: { app?: string; backup?: number; data?: Record<string, unknown> };
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a backup (it isn't JSON).");
  }
  if (file?.app !== "film-studio-companion" || file.backup !== 1 || !file.data) throw new Error("That file isn't a Film Studio Companion backup.");
  const now = useStudio.getState();
  const out: Record<string, unknown> = {};
  for (const k of KEYS) {
    const v = file.data[k];
    if (v === undefined) continue;
    const cur = now[k];
    if (Array.isArray(cur) ? !Array.isArray(v) || v.some((x) => k !== "refIds" && k !== "castIds" && (!x || typeof x !== "object")) : typeof v !== typeof cur) throw new Error(`The backup's "${k}" is damaged, so nothing was restored.`);
    out[k] = v;
  }
  if (out.models) {
    // a saved key only stays with a model that still sends to the same address
    out.models = (out.models as StudioState["models"]).map((m) => {
      const mine = now.models.find((x) => x.id === m.id);
      return { ...m, apiKeyEnc: mine && mine.endpoint === m.endpoint && mine.provider === m.provider ? mine.apiKeyEnc : undefined };
    });
  }
  // nothing restored may start spending credits by itself
  if (out.autopilots) out.autopilots = (out.autopilots as StudioState["autopilots"]).map((a) => ({ ...a, paused: true }));
  return out as Partial<StudioState>;
}
