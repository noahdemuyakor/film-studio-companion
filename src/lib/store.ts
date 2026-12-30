"use client";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { Edge, Node } from "@xyflow/react";
import type { CastMember, CinemaSettings, Clip, EngineLog, Episode, LedgerEntry, ModelDef, Platform, RouteMode, Shot, VaultRef } from "./types";
import { PRESET_PLATFORMS } from "./platforms";
import { DEFAULT_SETTINGS, PRESET_MODELS } from "./presets";
import { uid } from "./util";
import type { TopicProject } from "./topic";
import type { Autopilot } from "./autopilot";
import type { ChannelStats } from "./research";

export const VAULT_LIMIT = 50;

export const SAMPLE_SCRIPT = `EPISODE 1 — THE LAST FERRY

EXT. HARBOUR PIER — GOLDEN HOUR
Wind snaps the flags. MAYA (28) walks the pier with a sealed envelope, scanning the boats.
MAYA: He said the last ferry. He never said which harbour.
A photographer turns, lens raised. JONAH (34) lowers the camera slowly.
JONAH: You weren't supposed to find me here.

INT. FERRY CABIN — NIGHT
Rain on the windows. Maya slides the envelope across the table.
MAYA: Open it. Then tell me you didn't know.
Jonah hesitates. The engine shudders. Lights flicker.
JONAH: I knew. I just hoped you'd never ask.

EXT. FERRY DECK — NIGHT
Maya stands at the rail as the city lights fall away. Jonah joins her, silent.
MAYA: Then we finish it. Together.`;

const sampleCast: CastMember[] = [
  {
    id: "cast_maya",
    name: "Maya",
    role: "Lead",
    face: "late 20s, sharp cheekbones, copper-blonde shoulder-length hair, hazel eyes, faint freckles",
    wardrobe: [
      { id: "w_maya_1", name: "Pier look", description: "olive bomber jacket over white tee, dark jeans, silver hoop earrings" },
      { id: "w_maya_2", name: "Night rain", description: "charcoal trench coat, collar up, wet hair, black boots" },
    ],
    activeWardrobe: "w_maya_1",
    voice: { name: "Warm alto", style: "measured, quietly urgent", pitch: 1 },
    styleTags: ["naturalistic", "35mm grain", "warm skin tones"],
    locked: false,
    color: "#8db600",
  },
  {
    id: "cast_jonah",
    name: "Jonah",
    role: "Supporting",
    face: "mid 30s, short dark curls, two-day stubble, tired brown eyes, small scar on left eyebrow",
    wardrobe: [{ id: "w_jonah_1", name: "Photographer", description: "brown suede jacket, grey henley, camera strap across chest" }],
    activeWardrobe: "w_jonah_1",
    voice: { name: "Low baritone", style: "guarded, soft-spoken", pitch: 0.85 },
    styleTags: ["naturalistic", "35mm grain"],
    locked: false,
    color: "#ff4d8d",
  },
];

const sampleVault: VaultRef[] = [
  { id: "ref_pier", kind: "location", name: "Harbour pier", description: "weathered wooden pier, sailboat masts, low sun behind, gulls", tags: ["exterior", "day"], createdAt: Date.now() },
  { id: "ref_cabin", kind: "location", name: "Ferry cabin", description: "cramped steel cabin, rain-streaked portholes, flickering tungsten bulbs", tags: ["interior", "night"], createdAt: Date.now() },
  { id: "ref_envelope", kind: "prop", name: "Sealed envelope", description: "cream envelope with red wax seal, creased corner", tags: ["hero prop"], createdAt: Date.now() },
  { id: "ref_style", kind: "style", name: "Coastal noir", description: "teal shadows, amber highlights, soft halation, 35mm grain", tags: ["grade"], createdAt: Date.now() },
];

/** A fresh canvas: one section with a text note wired into an empty image node. */
const initialNodes: Node[] = [
  { id: "n_sec1", type: "section", position: { x: 0, y: 0 }, zIndex: -1, style: { width: 760, height: 420 }, data: { title: "Scene 1", color: "#3a4650" } },
  { id: "n_note1", type: "text", position: { x: 40, y: 70 }, data: { text: "Describe your first shot here, then press Generate on the image node it's connected to." } },
  { id: "n_img1", type: "media", position: { x: 380, y: 70 }, data: { kind: "image", title: "Shot 1", prompt: "", aspect: "16:9" } },
];

const initialEdges: Edge[] = [{ id: "e_note1", source: "n_note1", target: "n_img1" }];


