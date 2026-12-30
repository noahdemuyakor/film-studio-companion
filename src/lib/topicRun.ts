"use client";
/**
 * The Topic-to-Video render pipeline without any page: plan -> scene images -> (animate) -> voice -> music
 * -> thumbnail -> MP4 export through the local bridge. Autopilot uses it; it reads and writes the project in the store.
 */
import { modelById, useStudio } from "./store";
import { produceShot } from "./router";
import { bridgeHeaders, routeLocal } from "./bridge";
import { audioPlatforms, audioSeconds, makeMusic, makeVoice, quoteMusic, quoteVoice, refreshBalance } from "./audio";
import { FORMATS, STYLES, planTopic, sceneCount, type TopicProject, type TopicScene } from "./topic";

type Line = (l: string) => void;
const get = (id: string) => useStudio.getState().topicProjects.find((p) => p.id === id);
const save = (id: string, x: Partial<TopicProject>) => useStudio.getState().update("topicProjects", (v) => v.map((p) => (p.id === id ? { ...p, ...x } : p)));
const saveScene = (id: string, sid: string, x: Partial<TopicScene>) =>
  useStudio.getState().update("topicProjects", (v) => v.map((p) => (p.id === id && p.plan ? { ...p, plan: { ...p.plan, scenes: p.plan.scenes.map((s) => (s.id === sid ? { ...s, ...x } : s)) } } : p)));

export const sceneLength = (s: TopicScene) => (s.voiceSeconds ? Math.max(1.5, s.voiceSeconds + 0.35) : s.seconds);

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}

function captionChunks(text: string, start: number, dur: number) {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const chunks = Array.from({ length: Math.ceil(words.length / 7) }, (_, i) => words.slice(i * 7, (i + 1) * 7).join(" "));
  const each = dur / Math.max(1, chunks.length);
  return chunks.map((t, i) => ({ start: start + i * each, end: start + (i + 1) * each - 0.05, text: t }));
}

/** Rough cost of one video made from these settings, before anything is spent. */
export function estimateTopicCost(p: TopicProject): number {
  const st = useStudio.getState();
  const n = p.plan?.scenes.length || sceneCount(p);
  const img = modelById(st.models, p.imageModelId || st.imageModelId);
  const vid = modelById(st.models, p.videoModelId || st.modelId);
  const mode = st.routeMode === "lock" ? "lock" : "cheapest";
  const imgCost = routeLocal(img, mode, st.lockPlatform, st.platforms, 0, p.imgRes || "1K").cost;
  const vidCost = p.motion === "animated" ? routeLocal(vid, mode, st.lockPlatform, st.platforms, p.sceneEvery, "720p").cost : 0;
  const chars = (p.format === "short" ? Math.min(60, p.minutes * 60) : p.minutes * 60) * 2.5 * 6; // ~words/s × chars/word
  const pf = audioPlatforms(st.platforms).find((x) => x.id === p.voicePf);
  const voice = pf ? (pf.adapter === "vids" || pf.id === "aistudio" ? 0 : (pf.adapter || "") === "pixverse" ? Math.ceil(chars / 50) : Math.ceil(chars / 11)) : 0;
  return Math.round(n * imgCost + n * vidCost + voice + (p.music ? 40 : 0) + imgCost);
}

