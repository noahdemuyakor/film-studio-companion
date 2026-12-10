"use client";
/**
 * Topic to Video: one topic -> a narrated, scene-by-scene video (long-form, Short, two-host podcast or single scene),
 * plus a publish kit (title, description, tags, thumbnail), topic ideas, and a prompt builder for other AI tools.
 * Claude writes the plan; without Claude a simple local plan keeps the studio usable.
 */
import { askClaude } from "./engine";
import { uid } from "./util";

export type TopicFormat = "long" | "short" | "podcast" | "single";
export type CaptionStyle = "none" | "clean" | "boxed" | "yellow" | "pop" | "minimal";
export type Pace = "calm" | "standard" | "energetic";

export interface TopicScene {
  id: string;
  narration: string;
  speaker?: 0 | 1; // podcast: which host speaks
  visual: string; // image/video prompt for the scene
  seconds: number; // planned length; the real voice length wins when there is one
  imageUrl?: string;
  imageNative?: { platformId: string; id: string };
  videoUrl?: string;
  voiceUrl?: string;
  voiceSeconds?: number;
  status?: "idle" | "working" | "done" | "error";
  error?: string;
}

export interface TopicPlan {
  title: string;
  hook: string;
  scenes: TopicScene[];
  description: string;
  tags: string[];
  thumbnailPrompt: string;
  thumbnailText: string;
  musicPrompt: string;
}

export interface TopicProject {
  id: string;
  topic: string;
  format: TopicFormat;
  style: string; // a STYLES id
  minutes: number;
  sceneEvery: number; // seconds per scene
  pace: Pace;
  captions: CaptionStyle;
  engagement: { subscribe: boolean; like: boolean; comment: boolean };
  motion: "still" | "animated"; // stills with a slow zoom, or animate every scene with a video model
  music: boolean;
  language: string;
  voicePf: string;
  voiceId: string;
  voiceName: string;
  voice2Id?: string; // podcast second host
  voice2Name?: string;
  hosts: [string, string];
  castId?: string; // recurring character from the Vault
  imageModelId?: string;
  videoModelId?: string;
  imgRes?: string;
  thumbStyle?: "words" | "title" | "none";
  autopilotId?: string;
  ownScript?: string; // paste-your-own-script mode
  plan?: TopicPlan;
  thumbnailUrl?: string;
  musicUrl?: string;
  exportUrl?: string;
  createdAt: number;
}

export const STYLES: { id: string; name: string; hint: string; prompt: string }[] = [
  { id: "cinematic", name: "Cinematic", hint: "Film stills, dramatic light", prompt: "cinematic film still, dramatic natural lighting, shallow depth of field, rich color grade, 35mm" },
  { id: "realistic", name: "Realistic / everyday", hint: "Modern real-life photos", prompt: "photorealistic modern everyday photo, natural light, contemporary setting, clean composition" },
  { id: "documentary", name: "History / documentary", hint: "Candlelight, weathered textures", prompt: "premium history documentary still, warm candlelight, weathered textures, dust motes, painterly realism" },
  { id: "cartoon", name: "Animated / cartoon", hint: "Flat illustrated explainer", prompt: "stylized flat 2D cartoon illustration, clean outlines, soft painterly colors, animated explainer look" },
  { id: "3d", name: "3D animated", hint: "Feature-animation look", prompt: "3D animated feature film still, soft global illumination, expressive stylized characters, Pixar-like render" },
  { id: "whiteboard", name: "Whiteboard", hint: "Hand-drawn sketches on white", prompt: "hand-drawn whiteboard sketch, black marker lines with light color fills, white background, explainer drawing" },
  { id: "moody", name: "Dark moody", hint: "Deep blacks, rim light", prompt: "dark moody cinematic still, deep blacks, single warm rim light, high contrast, late-night aesthetic" },
  { id: "luxury", name: "Finance / luxury", hint: "Black, gold and marble", prompt: "old-money luxury aesthetic, rich blacks with gold and amber highlights, marble surfaces, elegant still life" },
  { id: "space", name: "Space / sci-fi", hint: "Nebula blues and purples", prompt: "cosmic sci-fi scene, deep blues and purples, nebula lighting, epic scale, high detail" },
  { id: "minimal", name: "Minimal / clean", hint: "Soft neutrals, negative space", prompt: "minimalist editorial image, soft neutral palette, generous negative space, calm clean composition" },
];