export interface StudioState {
  // Power Engine
  claudeKeyEnc: string;
  claudeModel: string;
  liveRenders: boolean;
  /** Google AI Studio API key (encrypted) and the voices designed with it */
  aiStudioKeyEnc?: string;
  aiVoices?: Record<string, string>;
  logs: EngineLog[];
  // Registry
  models: ModelDef[];
  // Cinema Studio
  settings: CinemaSettings;
  prompt: string;
  modelId: string;
  imageModelId: string;
  firstFrame?: string;
  /** a picture sent to the Video page to start the next video from */
  videoStart?: { id: string; url: string; name: string; native?: { platformId: string; id: string } };
  endFrame?: string;
  autoChain: boolean;
  refIds: string[];
  castIds: string[];
  shots: Shot[];
  images: Shot[];
  // Vault + cast
  vault: VaultRef[];
  cast: CastMember[];
  // Drama
  episodes: Episode[];
  activeEpisode: string;
  // Canvas
  nodes: Node[];
  edges: Edge[];
  canvasPrefs: { lines: "all" | "selected" | "off"; minimap: boolean; playOnHover: boolean; assistantOpen: boolean };
  canvasChat: { role: "user" | "assistant"; text: string }[];
  // Timeline
  clips: Clip[];
  burnSubtitles: boolean;
  timelineOpen: boolean;
  // Platform bridge & wallet
  platforms: Platform[];
  ledger: LedgerEntry[];
  routeMode: RouteMode;
  lockPlatform: string;
  bridgeUrl: string;
  bridgeTokenEnc: string;
  // Topic to Video
  topicProjects: TopicProject[];
  activeTopic: string;
  autopilots: Autopilot[];
  finderChannels: ChannelStats[];
  coachChat: { role: "user" | "assistant"; text: string; at: number }[];
  // misc
  cookieChoice: "" | "accepted" | "dismissed" | "custom";
  set: (p: Partial<StudioState>) => void;
  update: <K extends keyof StudioState>(key: K, fn: (v: StudioState[K]) => StudioState[K]) => void;
  log: (l: Omit<EngineLog, "id" | "at">) => void;
  reset: () => void;
}


const initial = () => ({
  claudeKeyEnc: "",
  claudeModel: "claude-sonnet-5-5",
  liveRenders: false,
  logs: [] as EngineLog[],
  models: PRESET_MODELS,
  settings: DEFAULT_SETTINGS,
  prompt: "",
  modelId: "seedance-2-5",
  imageModelId: "nano-banana-pro",
  firstFrame: undefined,
  endFrame: undefined,
  autoChain: true,
  refIds: [] as string[],
  castIds: [],
  shots: [] as Shot[],
  images: [] as Shot[],
  vault: sampleVault,
  cast: sampleCast,
  episodes: [] as Episode[],
  activeEpisode: "",
  nodes: initialNodes,
  edges: initialEdges,
  canvasPrefs: { lines: "all", minimap: true, playOnHover: true, assistantOpen: true } as StudioState["canvasPrefs"],
  canvasChat: [] as StudioState["canvasChat"],
  clips: [] as Clip[],
  topicProjects: [] as TopicProject[],
  activeTopic: "",
  autopilots: [] as Autopilot[],
  finderChannels: [] as ChannelStats[],
  coachChat: [] as { role: "user" | "assistant"; text: string; at: number }[],
  burnSubtitles: true,
  timelineOpen: true,
  platforms: PRESET_PLATFORMS,
  ledger: [] as LedgerEntry[],
  routeMode: "cheapest" as RouteMode,
  lockPlatform: "",
  bridgeUrl: "http://127.0.0.1:4317",
  bridgeTokenEnc: "",
  cookieChoice: "" as StudioState["cookieChoice"],
});

