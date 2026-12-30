"use client";
/**
 * Real voiceover and music, made on the platforms you connect and paid from their credits.
 *  - Flick: ElevenLabs voices (search_voices / generate_dialog), ElevenLabs music; free exact quotes with dry_run
 *  - Google Vids: Gemini TTS voices and Lyria music, from the account's own allowance
 *  - PixVerse: MiniMax / ElevenLabs speech (audio_catalog / create_voice) and music (create_music); published prices
 * Everything polls until the file exists and returns its URL. Nothing here is retried after a paid submit.
 */
import { AI_STUDIO_VOICES, aiSpeak, designId } from "./aistudio";
import { useStudio } from "./store";
import { call, detectAdapter, parse, shareLocalFile, sleep, vidsCall, vidsReady } from "./adapters";
import { bridgeHeaders, mcpRpc, textOf } from "./bridge";
import type { Platform } from "./types";
import { uid } from "./util";

export interface Voice {
  id: string;
  name: string;
  preview?: string;
  gender?: string;
  accent?: string;
  language?: string;
  note?: string;
}
export interface VoiceLine {
  text: string;
  voiceId: string;
  voiceName?: string;
}
export interface AudioResult {
  url: string;
  seconds?: number;
  charged?: number;
}

type Line = (l: string) => void;
const adapterOf = (pf: Platform): string | undefined => (pf.id === AI_STUDIO.id ? "aistudio" : pf.adapter || detectAdapter(pf));
/** not a render platform: voices only, present once a key is saved */
export const AI_STUDIO: Platform = { id: "aistudio", name: "Google AI Studio (free)", mode: "api", enabled: true, url: "", mcpConfig: "", command: "", argTemplate: "", submitPath: "", pollPath: "", assetPath: "", balancePath: "", balance: 0, balanceSource: "manual", allotment: 0, period: "daily", threshold: 0, models: {}, features: [], tools: [], status: "connected" };

/** Connected platforms that can make speech and music. */
export function audioPlatforms(platforms: Platform[]): Platform[] {
  // Vids last, so what was used by default before stays the default
  const own = platforms.filter((p) => p.enabled && p.status === "connected" && ["flick", "pixverse", "vids"].includes(adapterOf(p) || "")).sort((a, b) => Number(adapterOf(a) === "vids") - Number(adapterOf(b) === "vids"));
  return useStudio.getState().aiStudioKeyEnc ? [...own, AI_STUDIO] : own;
}

const PV_VOICE_MODEL = "speech-2.8-hd"; // 1 credit per 50 characters
const PV_MUSIC_MODEL = "music-2.6"; // 40 credits a track

/** PixVerse tools/call returning its structured reply, or the JSON in its text */
async function pv<T = Record<string, unknown>>(pf: Platform, name: string, args: Record<string, unknown>): Promise<T & { _text: string }> {
  const r = (await mcpRpc(pf, "tools/call", { name, arguments: args })) as { isError?: boolean; structuredContent?: unknown } | null;
  const text = textOf(r);
  if (r?.isError) throw new Error(`PixVerse: ${text.slice(0, 300) || `${name} failed`}`);
  return { ...(((r?.structuredContent as T) || parse<T>(text) || {}) as T), _text: text };
}

/** Accents the voice library really has. Ghanaian and Kenyan are found through the voices' own descriptions. */
export const ACCENTS = ["Ghanaian", "Nigerian", "South African", "Kenyan", "African", "American", "African American", "US Southern", "Canadian", "British", "Irish", "Scottish", "Australian", "Jamaican", "Caribbean", "Indian", "Filipino", "Singaporean", "French", "Spanish", "Italian", "German", "Russian", "Arabic", "Chinese", "Korean", "Japanese"];
export const ACCENT_OPTIONS = [{ id: "", label: "Any accent" }, ...ACCENTS.map((a) => ({ id: a, label: a }))];
/** PixVerse doesn't say what accent its voices have, so accents need Flick. */
export const hasAccents = (pf?: Platform) => !!pf && (adapterOf(pf) === "flick" || adapterOf(pf) === "aistudio");