export const FORMATS: { id: TopicFormat; name: string; hint: string; aspect: "16:9" | "9:16" }[] = [
  { id: "long", name: "Long-form video", hint: "16:9 · up to 60 min · scene by scene", aspect: "16:9" },
  { id: "short", name: "Short / Reel / TikTok", hint: "9:16 · up to 60 s · fast cuts", aspect: "9:16" },
  { id: "podcast", name: "Animated podcast", hint: "Two hosts, two voices, one studio", aspect: "16:9" },
  { id: "single", name: "Single scene", hint: "One striking subject, bold captions", aspect: "16:9" },
];

export const CAPTIONS: { id: CaptionStyle; name: string }[] = [
  { id: "none", name: "No captions" },
  { id: "clean", name: "Clean" },
  { id: "boxed", name: "Boxed" },
  { id: "yellow", name: "YouTube yellow" },
  { id: "pop", name: "Bold pop" },
  { id: "minimal", name: "Minimal" },
];

const WPS: Record<Pace, number> = { calm: 2.1, standard: 2.5, energetic: 2.9 }; // narration words per second

export function newTopicProject(p: Partial<TopicProject> = {}): TopicProject {
  return {
    id: uid("topic"),
    topic: "",
    format: "long",
    style: "cinematic",
    minutes: 1,
    sceneEvery: 8,
    pace: "standard",
    captions: "clean",
    engagement: { subscribe: false, like: false, comment: false },
    motion: "still",
    music: true,
    language: "en",
    voicePf: "",
    voiceId: "",
    voiceName: "",
    hosts: ["Ama", "Kofi"],
    createdAt: Date.now(),
    ...p,
  };
}

export const sceneCount = (p: Pick<TopicProject, "format" | "minutes" | "sceneEvery">) =>
  p.format === "single" ? 1 : Math.max(2, Math.round(((p.format === "short" ? Math.min(1, p.minutes) : p.minutes) * 60) / Math.max(3, p.sceneEvery)));

function json<T>(text: string | null): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as T;
  } catch {
    return null;
  }
}