/** Make a whole video for a project. Throws on a hard failure; per-scene problems are recorded on the scene. */
export async function runTopicProject(id: string, onLine: Line = () => {}, stop: () => boolean = () => false): Promise<string> {
  const st = useStudio.getState();
  if (!st.liveRenders) throw new Error("Live mode is off: switch Live on so renders are real.");
  let p = get(id);
  if (!p) throw new Error("Project not found");
  const fmt = FORMATS.find((f) => f.id === p!.format) || FORMATS[0];
  const style = STYLES.find((s) => s.id === p!.style) || STYLES[0];
  if (!p.plan) {
    onLine(`Writing the script for "${p.topic}"…`);
    const { plan } = await planTopic(p);
    save(id, { plan });
    p = get(id)!;
  }
  const imageModel = modelById(st.models, p.imageModelId || st.imageModelId);
  const videoModel = modelById(st.models, p.videoModelId || st.modelId);
  const cast = p.castId ? st.cast.filter((c) => c.id === p!.castId) : [];
  const settings = { ...st.settings, aspect: fmt.aspect, resolution: p.imgRes || "1K", duration: p.sceneEvery };
  const scenes = () => get(id)?.plan?.scenes || [];

  onLine("Rendering scene images…");
  await pool(scenes().filter((s) => !s.imageUrl), 3, async (s) => {
    if (stop()) return;
    saveScene(id, s.id, { status: "working", error: undefined });
    const r = await produceShot({ title: `Scene: ${s.narration.slice(0, 40)}`, prompt: `${s.visual}. ${style.prompt}`, model: imageModel, settings, cast, refs: [], routeMode: st.routeMode, lockId: st.lockPlatform, fast: true, onLine });
    if (r.status === "error" || !r.resultUrl) return saveScene(id, s.id, { status: "error", error: r.error || "No image came back" });
    saveScene(id, s.id, { status: "done", imageUrl: r.resultUrl, imageNative: r.platformId && r.nativeId ? { platformId: r.platformId, id: r.nativeId } : undefined });
  });

  if (p.motion === "animated") {
    onLine("Animating scenes…");
    await pool(scenes().filter((s) => s.imageUrl && !s.videoUrl), 2, async (s) => {
      if (stop()) return;
      const r = await produceShot({ title: `Motion: ${s.narration.slice(0, 40)}`, prompt: `${s.visual}. Gentle natural motion, subtle camera movement.`, model: videoModel, settings: { ...settings, resolution: "720p", duration: Math.max(3, Math.round(s.seconds)) }, cast: [], refs: [], routeMode: st.routeMode, lockId: st.lockPlatform, fast: true, media: [{ role: "first", url: s.imageUrl, native: s.imageNative }], onLine });
      if (r.resultUrl) saveScene(id, s.id, { videoUrl: r.resultUrl });
    });
  }

  const vpf = audioPlatforms(useStudio.getState().platforms).find((x) => x.id === p!.voicePf) || audioPlatforms(useStudio.getState().platforms)[0];
  if (vpf && p.voiceId) {
    onLine("Recording the voiceover…");
    await pool(scenes().filter((s) => !s.voiceUrl && s.narration.trim()), 3, async (s) => {
      if (stop()) return;
      const cur = get(id)!;
      const voiceId = s.speaker === 1 && cur.voice2Id ? cur.voice2Id : cur.voiceId;
      const voiceName = s.speaker === 1 && cur.voice2Id ? cur.voice2Name : cur.voiceName;
      try {
        const q = (await quoteVoice(vpf, [{ text: s.narration, voiceId }])) ?? 30;
        const r = await makeVoice(vpf, [{ text: s.narration, voiceId, voiceName }], Math.ceil(q * 1.5) + 2, onLine);
        saveScene(id, s.id, { voiceUrl: r.url, voiceSeconds: r.seconds || (await audioSeconds(r.url)) });
      } catch (e) {
        saveScene(id, s.id, { error: e instanceof Error ? e.message : String(e) });
      }
    });
    if (p.music && !get(id)?.musicUrl && !stop()) {
      onLine("Making the music…");
      try {
        const q = (await quoteMusic(vpf)) ?? 40;
        const r = await makeMusic(vpf, get(id)!.plan!.musicPrompt, Math.ceil(q * 1.5), onLine);
        save(id, { musicUrl: r.url });
      } catch (e) {
        onLine(`Music skipped: ${e instanceof Error ? e.message : e}`);
      }
    }
    await refreshBalance(vpf);
  }

  if (!get(id)?.thumbnailUrl && p.thumbStyle !== "none" && !stop()) {
    onLine("Making the thumbnail…");
    const r = await produceShot({ title: "Thumbnail", prompt: `${get(id)!.plan!.thumbnailPrompt}. YouTube thumbnail, bold, high contrast, one clear subject, empty space for title text, no text in image.`, model: imageModel, settings, cast, refs: [], routeMode: st.routeMode, lockId: st.lockPlatform, fast: true, onLine });
    if (r.resultUrl) save(id, { thumbnailUrl: r.resultUrl });
  }
  if (stop()) throw new Error("Stopped");
  return exportTopicProject(id, onLine);
}

/** Stitch the project's scenes, voice, music and captions into an MP4 on this computer. Returns its URL. */
export async function exportTopicProject(id: string, onLine: Line = () => {}): Promise<string> {
  const st = useStudio.getState();
  const p = get(id);
  if (!p?.plan) throw new Error("No script yet");
  const fmt = FORMATS.find((f) => f.id === p.format) || FORMATS[0];
  let t = 0;
  const clips: { url: string; duration: number }[] = [];
  const audio: { url: string; start: number; loop?: boolean; gain?: number }[] = [];
  const subtitles: { start: number; end: number; text: string }[] = [];
  for (const s of p.plan.scenes) {
    const d = sceneLength(s);
    const url = s.videoUrl || s.imageUrl;
    if (!url) continue;
    clips.push({ url, duration: d });
    if (s.voiceUrl) audio.push({ url: s.voiceUrl, start: t + 0.15 });
    subtitles.push(...captionChunks(s.narration, t + 0.15, d - 0.2));
    t += d;
  }
  if (!clips.length) throw new Error("No scene images were rendered");
  if (p.musicUrl) audio.push({ url: p.musicUrl, start: 0, loop: true, gain: 0.18 });
  onLine(`Assembling ${Math.round(t)} s of video…`);
  const res = await fetch(`${st.bridgeUrl}/export`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(await bridgeHeaders()) },
    body: JSON.stringify({ name: p.plan.title, aspect: fmt.aspect, clips, audio, subtitles, captionStyle: p.captions }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `Bridge ${res.status}`);
  const url = `${st.bridgeUrl}/files/${j.file}`;
  save(id, { exportUrl: url });
  return url;
}
