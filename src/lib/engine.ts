"use client";
/**
 * The Claude "Power Engine". Every studio operation goes through here:
 *  - breakdownScript   : Showrunner — script/idea → scenes, beats, dialogue, shot lists (JSON)
 *  - compilePrompt     : Optical Prompt Compiler — UI camera state → model-specific prompt
 *  - continuity        : Continuity & Asset Guardian — cast/wardrobe/lighting descriptors
 *  - generateAdapter   : Zero-code adapter — raw API docs → registry entry + adapter code
 * Everything runs on the person's own Claude sign-in through Claude Code and the local bridge. There is no offline
 * stand-in: when Claude can't answer, the task stops with the reason and nothing is spent.
 */
import { useStudio } from "./store";
import { decryptSecret } from "./secure";
import { artifactClaude, askArtifact, inArtifact } from "./artifact";
import { refreshClaude, useClaude } from "./claudeAuth";
import type { CastMember, CinemaSettings, Episode, ModelDef, PromptStyle, Scene, Shot, VaultRef } from "./types";
import { tempoLabel } from "./presets";
import { uid } from "./util";

export const CLAUDE_MODELS = [
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 — balanced (default)" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 — deepest reasoning" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 — fastest" },
];

type Result<T> = { value: T; mode: "live" | "local"; note?: string };

/** The Power Engine is Claude Code on this computer, reached through the local bridge. */
export function claudeSource(): "claude-code" | "none" {
  return inArtifact() || useStudio.getState().bridgeTokenEnc ? "claude-code" : "none";
}

/** Claude through Claude Code on this computer (your Pro/Max sign-in), via the local bridge's /claude route. */
async function callClaudeCode(system: string, user: string): Promise<string | null> {
  const st = useStudio.getState();
  const token = await decryptSecret(st.bridgeTokenEnc);
  if (!token) return null;
  let res: Response;
  try {
    res = await fetch(`${st.bridgeUrl}/claude`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-bridge-token": token },
      body: JSON.stringify({ system, user, model: st.claudeModel }),
    });
  } catch {
    throw new Error("Local bridge isn't running — start it with: node bridge/fsc-bridge.mjs");
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Claude Code: ${j.error || res.status}`);
  return String(j.text ?? "");
}

/** One Claude call, always through Claude Code. Throws with the reason when Claude can't answer. */
export async function callClaude(system: string, user: string, _maxTokens = 2000): Promise<string | null> {
  const direct = await artifactClaude();
  if (direct) return askArtifact(direct, system, user, useStudio.getState().claudeModel);
  const text = await callClaudeCode(system, user);
  if (text === null) throw new Error("Claude isn't connected: save the local bridge's token in Settings.");
  return text;
}

let lastFailure = "";
/** Why the last Claude call failed, in words for the page. */
export const claudeFailure = () => `Claude couldn't answer, so nothing was made or spent. ${lastFailure}`.trim();
/** Remember the reason, and bring up the sign-in when that's what is missing. */
function claudeFailed(e: unknown): string {
  lastFailure = e instanceof Error ? e.message : String(e);
  void refreshClaude(true).then((s) => s !== "ready" && s !== "artifact" && useClaude.setState({ open: true }));
  return lastFailure;
}

/** callClaude for tools with their own fallback: a failed call (signed out, limit reached, bridge off) is logged and gives null. */
export async function askClaude(task: string, system: string, user: string, maxTokens = 2000): Promise<string | null> {
  const t0 = performance.now();
  const log = useStudio.getState().log;
  try {
    const text = await callClaude(system, user, maxTokens);
    if (text !== null) log({ task, mode: "live", model: useStudio.getState().claudeModel, ms: Math.round(performance.now() - t0), ok: true });
    return text;
  } catch (e) {
    const note = claudeFailed(e);
    log({ task, mode: "live", model: useStudio.getState().claudeModel, ms: Math.round(performance.now() - t0), ok: false, note: `Claude call failed: ${note}` });
    return null;
  }
}

function extractJson<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  return JSON.parse(raw) as T;
}

/** Every engine task is Claude's. There is no stand-in: a failed call stops the task with the reason. */
async function run<T>(task: string, live: () => Promise<T | null>): Promise<Result<T>> {
  const st = useStudio.getState();
  const t0 = performance.now();
  const done = (ok: boolean, note?: string) => st.log({ task, mode: "live", model: st.claudeModel, ms: Math.round(performance.now() - t0), ok, note });
  try {
    const value = await live();
    if (value === null) throw new Error("Claude gave no usable answer. Try again.");
    done(true);
    return { value, mode: "live" };
  } catch (e) {
    done(false, `Claude call failed: ${claudeFailed(e)}`);
    throw new Error(claudeFailure());
  }
}

/* ------------------------------------------------------------------ */
/* Continuity & Asset Guardian                                         */
/* ------------------------------------------------------------------ */