/** Claude writes the whole video: script split into scenes, a visual for each, and the publish kit. */
export async function planTopic(p: TopicProject): Promise<{ plan: TopicPlan; mode: "live" | "local" }> {
  const n = sceneCount(p);
  const style = STYLES.find((s) => s.id === p.style) || STYLES[0];
  const seconds = p.format === "short" ? Math.min(60, p.minutes * 60) : p.minutes * 60;
  const words = Math.round(seconds * WPS[p.pace]);
  const asks = [p.engagement.subscribe && "a natural one-line nudge to subscribe near the end", p.engagement.like && "a genuine like reminder midway", p.engagement.comment && "a topic-specific question for the comments at the end"].filter(Boolean);
  const system = [
    "You are the showrunner of a faceless video channel. Write a complete, factual, engaging video and reply with JSON only.",
    `Format: ${FORMATS.find((f) => f.id === p.format)?.name}. ${p.format === "podcast" ? `Two hosts, ${p.hosts[0]} (speaker 0) and ${p.hosts[1]} (speaker 1), talk the topic through in a warm, natural back-and-forth; each scene is one host's turn.` : "One narrator."}`,
    `About ${words} spoken words in total across exactly ${n} scenes (${Math.round(seconds / n)} s each on average). Language: ${p.language}.`,
    "Open with a strong hook in the first scene. Keep facts accurate; where something is uncertain, say so in the narration rather than inventing it.",
    asks.length ? `Also include ${asks.join(", ")}.` : "",
    `Each scene's "visual" is a standalone image-generation prompt in this look: ${style.prompt}. Describe subject, setting, composition and light in one or two sentences. No text, captions or logos in images. ${p.format === "single" ? "Single-scene format: one striking central subject that suits the whole topic." : "Vary shots (wide, medium, close detail) so the video doesn't repeat."}`,
    'Reply: {"title": string (under 70 chars, curiosity-driven), "hook": string, "scenes": [{"narration": string, "speaker": 0|1, "visual": string}], "description": string (2 short paragraphs + 3 hashtags), "tags": string[] (10-15), "thumbnailPrompt": string (bold, high-contrast thumbnail image, one clear subject, leave space for text), "thumbnailText": string (2-4 punchy words), "musicPrompt": string (instrumental underscore: genre, mood, instruments, tempo)}',
  ]
    .filter(Boolean)
    .join("\n");
  const user = p.ownScript?.trim() ? `Topic: ${p.topic}\nUse this script word for word, split into the scenes:\n${p.ownScript}` : `Topic: ${p.topic}`;
  const got = json<Omit<TopicPlan, "scenes"> & { scenes: { narration: string; speaker?: number; visual: string }[] }>(await askClaude("Topic script", system, user, Math.min(16000, 1200 + n * 260)));
  if (got?.scenes?.length) {
    const per = seconds / got.scenes.length;
    return {
      mode: "live",
      plan: {
        title: got.title || p.topic,
        hook: got.hook || "",
        description: got.description || "",
        tags: Array.isArray(got.tags) ? got.tags.slice(0, 20) : [],
        thumbnailPrompt: got.thumbnailPrompt || `${style.prompt}, ${p.topic}, bold thumbnail`,
        thumbnailText: got.thumbnailText || "",
        musicPrompt: got.musicPrompt || "calm instrumental documentary underscore",
        scenes: got.scenes.map((s) => ({ id: uid("sc"), narration: s.narration || "", speaker: s.speaker === 1 ? 1 : 0, visual: s.visual || p.topic, seconds: Math.max(3, Math.round(per * 10) / 10), status: "idle" })),
      },
    };
  }
  return { mode: "local", plan: planLocal(p) };
}

/** Without Claude: the topic (or pasted script) split into evenly paced scenes. */
export function planLocal(p: TopicProject): TopicPlan {
  const n = sceneCount(p);
  const style = STYLES.find((s) => s.id === p.style) || STYLES[0];
  const seconds = p.format === "short" ? Math.min(60, p.minutes * 60) : p.minutes * 60;
  const sentences = (p.ownScript?.trim() || `${p.topic}. Here is what you need to know.`).split(/(?<=[.!?])\s+/).filter(Boolean);
  const per = Math.max(1, Math.ceil(sentences.length / n));
  const scenes: TopicScene[] = Array.from({ length: Math.min(n, Math.max(1, Math.ceil(sentences.length / per))) }, (_, i) => ({
    id: uid("sc"),
    narration: sentences.slice(i * per, (i + 1) * per).join(" "),
    speaker: (i % 2) as 0 | 1,
    visual: `${style.prompt}, ${p.topic}, scene ${i + 1}`,
    seconds: Math.round((seconds / n) * 10) / 10,
    status: "idle",
  }));
  return { title: p.topic, hook: scenes[0]?.narration || "", scenes, description: p.topic, tags: [], thumbnailPrompt: `${style.prompt}, ${p.topic}, bold thumbnail`, thumbnailText: p.topic.split(/\s+/).slice(0, 3).join(" "), musicPrompt: "calm instrumental documentary underscore" };
}

/** Claude rewrites one scene on request ("make it punchier", "show the market instead"). */
export async function rewriteScene(p: TopicProject, scene: TopicScene, ask: string): Promise<Pick<TopicScene, "narration" | "visual"> | null> {
  const style = STYLES.find((s) => s.id === p.style) || STYLES[0];
  const r = json<{ narration: string; visual: string }>(
    await askClaude("Scene rewrite", 
      `You edit one scene of a faceless video about "${p.topic}". Keep it about the same length and in ${p.language}. The visual is an image prompt in this look: ${style.prompt}. Reply JSON only: {"narration": string, "visual": string}`,
      `Scene narration: ${scene.narration}\nScene visual: ${scene.visual}\nChange requested: ${ask || "make it more vivid and engaging"}`,
      800,
    ),
  );
  return r?.narration ? r : null;
}