const voiceCache = new Map<string, Promise<Voice[]>>();
/** Voices a platform offers for narration (cached per platform, language and gender). */
export function listVoices(pf: Platform, opts: { language?: string; gender?: string; accent?: string } = {}): Promise<Voice[]> {
  const accent = hasAccents(pf) ? opts.accent : "";
  const key = `${pf.id}@${pf.account || ""}|${opts.language || "en"}|${opts.gender || ""}|${accent || ""}`;
  if (!voiceCache.has(key)) {
    const p = (async (): Promise<Voice[]> => {
      if (adapterOf(pf) === "flick") {
        const out: Voice[] = [];
        const lang0 = opts.language && opts.language !== "en" ? { language: opts.language } : {};
        const find = async (q: Record<string, unknown>) => {
          const j = parse<{ voices?: { voice_id: string; name: string; preview_url?: string; gender?: string; accent?: string; language?: string; description?: string }[] }>(
            await call(pf, "search_voices", { ...q, ...lang0 }),
          );
          (j?.voices || []).forEach((v) => out.push({ id: v.voice_id, name: v.name, preview: v.preview_url, gender: v.gender, accent: v.accent, language: v.language, note: v.description?.slice(0, 120) }));
          return j?.voices?.length || 0;
        };
        if (accent) {
          // men and women separately, so both are there; some accents are only named in the voices' descriptions
          for (const gender of opts.gender ? [opts.gender] : ["female", "male"])
            if (!(await find({ accent: accent.toLowerCase(), gender }))) await find({ search: accent.toLowerCase(), gender });
        } else for (const use_case of ["narrative_story", "conversational"]) await find({ use_case, ...(opts.gender ? { gender: opts.gender } : {}) });
        // English-speaking voices first unless another language was asked for
        const lang = opts.language || "en";
        return [...out.filter((v) => v.language === lang), ...out.filter((v) => v.language !== lang)].filter((v, i, a) => a.findIndex((x) => x.id === v.id) === i);
      }
      if (adapterOf(pf) === "aistudio") {
        const genders = opts.gender ? [opts.gender] : ["female", "male"];
        if (accent) return genders.map((g) => ({ id: designId(g, accent), name: `${accent} ${g}`, gender: g, accent }));
        return AI_STUDIO_VOICES.map(([name, note]) => ({ id: name, name, note }));
      }
      if (adapterOf(pf) === "vids") {
        const video = await vidsReady(pf);
        const r = await vidsCall(pf, "vids_voices", { video });
        const list = (Array.isArray(r) ? r : (r.voices as unknown[]) || []) as (string | { name?: string; voice?: string; description?: string })[];
        return list
          .map((v) => (typeof v === "string" ? { name: v.split(/\s*[-:(,]\s*/)[0], note: v } : { name: v.name || v.voice || "", note: v.description }))
          .filter((v) => v.name)
          .map((v) => ({ id: v.name, name: v.name, note: v.note }));
      }
      const j = await pv<{ voices?: { voice_id: string; display_name: string; preview_url?: string; gender?: string; accent?: string; recommended_languages?: string[]; style_tags?: string[] }[] }>(pf, "audio_catalog", {
        kind: "voices",
        model: PV_VOICE_MODEL,
        language: opts.language || "en",
        page_size: 50,
      });
      return (j.voices || [])
        .filter((v) => !opts.gender || v.gender === opts.gender || v.gender === "neutral")
        .map((v) => ({ id: v.voice_id, name: v.display_name, preview: v.preview_url, gender: v.gender, accent: v.accent, language: v.recommended_languages?.[0], note: v.style_tags?.join(", ") }));
    })();
    voiceCache.set(key, p);
    p.catch(() => voiceCache.delete(key));
  }
  return voiceCache.get(key)!;
}

/** What narration will cost: Flick's free quote, PixVerse's published per-character price. */
export async function quoteVoice(pf: Platform, lines: VoiceLine[]): Promise<number | null> {
  const chars = lines.reduce((a, l) => a + l.text.length, 0);
  if (!chars || adapterOf(pf) === "vids" || adapterOf(pf) === "aistudio") return 0;
  if (adapterOf(pf) === "pixverse") return lines.reduce((a, l) => a + Math.max(1, Math.ceil(l.text.length / 50)), 0);
  const project_id = pf.adapterConfig?.projectId;
  if (!project_id) return null;
  try {
    const j = parse<{ credits_total?: number }>(await call(pf, "generate_dialog", { project_id, dry_run: true, lines: lines.map((l) => ({ text: l.text, voice_id: l.voiceId, ...(l.voiceName ? { voice_name: l.voiceName.slice(0, 100) } : {}) })) }));
    return typeof j?.credits_total === "number" ? j.credits_total : null;
  } catch {
    return null;
  }
}

/** What a music bed will cost. */
export async function quoteMusic(pf: Platform): Promise<number | null> {
  if (adapterOf(pf) === "vids") return 0;
  if (adapterOf(pf) === "aistudio") return null;
  if (adapterOf(pf) === "pixverse") return 40;
  const project_id = pf.adapterConfig?.projectId;
  if (!project_id) return null;
  try {
    const j = parse<{ credits_total?: number }>(await call(pf, "generate_music", { project_id, dry_run: true, prompt: "instrumental underscore" }));
    return typeof j?.credits_total === "number" ? j.credits_total : null;
  } catch {
    return null;
  }
}

/* --- Flick: jobs land on a board; wait, then fetch the file link --- */
async function flickJob(pf: Platform, tool: string, args: Record<string, unknown>, what: string, onLine: Line): Promise<AudioResult> {
  const project_id = pf.adapterConfig?.projectId;
  if (!project_id) throw new Error("Choose a Flick project for renders in Settings → Flick.");
  const board_name = "Film Studio Companion audio";
  const j = parse<{ jobs?: { job_id: string }[]; job_id?: string }>(await call(pf, tool, { project_id, board_name, ...args }));
  const job = j?.jobs?.[0]?.job_id || j?.job_id;
  if (!job) throw new Error(`Flick didn't start the ${what}`);
  for (let i = 0; i < 30; i++) {
    const w = parse<{ jobs?: { status: string; error?: string }[] }>(await call(pf, "wait_for_jobs", { job_ids: [job], timeout_seconds: 50 }));
    const s = w?.jobs?.[0];
    if (s?.status === "succeeded") {
      const d = parse<{ media?: { url: string; duration?: number }[] }>(await call(pf, "download_media", { project_id, media_ids: [job] }));
      const m = d?.media?.[0];
      if (!m?.url) throw new Error(`Flick finished the ${what} but returned no file link`);
      return { url: m.url, seconds: m.duration };
    }
    if (s && /fail|error|cancel/i.test(s.status)) throw new Error(`Flick ${what} failed${s.error ? `: ${s.error}` : ""}`);
    onLine(`Flick is making the ${what}…`);
  }
  throw new Error(`Flick is still making the ${what}: it will appear on the "${board_name}" board.`);
}

/* --- PixVerse: async audio task, polled with audio_status --- */
async function pvAudio(pf: Platform, tool: string, args: Record<string, unknown>, what: string, onLine: Line): Promise<AudioResult> {
  const sub = await pv<Record<string, unknown>>(pf, tool, { ...args, client_request_id: uid("fsc") });
  const id = String(sub.audio_id ?? (sub.audio_ids as unknown[] | undefined)?.[0] ?? sub.id ?? sub._text.match(/audio_ids?\D{0,8}(\d{6,})/)?.[1] ?? "");
  if (!/^\d+$/.test(id)) throw new Error(`PixVerse didn't start the ${what}: ${sub._text.slice(0, 200)}`);
  for (let i = 0; i < 90; i++) {
    await sleep(i < 3 ? 2000 : 4000);
    let s: Record<string, unknown> & { _text: string };
    try {
      s = await pv<Record<string, unknown>>(pf, "audio_status", { id });
    } catch (e) {
      if (/fetch failed|timed out|ECONN|network/i.test(String(e))) continue; // read-only: safe to ask again
      throw e;
    }
    const status = String(s.status ?? s.state ?? "").toLowerCase();
    const url = [s.audio_url, s.url, s.media_url, (s.result as { url?: string } | undefined)?.url].find((u) => typeof u === "string" && /^https:/.test(u)) as string | undefined;
    if (/fail|moderat|reject|cancel/.test(status)) throw new Error(`PixVerse ${what} ${status}: ${s._text.slice(0, 160)}`);
    if (url) {
      const sec = Number(s.duration ?? s.duration_seconds ?? (typeof s.duration_ms === "number" ? s.duration_ms / 1000 : NaN));
      return { url, seconds: Number.isFinite(sec) && sec > 0 ? sec : undefined, charged: typeof s.credits === "number" ? s.credits : undefined };
    }
    if (i % 4 === 0) onLine(`PixVerse is making the ${what}…`);
  }
  throw new Error(`PixVerse is still making the ${what}: task ${id} will appear in your PixVerse library.`);
}

/** Saved as a file by the bridge when it can, so long takes don't fill the browser's storage. */
async function keepAudio(dataUrl: string): Promise<string> {
  const st = useStudio.getState();
  try {
    const r = await fetch(`${st.bridgeUrl}/media/keep`, { method: "POST", headers: { "content-type": "application/json", ...(await bridgeHeaders()) }, body: JSON.stringify({ src: dataUrl }) });
    const j = await r.json();
    if (r.ok && j.file) return `${st.bridgeUrl}/files/${encodeURIComponent(String(j.file))}`;
  } catch {
    /* no bridge: keep it in the page */
  }
  return dataUrl;
}

/* --- Google Vids: the file is saved on this computer and served by the bridge --- */
async function vidsAudio(pf: Platform, tool: "vids_voiceover" | "vids_music", args: Record<string, unknown>, what: string, onLine: Line): Promise<AudioResult> {
  const video = await vidsReady(pf, onLine);
  onLine(`Google Vids is making the ${what}…`);
  const r = await vidsCall(pf, tool, { video, project: "FilmStudioCompanion", ...args }, onLine);
  if (typeof r.file !== "string") throw new Error(`Google Vids made no ${what} file. Check the Vids window.`);
  return { url: await shareLocalFile(r.file) };
}

/** Speak lines (one voice for narration, several for a podcast scene). */
export async function makeVoice(pf: Platform, lines: VoiceLine[], maxCredits: number, onLine: Line = () => {}, style = ""): Promise<AudioResult> {
  if (adapterOf(pf) === "aistudio") {
    if (new Set(lines.map((l) => l.voiceId)).size > 1) throw new Error("Google AI Studio speaks one voice per clip here: send each speaker's line separately.");
    onLine("Google AI Studio is speaking…");
    return { url: await keepAudio(await aiSpeak(lines.map((l) => l.text).join(" "), lines[0].voiceId, style)) };
  }
  if (adapterOf(pf) === "flick")
    return flickJob(pf, "generate_dialog", { max_credits: maxCredits, lines: lines.map((l) => ({ text: l.text, voice_id: l.voiceId, ...(l.voiceName ? { voice_name: l.voiceName.slice(0, 100) } : {}) })) }, "voiceover", onLine);
  if (adapterOf(pf) === "vids") {
    if (new Set(lines.map((l) => l.voiceId)).size > 1) throw new Error("Google Vids speaks one voice per clip: send each speaker's line separately.");
    const script = lines.map((l) => l.text).join(" ");
    if (script.length > 2500) throw new Error("Google Vids takes at most 2,500 characters per voiceover.");
    return vidsAudio(pf, "vids_voiceover", { script, voice: lines[0].voiceId, new_scene: true }, "voiceover", onLine);
  }
  if (new Set(lines.map((l) => l.voiceId)).size > 1) throw new Error("PixVerse speaks one voice per clip: send each speaker's line separately.");
  return pvAudio(pf, "create_voice", { text: lines.map((l) => l.text).join(" "), model: PV_VOICE_MODEL, voice_id: lines[0].voiceId }, "voiceover", onLine);
}

/** An instrumental music bed from a description. */
export async function makeMusic(pf: Platform, prompt: string, maxCredits: number, onLine: Line = () => {}): Promise<AudioResult> {
  if (adapterOf(pf) === "aistudio") throw new Error("Google AI Studio is for voices here: pick another platform for music.");
  if (adapterOf(pf) === "flick") return flickJob(pf, "generate_music", { prompt: prompt.slice(0, 2000), max_credits: maxCredits }, "music", onLine);
  if (adapterOf(pf) === "vids") return vidsAudio(pf, "vids_music", { prompt: prompt.slice(0, 2000), instrumental: true, length: "30s", insert: false }, "music", onLine);
  return pvAudio(pf, "create_music", { model: PV_MUSIC_MODEL, prompt: prompt.slice(0, 2000), instrumental: true }, "music", onLine);
}

/** Length of an audio file in seconds, read by the browser (no download needed beyond the header). */
export function audioSeconds(url: string): Promise<number | undefined> {
  return new Promise((ok) => {
    const a = new Audio();
    a.preload = "metadata";
    const done = (v?: number) => ((a.src = ""), ok(v));
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : undefined);
    a.onerror = () => done(undefined);
    setTimeout(() => done(undefined), 15000);
    a.src = url;
  });
}

/** Read the platform's live balance after a paid audio job, so the wallet stays right. */
export async function refreshBalance(pf: Platform) {
  if (pf.id === AI_STUDIO.id) return;
  const { syncBalance } = await import("./bridge");
  await syncBalance(useStudio.getState().platforms.find((p) => p.id === pf.id) || pf);
}