export function continuityLocal(cast: CastMember[], refs: VaultRef[], settings: CinemaSettings, prev?: Shot): string {
  const parts: string[] = [];
  cast.forEach((c) => {
    const w = c.wardrobe.find((x) => x.id === c.activeWardrobe) || c.wardrobe[0];
    parts.push(`${c.name}: ${c.face}${w ? `; wearing ${w.description}` : ""}${c.styleTags.length ? `; look: ${c.styleTags.join(", ")}` : ""}`);
  });
  refs.forEach((r) => parts.push(`${r.kind} "${r.name}": ${r.description}`));
  if (prev) {
    parts.push(
      `match previous shot "${prev.title}": same ${prev.settings.lighting.toLowerCase()} light direction, ${prev.settings.camera} texture, keep screen direction and eyelines consistent, open on its final frame`,
    );
  }
  parts.push(`lighting continuity: ${settings.lighting.toLowerCase()}`);
  return parts.join(" | ");
}

export async function continuity(cast: CastMember[], refs: VaultRef[], settings: CinemaSettings, prev?: Shot): Promise<Result<string>> {
  // Nothing to keep consistent (no cast, references or previous shot): the rule-based line is enough, and it saves a Claude round trip.
  if (!cast.length && !refs.length && !prev) return { value: continuityLocal(cast, refs, settings, prev), mode: "local" };
  return run(
    "Continuity Guardian",
    async () => {
      const text = await callClaude(
        "You are the Continuity & Asset Guardian for an AI film studio. Produce one compact line of visual consistency descriptors (identity, wardrobe, props, lighting direction, colour grade, spatial positioning/screen direction) to inject into the next shot prompt. No preamble.",
        JSON.stringify({ cast, references: refs, settings, previousShot: prev ? { title: prev.title, prompt: prev.compiled || prev.prompt, settings: prev.settings } : null }),
        400,
      );
      return text ? text.trim() : null;
    },
  );
}

/* ------------------------------------------------------------------ */
/* Optical Prompt Compiler                                             */
/* ------------------------------------------------------------------ */

const CAMERA_TEXT: Record<string, string> = {
  "35mm Film": "shot on 35mm film, organic grain, rich halation",
  "8mm Vintage": "super 8mm home-movie look, gate weave, heavy grain, faded colours",
  "Modern Digital": "modern large-format digital cinema camera, clean high dynamic range",
  "DV Camcorder": "early 2000s DV camcorder, interlaced edges, low dynamic range, candid feel",
  "Classic 16mm Film": "16mm film, documentary texture, visible grain",
  "Modular 8K Digital": "8K modular digital cinema camera, razor detail",
};
const LENS_TEXT: Record<string, string> = {
  Anamorphic: "anamorphic lens, oval bokeh, horizontal flares, slight edge distortion",
  "Vintage Prime": "vintage prime lens, soft contrast, swirly bokeh",
  "Clean Spherical": "clean spherical lens, neutral rendering, sharp edges",
  "Warm Cinema Prime": "warm cinema prime, gentle roll-off",
  Macro: "macro lens, extreme close detail",
  Fisheye: "fisheye lens, curved horizon",
};

function apertureText(a: string) {
  const n = parseFloat(a.replace("f/", ""));
  if (n <= 2) return `${a}, very shallow depth of field, creamy background separation`;
  if (n <= 4) return `${a}, moderate depth of field`;
  return `${a}, deep focus, everything sharp`;
}

