"use client";
/**
 * Google AI Studio voices (Gemini TTS) with the person's own free API key, kept encrypted on this device.
 * Accent: Google has no accent setting, so an accent is made by designing a voice from a description of it.
 * A designed voice is made once per description and reused.
 */
import { decryptSecret } from "./secure";
import { useStudio } from "./store";

const API = "https://generativelanguage.googleapis.com/v1beta";
const MODEL = "gemini-3.8-flash-tts";

export const AI_STUDIO_VOICES: [string, string, "female" | "male" | ""][] = (
  "Zephyr:Bright Puck:Upbeat Charon:Informative Kore:Firm Fenrir:Excitable Leda:Youthful Orus:Firm Aoede:Breezy Callirrhoe:Easy-going Autonoe:Bright Enceladus:Breathy Iapetus:Clear Umbriel:Easy-going Algieba:Smooth Despina:Smooth Erinome:Clear Algenib:Gravelly Rasalgethi:Informative Laomedeia:Upbeat Achernar:Soft Alnilam:Firm Schedar:Even Gacrux:Mature Pulcherrima:Forward Achird:Friendly Zubenelgenubi:Casual Sadachbia:Lively Sadaltager:Knowledgeable Sulafat:Warm Vindemiatrix:Gentle"
).split(" ").map((x) => [x.split(":")[0], x.split(":")[1], ""]);

/** a voice that doesn't exist yet: "design|female|Ghanaian|calm, warm" */
export const designId = (gender: string, accent: string, style = "") => `design|${gender}|${accent.replace(/\|/g, " ").trim()}|${style.replace(/\|/g, " ").trim()}`;

async function api<T>(path: string, body: unknown): Promise<T> {
  const key = await decryptSecret(useStudio.getState().aiStudioKeyEnc);
  if (!key) throw new Error("Add your Google AI Studio key in Audio first.");
  const r = await fetch(`${API}/${path}`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!r.ok) throw new Error(`Google AI Studio: ${r.status === 429 ? "the free limit is used up for now. Try again later." : j.error?.message || r.status}`);
  return j as T;
}

async function designed(id: string): Promise<string> {
  const known = useStudio.getState().aiVoices?.[id];
  if (known) return known;
  const [, gender, accent, style] = id.split("|");
  const input = `A natural ${gender || "female"} voice speaking with a ${accent} accent.${style ? ` ${style}.` : ""} Clear studio recording.`;
  const v = await api<{ id?: string }>("voices", { store: true, voice: { model: MODEL, type: "prompted", display_name: `${accent} ${gender}`.slice(0, 60), prompted: { input } } });
  if (!v.id) throw new Error("Google AI Studio didn't make the voice.");
  useStudio.getState().set({ aiVoices: { ...useStudio.getState().aiVoices, [id]: v.id } });
  return v.id;
}

/** Speaks the text; returns a WAV data URL. */
export async function aiSpeak(text: string, voiceId: string, style = ""): Promise<string> {
  const custom = voiceId.startsWith("design|");
  const voice = custom ? await designed(voiceId) : voiceId;
  const j = await api<{ steps?: { content?: { type?: string; data?: string; mime_type?: string }[] }[] }>("interactions", {
    model: MODEL,
    input: [{ type: "user_input", content: [{ type: "text", text, ...(style && !custom ? { annotations: [{ type: "speech_metadata", style }] } : {}) }] }],
    response_format: { type: "audio" },
    generation_config: { speech_config: [{ voice }] },
  });
  const a = (j.steps || []).flatMap((s) => s.content || []).find((c) => c.data);
  if (!a?.data) throw new Error("Google AI Studio returned no audio.");
  return `data:${a.mime_type || "audio/wav"};base64,${a.data}`;
}