export const useStudio = create<StudioState>()(
  persist(
    (set, get) => ({
      ...initial(),
      set: (p) => set(p),
      update: (key, fn) => set({ [key]: fn(get()[key]) } as Partial<StudioState>),
      log: (l) => set({ logs: [{ ...l, id: uid("log"), at: Date.now() }, ...get().logs].slice(0, 40) }),
      reset: () => set(initial()),
    }),
    {
      name: "film-studio-companion",
      version: 1,
      skipHydration: true,
      storage: createJSONStorage(() => localStorage),
      merge: (persisted, current) => {
        const p = (persisted || {}) as Partial<StudioState>;
        // keep newly shipped preset models even if an older registry is stored
        const stored = p.models || [];
        const ids = new Set(stored.map((m) => m.id));
        const models = [...stored, ...PRESET_MODELS.filter((m) => !ids.has(m.id))];
        const sp = p.platforms || [];
        const pids = new Set(sp.map((x) => x.id));
        const kept = sp.length ? [...sp, ...PRESET_PLATFORMS.filter((x) => !pids.has(x.id))] : current.platforms;
        // the old Google Flow entry was a placeholder command that could never render: point it at the Flow connector
        const flowNow = PRESET_PLATFORMS.find((x) => x.id === "pf_flow")!;
        const platforms = kept.map((x) =>
          x.id === "pf_flow" && x.mode === "cli" && x.command === "gcloud" && !x.tools?.length
            ? { ...x, mode: flowNow.mode, mcpConfig: flowNow.mcpConfig, command: "", argTemplate: "", models: flowNow.models, status: flowNow.status, note: "Press Connect to link Google Flow" }
            : x,
        );
        // Google Flow makes Nano Banana 3 free: give it back to a Flow connection saved without it
        const nb3 = { id: "Nano Banana 3", kind: "image" as const, resolutions: ["1K", "2K"] };
        const fixed = platforms.map((x) =>
          (x.adapter === "flow" || x.id === "flow") && x.nativeModels && x.models["nano-banana-3"] === undefined
            ? { ...x, models: { ...x.models, "nano-banana-3": 0 }, nativeModels: { ...x.nativeModels, "nano-banana-3": nb3 } }
            : x,
        );
        // a Vids connection saved before its Nano Banana picture tool was listed gets those names too
        const nano: [string, string][] = [["nano-banana-3", "Nano Banana 3"], ["nano-banana-2-1", "Nano Banana 2.1"], ["nano-banana-pro", "Nano Banana Pro"]];
        const withNano = fixed.map((x) =>
          x.adapter === "vids" && x.nativeModels
            ? {
                ...x,
                models: { ...x.models, ...Object.fromEntries(nano.map(([id]) => [id, 0])) },
                nativeModels: { ...x.nativeModels, ...Object.fromEntries(nano.map(([id, name]) => [id, { id: name, kind: "image" as const }])) },
              }
            : x,
        );
        return { ...current, ...p, models: stored.length ? models : current.models, platforms: withNano };
      },
    },
  ),
);

export function modelById(models: ModelDef[], id: string) {
  return models.find((m) => m.id === id) || models[0];
}

const FIRST = ["seedance-2-6", "kling-4-5", "muse-video-2", "flux-3-1", "happywan-prime", "happywan", "seedance-2-5", "kling-4-0", "omni-1-2-flash", "veo-3-1", "wan-3-0", "minimax-h3", "magi-2", "seedance-2-6-flash", "nano-banana-3", "gpt-image-2-6-sunburst", "seedream-5-5", "muse-image-2", "flux-3-1-image", "kling-image-4-0", "gpt-image-2-6-flare", "nano-banana-2-1", "nano-banana-pro", "nano-banana-2", "nano-banana-2-lite", "nano-banana-lite", "nano-banana"];
/** Models that can really run: a switched-on platform has them, or they're the person's own. Newest families first, then A to Z. */
export function usableModels(models: ModelDef[], platforms: Platform[], kind: ModelDef["kind"]): ModelDef[] {
  const all = models.filter((m) => m.enabled && m.kind === kind);
  const ok = all.filter((m) => m.apiKeyEnc || (!m.builtin && m.notes !== "platform") || platforms.some((p) => p.enabled && p.models[m.id] !== undefined));
  const rank = (m: ModelDef) => (FIRST.indexOf(m.id) + 1 || 99);
  return (ok.length ? ok : all).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/**
 * Choosing whose credits pay (and opening the app) moves a Nano Banana pick to one that platform really has,
 * e.g. Google Flow has 2.1 but no Nano Banana 3, instead of quietly sending the render somewhere else.
 */
function fitNanoBanana() {
  const s = useStudio.getState();
  if (s.routeMode !== "lock" || !s.imageModelId.startsWith("nano-banana")) return;
  const pf = s.platforms.find((p) => p.id === s.lockPlatform && p.enabled);
  if (!pf || pf.models[s.imageModelId] !== undefined) return;
  const next = ["nano-banana-2-1", "nano-banana-2", "nano-banana-pro", ...Object.keys(pf.models)].find(
    (id) => id.startsWith("nano-banana") && pf.models[id] !== undefined && s.models.some((m) => m.id === id),
  );
  if (next) useStudio.setState({ imageModelId: next });
}
useStudio.subscribe((s, prev) => {
  if (s.routeMode !== prev.routeMode || s.lockPlatform !== prev.lockPlatform) fitNanoBanana();
});
useStudio.persist?.onFinishHydration(fitNanoBanana);
if (useStudio.persist?.hasHydrated()) fitNanoBanana();