function moveText(m: { type: string; amount: number }) {
  const speed = m.amount < 34 ? "subtle" : m.amount < 67 ? "steady" : "aggressive";
  return `${speed} ${m.type.toLowerCase()}`;
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const STYLE_GUIDE: Record<PromptStyle, string> = {
  prose: "flowing cinematic prose; describe subject, action, camera move, lens and light in natural sentences; include sound cues when the model supports native audio",
  tags: "dense comma-separated descriptors ordered: subject+action, camera move, camera body, lens, aperture, light, mood, quality tags",
  timecoded: "a timecoded beat list like [0-3s] … [3-6s] … covering the full duration, then a Look line and Audio line",
  weighted: "Stable Diffusion syntax with (token:weight) emphasis and a separate 'Negative prompt:' line",
  mj: "Midjourney syntax: comma-separated description followed by --ar, --style raw and --stylize flags",
};

export async function compilePrompt(prompt: string, s: CinemaSettings, model: ModelDef, cont = ""): Promise<Result<string>> {
  return run(
    `Prompt Compiler → ${model.name}`,
    async () => {
      const text = await callClaude(
        `You are the Optical Prompt Compiler of an AI film studio. Translate the director's UI state into ONE hyper-optimised prompt for the target model "${model.name}" (${model.vendor}). Required syntax: ${STYLE_GUIDE[model.promptStyle]}. Respect the model's capabilities: ${model.capabilities.join(", ")}. The "idea" is the subject of the shot and must stay its subject: never replace or drop what it describes. Use the "continuity" descriptors only for characters, props or places the idea names or clearly calls for (a person, someone, she/he…); if the idea doesn't feature a character, leave the cast out and keep only the lighting/style continuity.${model.kind === "image" ? " This is a still image: describe one frozen frame, with no camera movement, pacing, motion or sound." : ""} Keep it under 120 words. Output only the prompt.`,
        JSON.stringify({ idea: prompt, camera: s, continuity: cont, tempo: tempoLabel(s.tempo) }),
        600,
      );
      return text ? text.trim() : null;
    },
  );
}

/* ------------------------------------------------------------------ */
/* Showrunner & Breakdown Agent                                        */
/* ------------------------------------------------------------------ */

const EMOTIONS: [string, RegExp, number][] = [
  ["Dread", /\b(fear|dark|shadow|scream|blood|threat|flicker|shudder)\w*/i, 8],
  ["Confrontation", /\b(never|lie|knew|why|supposed|angry|slam|hesitat)\w*/i, 7],
  ["Resolve", /\b(together|finish|promise|decide|must|will)\b/i, 6],
  ["Longing", /\b(miss|hope|remember|alone|lights fall|silent)\w*/i, 5],
  ["Joy", /\b(laugh|smile|dance|celebrat|kiss)\w*/i, 4],
  ["Curiosity", /\b(search|scan|find|look|wonder|envelope)\w*/i, 4],
];

export async function breakdownScript(script: string, cast: CastMember[]): Promise<Result<Pick<Episode, "title" | "logline" | "scenes">>> {
  return run(
    "Showrunner breakdown",
    async () => {
      const text = await callClaude(
        `You are the AI Showrunner of a short-drama studio. Break the script or story idea into a JSON object:
{"title":string,"logline":string,"scenes":[{"title":string,"location":string,"beat":string,"emotion":"Dread"|"Confrontation"|"Resolve"|"Longing"|"Joy"|"Curiosity"|"Neutral","intensity":0-10,"summary":string,"dialogue":[{"character":string,"line":string}],"shots":[{"description":string,"shotType":string,"movement":string,"duration":number,"characters":[string]}]}]}
Use vertical-drama pacing (hooks, reversals, cliffhanger). Durations in seconds (2-10). Known cast: ${cast.map((c) => c.name).join(", ") || "none"}. Reply with JSON only.`,
        script,
        4000,
      );
      if (!text) return null;
      const j = extractJson<Pick<Episode, "title" | "logline" | "scenes">>(text);
      j.scenes = j.scenes.map((s) => ({ ...s, id: uid("sc"), dialogue: s.dialogue || [], shots: (s.shots || []).map((p) => ({ ...p, id: uid("sp"), characters: p.characters || [] })) }));
      return j;
    },
  );
}

/* ------------------------------------------------------------------ */
/* Zero-code Model Adapter Generator                                   */
/* ------------------------------------------------------------------ */

export type AdapterDraft = Partial<ModelDef>;

export function adapterCode(d: AdapterDraft) {
  const map = JSON.stringify(d.paramMap || {}, null, 2).replace(/\n/g, "\n  ");
  return `// Auto-generated adapter for ${d.name || "model"} (${d.provider})
export const adapter = {
  endpoint: ${JSON.stringify(d.endpoint || "")},
  auth: ${JSON.stringify(d.provider === "fal" ? "Authorization: Key <API_KEY>" : "Authorization: Bearer <API_KEY>")},
  paramMap: ${map},
  buildRequest(controls) {
    const body = ${d.staticParams && d.staticParams !== "{}" ? d.staticParams : "{}"};
    for (const [app, key] of Object.entries(this.paramMap)) {
      if (controls[app] !== undefined) setPath(body, key, controls[app]);
    }
    return ${d.provider === "replicate" ? "{ input: body }" : "body"};
  },
  parseResponse(json) {
    return getPath(json, ${JSON.stringify(d.responsePath || "url")});
  },
};`;
}

export async function generateAdapter(docs: string): Promise<Result<AdapterDraft>> {
  return run(
    "Adapter Generator",
    async () => {
      const text = await callClaude(
        `You write request/response adapters for an AI film studio's model registry. Read the pasted API documentation and reply with JSON only:
{"name":string,"vendor":string,"kind":"video"|"image"|"audio","provider":"rest"|"fal"|"replicate"|"vertex"|"openrouter"|"webhook","endpoint":string,"method":"POST","capabilities":[subset of "t2i","i2i","t2v","i2v","first_last","char_ref","native_audio","motion_transfer"],"paramMap":{appParam:payloadKeyDotPath} where appParam in prompt,negative_prompt,aspect_ratio,duration,resolution,cfg_scale,seed,reference_urls,first_frame_url,last_frame_url,audio,"staticParams":stringified JSON of fixed fields,"responsePath":dot path to the output URL,"promptStyle":"prose"|"tags"|"timecoded"|"weighted"|"mj","maxDuration":number,"notes":string,"adapterCode":string (a small JS module with buildRequest(controls) and parseResponse(json))}`,
        docs.slice(0, 30000),
        3000,
      );
      if (!text) return null;
      return extractJson<AdapterDraft>(text);
    },
  );
}

export async function testClaude(): Promise<string> {
  const t = await callClaude("Reply with exactly: Power Engine online.", "ping", 20);
  if (t === null) throw new Error("Claude isn't set up: connect the local bridge below (uses your Claude Code sign-in) or save an API key.");
  return `${t.trim()} (${inArtifact() ? "Claude, through this artifact" : "Claude Code sign-in"})`;
}