export interface TopicIdea {
  title: string;
  angle: string;
  hook: string;
  format: TopicFormat;
}
/** Topic ideas for a niche, written by Claude (suggestions, not live channel statistics). */
export async function topicIdeas(niche: string, format: TopicFormat): Promise<TopicIdea[]> {
  const r = json<{ ideas: TopicIdea[] }>(
    await askClaude("Topic ideas", 
      'You suggest video topics for a faceless channel. Favour evergreen curiosity, clear payoffs and strong first lines. Do not claim view counts or statistics. Reply JSON only: {"ideas": [{"title": string, "angle": string, "hook": string, "format": "long"|"short"|"podcast"|"single"}]} with 10 ideas.',
      `Niche: ${niche || "anything interesting"}\nPreferred format: ${format}`,
      1800,
    ),
  );
  return r?.ideas?.length ? r.ideas.slice(0, 12) : [];
}

/* ------------------------------------------------------------------ */
/* Prompt Builder: polished prompts for the tools you use              */
/* ------------------------------------------------------------------ */

export const PROMPT_TOOLS: { id: string; name: string; hint: string; tasks: string[] }[] = [
  { id: "flow", name: "Google Flow / Veo", hint: "Shots, characters, scenes", tasks: ["Create a recurring character", "Faceless YouTube video scenes", "Make an AI movie shot list", "Instagram reel (8 s clips)", "UGC-style talking ad", "Whiteboard story boards"] },
  { id: "seedance", name: "Seedance 2.5", hint: "Up to 30 s, multi-shot", tasks: ["30-second multi-shot scene", "Product hero shot", "Dialogue scene with lip-sync", "Action sequence"] },
  { id: "kling", name: "Kling 3 / O3", hint: "Motion and camera moves", tasks: ["Animate a still image", "Camera-move shot", "Character performance"] },
  { id: "pixverse", name: "PixVerse V6 / C1", hint: "Fast social clips", tasks: ["Viral social clip", "Effect / transformation", "Short story beat"] },
  { id: "image", name: "Image models", hint: "Nano Banana, GPT Image, Seedream", tasks: ["Character sheet (4 panels)", "YouTube thumbnail", "Product photo", "Background plate", "Poster / key art", "Images for social posts"] },
  { id: "music", name: "Music (ElevenLabs, MiniMax)", hint: "Songs and underscores", tasks: ["Instrumental underscore", "Full song with lyrics", "Intro sting / jingle"] },
  { id: "claude", name: "Claude / ChatGPT", hint: "Scripts, research, planning", tasks: ["Video script", "Research brief with sources to check", "Content calendar", "Channel strategy"] },
];

/** Claude turns a rough idea into a prompt written for the chosen tool and task. */
export async function buildPrompt(toolId: string, task: string, brief: string, extras: string): Promise<{ prompt: string; notes: string; mode: "live" | "local" }> {
  const tool = PROMPT_TOOLS.find((t) => t.id === toolId) || PROMPT_TOOLS[0];
  const r = json<{ prompt: string; notes: string }>(
    await askClaude("Prompt Builder", 
      `You are an expert prompt writer for ${tool.name}. Write one ready-to-paste prompt for the task "${task}" that gets a great result first time: concrete subject, setting, composition, lighting, camera and motion where relevant, style, and what to avoid. Use the structure and wording that tool responds to best. If the task needs several parts (a shot list, character panels, lyrics), include them all in order. Reply JSON only: {"prompt": string, "notes": string (one or two tips on settings for this tool)}`,
      `Idea: ${brief}\n${extras ? `Details: ${extras}` : ""}`,
      2500,
    ),
  );
  if (r?.prompt) return { ...r, mode: "live" };
  return { prompt: `${task}: ${brief}${extras ? `. ${extras}` : ""}. High detail, consistent style, clear composition, natural lighting.`, notes: "Claude isn't connected, so this is a simple template. Start the local bridge for a full prompt.", mode: "local" };
}
