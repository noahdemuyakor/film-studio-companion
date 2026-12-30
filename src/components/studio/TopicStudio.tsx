"use client";
import { hoverPlay } from "@/lib/play";
import NextLink from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useStudio, modelById, usableModels } from "@/lib/store";
import { produceShot } from "@/lib/router";
import { bridgeHeaders } from "@/lib/bridge";
import { ACCENT_OPTIONS, hasAccents, audioPlatforms, audioSeconds, listVoices, makeMusic, makeVoice, quoteMusic, quoteVoice, refreshBalance, type Voice } from "@/lib/audio";
import { CAPTIONS, FORMATS, STYLES, newTopicProject, planTopic, rewriteScene, sceneCount, topicIdeas, type TopicIdea, type TopicProject, type TopicScene } from "@/lib/topic";
import type { Clip, ModelDef } from "@/lib/types";
import { uid } from "@/lib/util";
import { Select } from "../ui";
import { LiveToggle, PayWith, usePrice } from "./shared";
import { useHydrated } from "../Hydrate";
import { ResizeHandle, usePanelSize } from "../Resize";

const card = "rounded-12 bg-w5 p-3 flex flex-col gap-2";
const lab = "text-12 font-semibold text-w60";
const pill = (on: boolean) => `h-8 px-3 rounded-8 text-12 font-semibold ${on ? "bg-white text-dark" : "bg-w5 hover:bg-w10"}`;

/** run fn over items, `n` at a time, in order of starting */
async function pool<T>(items: T[], n: number, fn: (t: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  }));
}

/** caption chunks of ~7 words spread over a scene's length */
function captionChunks(text: string, start: number, dur: number) {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return [];
  const size = 7;
  const chunks = Array.from({ length: Math.ceil(words.length / size) }, (_, i) => words.slice(i * size, (i + 1) * size).join(" "));
  const each = dur / chunks.length;
  return chunks.map((t, i) => ({ start: start + i * each, end: start + (i + 1) * each - 0.05, text: t }));
}

const sceneLength = (s: TopicScene) => (s.voiceSeconds ? Math.max(1.5, s.voiceSeconds + 0.35) : s.seconds);

export default function TopicStudio() {
  const hydrated = useHydrated();
  const st = useStudio();
  const [leftW, setLeftW] = usePanelSize("topic-left", 380, 300, 620);
  const p = st.topicProjects.find((x) => x.id === st.activeTopic) || null;
  const [draft, setDraft] = useState<TopicProject>(() => newTopicProject());
  const proj = p || draft;
  const patch = (x: Partial<TopicProject>) => {
    if (!p) return setDraft({ ...draft, ...x });
    st.update("topicProjects", (v) => v.map((q) => (q.id === p.id ? { ...q, ...x } : q)));
  };
  const patchScene = (id: string, x: Partial<TopicScene>) => {
    const cur = useStudio.getState().topicProjects.find((q) => q.id === proj.id);
    if (!cur?.plan) return;
    useStudio.getState().update("topicProjects", (v) => v.map((q) => (q.id === cur.id && q.plan ? { ...q, plan: { ...q.plan, scenes: q.plan.scenes.map((s) => (s.id === id ? { ...s, ...x } : s)) } } : q)));
  };
  const live = () => useStudio.getState().topicProjects.find((q) => q.id === proj.id) || proj;

  const [busy, setBusy] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const say = (l: string) => setLog((v) => [l, ...v].slice(0, 60));
  const stop = useRef(false);

  const imageModels = usableModels(st.models, st.platforms, "image");
  const videoModels = usableModels(st.models, st.platforms, "video");
  const [imageModelId, setImageModelId] = useState(st.imageModelId);
  const [videoModelId, setVideoModelId] = useState(st.modelId);
  const [imgRes, setImgRes] = useState("1K");
  const imageModel = modelById(st.models, imageModelId);
  const videoModel = modelById(st.models, videoModelId);
  const fmt = FORMATS.find((f) => f.id === proj.format) || FORMATS[0];
  const n = proj.plan?.scenes.length || sceneCount(proj);

  /* ---- voices ---- */
  const aPfs = audioPlatforms(st.platforms);
  const voicePf = aPfs.find((x) => x.id === proj.voicePf) || aPfs[0];
  const [voices, setVoices] = useState<Voice[]>([]);
  const [vErr, setVErr] = useState("");
  const [gender, setGender] = useState("");
  const [accent, setAccent] = useState("");
  useEffect(() => {
    if (!voicePf) return;
    let ok = true;
    setVErr("");
    listVoices(voicePf, { language: proj.language, gender: gender || undefined, accent })
      .then((v) => {
        if (!ok) return;
        setVoices(v);
        if (!proj.voiceId || proj.voicePf !== voicePf.id) patch({ voicePf: voicePf.id, voiceId: v[0]?.id || "", voiceName: v[0]?.name || "", voice2Id: v[1]?.id, voice2Name: v[1]?.name });
      })
      .catch((e) => ok && setVErr(e instanceof Error ? e.message : String(e)));
    return () => {
      ok = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voicePf?.id, voicePf?.account, proj.language, gender, accent]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const play = (url?: string) => {
    audioRef.current?.pause();
    if (!url) return;
    audioRef.current = new Audio(url);
    audioRef.current.play().catch(() => {});
  };

  /* ---- prices ---- */
  const imgPrice = usePrice(imageModel, 0, imgRes);
  const vidPrice = usePrice(videoModel, proj.sceneEvery, "720p");
  const [voiceQ, setVoiceQ] = useState<number | null>(null);
  const [musicQ, setMusicQ] = useState<number | null>(null);
  useEffect(() => {
    if (!voicePf || !proj.plan) return;
    const lines = proj.plan.scenes.map((s) => ({ text: s.narration, voiceId: s.speaker === 1 && proj.voice2Id ? proj.voice2Id : proj.voiceId }));
    const t = setTimeout(() => {
      quoteVoice(voicePf, lines).then(setVoiceQ);
      if (proj.music) quoteMusic(voicePf).then(setMusicQ);
    }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voicePf?.id, proj.plan?.scenes.map((s) => s.narration).join("|"), proj.voiceId, proj.voice2Id, proj.music]);
  const todo = proj.plan?.scenes || [];
  const costImages = todo.filter((s) => !s.imageUrl).length * imgPrice;
  const costVideos = proj.motion === "animated" ? todo.filter((s) => !s.videoUrl).length * vidPrice : 0;
  const costVoice = todo.some((s) => !s.voiceUrl) ? voiceQ ?? 0 : 0;
  const costMusic = proj.music && !proj.musicUrl ? musicQ ?? 0 : 0;
  const costThumb = proj.thumbnailUrl ? 0 : imgPrice;
  const total = costImages + costVideos + costVoice + costMusic + costThumb;

  /* ---- ideas ---- */
  const [ideasOpen, setIdeasOpen] = useState(false);
  const [niche, setNiche] = useState("");
  const [ideas, setIdeas] = useState<TopicIdea[]>([]);

  /* ---- actions ---- */
  const writeScript = async () => {
    if (!proj.topic.trim()) return say("Type a topic first.");
    setBusy("Claude is writing the script and scenes…");
    const got = await planTopic(proj).catch((e: Error) => (say(e.message), null));
    if (!got) return setBusy("");
    const { plan } = got;
    const saved: TopicProject = { ...proj, plan, thumbnailUrl: undefined, musicUrl: undefined, exportUrl: undefined };
    if (p) st.update("topicProjects", (v) => v.map((q) => (q.id === p.id ? saved : q)));
    else st.set({ topicProjects: [saved, ...st.topicProjects], activeTopic: saved.id });
    say(`Claude wrote ${plan.scenes.length} scenes.`);
    setBusy("");
  };

  const settingsFor = (kind: "image" | "video") => ({ ...st.settings, aspect: fmt.aspect, resolution: kind === "image" ? imgRes : "720p", duration: proj.sceneEvery });
  const cast = proj.castId ? st.cast.filter((c) => c.id === proj.castId) : [];

  const makeImage = async (s: TopicScene, model: ModelDef = imageModel) => {
    const style = STYLES.find((x) => x.id === proj.style) || STYLES[0];
    patchScene(s.id, { status: "working", error: undefined });
    const r = await produceShot({ title: `Scene: ${s.narration.slice(0, 40)}`, prompt: `${s.visual}. ${style.prompt}`, model, settings: settingsFor("image"), cast, refs: [], routeMode: st.routeMode, lockId: st.lockPlatform, fast: true, onLine: say });
    if (r.status === "error") return patchScene(s.id, { status: "error", error: r.error });
    if (r.simulated || !r.resultUrl) return patchScene(s.id, { status: "done", error: "Preview mode: placeholder only (switch Live on to render)" });
    patchScene(s.id, { status: "done", imageUrl: r.resultUrl, imageNative: r.platformId && r.nativeId ? { platformId: r.platformId, id: r.nativeId } : undefined, videoUrl: undefined });
  };

  const animate = async (s: TopicScene) => {
    if (!s.imageUrl) return;
    patchScene(s.id, { status: "working" });
    const r = await produceShot({
      title: `Motion: ${s.narration.slice(0, 40)}`,
      prompt: `${s.visual}. Gentle natural motion, subtle camera movement.`,
      model: videoModel,
      settings: { ...settingsFor("video"), duration: Math.max(3, Math.round(s.voiceSeconds || s.seconds)) },
      cast: [],
      refs: [],
      routeMode: st.routeMode,
      lockId: st.lockPlatform,
      fast: true,
      media: [{ role: "first", url: s.imageUrl, native: s.imageNative }],
      onLine: say,
    });
    if (r.status === "error" || !r.resultUrl) return patchScene(s.id, { status: "error", error: r.error || "No video came back" });
    patchScene(s.id, { status: "done", videoUrl: r.resultUrl });
  };

  const speak = async (s: TopicScene) => {
    if (!voicePf) throw new Error("Connect Flick or PixVerse in Settings to make voiceovers.");
    const cur = live();
    const voiceId = s.speaker === 1 && cur.voice2Id ? cur.voice2Id : cur.voiceId;
    const voiceName = s.speaker === 1 && cur.voice2Id ? cur.voice2Name : cur.voiceName;
    if (!voiceId) throw new Error("Pick a voice first.");
    const q = (await quoteVoice(voicePf, [{ text: s.narration, voiceId }])) ?? 30;
    const r = await makeVoice(voicePf, [{ text: s.narration, voiceId, voiceName }], Math.ceil(q * 1.5) + 2, say);
    const secs = r.seconds || (await audioSeconds(r.url));
    patchScene(s.id, { voiceUrl: r.url, voiceSeconds: secs });
  };

  const makeAll = async () => {
    const cur = live();
    if (!cur.plan) return;
    if (!st.liveRenders) say("Preview mode: scenes get placeholders and no voice or music is made. Switch Live on to spend credits and render for real.");
    stop.current = false;
    const sc = () => live().plan?.scenes || [];
    setBusy(`Rendering scene images (${sc().filter((s) => !s.imageUrl).length})…`);
    await pool(sc().filter((s) => !s.imageUrl), 3, async (s) => {
      if (stop.current) return;
      await makeImage(s);
    });
    if (st.liveRenders && cur.motion === "animated" && !stop.current) {
      setBusy("Animating scenes…");
      await pool(sc().filter((s) => s.imageUrl && !s.videoUrl), 2, async (s) => {
        if (!stop.current) await animate(s);
      });
    }
    if (st.liveRenders && voicePf && !stop.current) {
      setBusy("Recording the voiceover…");
      await pool(sc().filter((s) => !s.voiceUrl && s.narration.trim()), 3, async (s) => {
        if (stop.current) return;
        try {
          await speak(s);
        } catch (e) {
          patchScene(s.id, { error: e instanceof Error ? e.message : String(e) });
        }
      });
    }
    if (st.liveRenders && voicePf && cur.music && !live().musicUrl && !stop.current) {
      setBusy("Making the music…");
      try {
        const r = await makeMusic(voicePf, cur.plan.musicPrompt, Math.ceil((musicQ ?? 40) * 1.5), say);
        patch({ musicUrl: r.url });
      } catch (e) {
        say(`Music: ${e instanceof Error ? e.message : e}`);
      }
    }
    if (st.liveRenders && !live().thumbnailUrl && !stop.current) await makeThumb();
    if (voicePf) await refreshBalance(voicePf);
    setBusy("");
    say("Done. Check the scenes, then export the MP4.");
  };

  const makeThumb = async () => {
    const cur = live();
    if (!cur.plan) return;
    setBusy("Making the thumbnail…");
    const r = await produceShot({ title: "Thumbnail", prompt: `${cur.plan.thumbnailPrompt}. YouTube thumbnail, bold, high contrast, one clear subject, empty space for title text, no text in image.`, model: imageModel, settings: { ...settingsFor("image"), aspect: fmt.aspect }, cast, refs: [], routeMode: st.routeMode, lockId: st.lockPlatform, fast: true, onLine: say });
    if (r.resultUrl && !r.simulated) patch({ thumbnailUrl: r.resultUrl });
    else if (r.error) say(`Thumbnail: ${r.error}`);
    setBusy("");
  };

  const edit = () => {
    const cur = live();
    const scenes = cur.plan?.scenes || [];
    let t = 0;
    const clips: { url: string; duration: number }[] = [];
    const audio: { url: string; start: number; loop?: boolean; gain?: number }[] = [];
    const subtitles: { start: number; end: number; text: string }[] = [];
    for (const s of scenes) {
      const d = sceneLength(s);
      const url = s.videoUrl || s.imageUrl;
      if (!url) continue;
      clips.push({ url, duration: d });
      if (s.voiceUrl) audio.push({ url: s.voiceUrl, start: t + 0.15 });
      subtitles.push(...captionChunks(s.narration, t + 0.15, d - 0.2));
      t += d;
    }
    if (cur.musicUrl) audio.push({ url: cur.musicUrl, start: 0, loop: true, gain: 0.18 });
    return { clips, audio, subtitles, total: t };
  };

  const exportMp4 = async () => {
    const e = edit();
    if (!e.clips.length) return say("Render the scene images first.");
    setBusy(`Assembling ${Math.round(e.total)} s of video with ffmpeg on this computer…`);
    try {
      const res = await fetch(`${st.bridgeUrl}/export`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(await bridgeHeaders()) },
        body: JSON.stringify({ name: live().plan?.title || proj.topic, aspect: fmt.aspect, clips: e.clips, audio: e.audio, subtitles: e.subtitles, captionStyle: proj.captions }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Bridge ${res.status}`);
      patch({ exportUrl: `${st.bridgeUrl}/files/${j.file}` });
      say(`Exported ${j.seconds} s MP4.`);
    } catch (err) {
      say(`Export failed: ${err instanceof Error ? err.message : err}. Is the local bridge running (start-bridge.ps1)?`);
    }
    setBusy("");
  };

  const toTimeline = () => {
    const cur = live();
    const scenes = cur.plan?.scenes || [];
    let t = 0;
    const clips: Clip[] = [];
    scenes.forEach((s, i) => {
      const d = sceneLength(s);
      const url = s.videoUrl || s.imageUrl;
      if (url) clips.push({ id: uid("clip"), track: "video", start: t, duration: d, label: `Scene ${i + 1}`, seed: i * 7, transition: "cut", url, subtitle: s.narration });
      if (s.voiceUrl) clips.push({ id: uid("clip"), track: "dialogue", start: t + 0.15, duration: Math.max(0.5, d - 0.2), label: `${cur.format === "podcast" ? cur.hosts[s.speaker || 0].toUpperCase() + ": " : ""}${s.narration.slice(0, 40)}`, seed: i, transition: "cut", url: s.voiceUrl, subtitle: s.narration });
      t += d;
    });
    if (cur.musicUrl) clips.push({ id: uid("clip"), track: "music", start: 0, duration: t, label: "Music", seed: 3, transition: "fade", url: cur.musicUrl });
    st.set({ clips, timelineOpen: true });
    say("Sent to the timeline (Short Drama → Timeline).");
  };

  const scenesTotal = useMemo(() => (proj.plan?.scenes || []).reduce((a, s) => a + sceneLength(s), 0), [proj.plan]);
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => say("Copied."));

  if (!hydrated) return <div className="p-10 text-w40">Loading…</div>;

  /* ------------------------------ left panel ------------------------------ */
  const left = (
    <div className="thin-scroll h-full overflow-y-auto rounded-16 bg-[#262d32] border border-w5 p-3 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <h1 className="font-display font-bold uppercase text-20">Topic to Video</h1>
        <button onClick={() => (st.set({ activeTopic: "" }), setDraft(newTopicProject()))} className="ml-auto h-7 px-2 rounded-6 bg-w5 text-12 font-semibold">
          + New
        </button>
      </div>
      {st.topicProjects.length > 0 && (
        <Select label="Your videos" value={st.activeTopic} onChange={(v) => st.set({ activeTopic: v })} options={[{ id: "", label: "New video…" }, ...st.topicProjects.map((q) => ({ id: q.id, label: q.plan?.title || q.topic || "Untitled" }))]} className="text-12" />
      )}

      <section className={card}>
        <p className={lab}>1 · Format</p>
        <div className="grid grid-cols-2 gap-1.5">
          {FORMATS.map((f) => (
            <button key={f.id} onClick={() => patch({ format: f.id, minutes: f.id === "short" ? Math.min(proj.minutes, 1) : proj.minutes })} className={`text-left rounded-8 p-2 ${proj.format === f.id ? "bg-white text-dark" : "bg-w5 hover:bg-w10"}`}>
              <span className="block text-12 font-bold">{f.name}</span>
              <span className={`block text-[11px] ${proj.format === f.id ? "text-dark/60" : "text-w50"}`}>{f.hint}</span>
            </button>
          ))}
        </div>
      </section>

      <section className={card}>
        <div className="flex items-center">
          <p className={lab}>2 · Topic</p>
          <button onClick={() => setIdeasOpen(!ideasOpen)} className="ml-auto text-12 text-lime">
            {ideasOpen ? "Hide ideas" : "Need ideas?"}
          </button>
        </div>
        <textarea aria-label="Topic" value={proj.topic} maxLength={300} onChange={(e) => patch({ topic: e.target.value })} placeholder="e.g. Why the Ashanti kingdom grew rich from gold" className="h-16 rounded-8 bg-black/20 p-2 text-13 outline-none resize-y" />
        {ideasOpen && (
          <div className="rounded-8 bg-black/20 p-2 flex flex-col gap-1.5">
            <div className="flex gap-1.5">
              <input value={niche} onChange={(e) => setNiche(e.target.value)} placeholder="Your niche, e.g. African history" className="flex-1 h-8 rounded-6 bg-w5 px-2 text-12 outline-none" />
              <button
                disabled={!!busy}
                onClick={async () => {
                  setBusy("Claude is finding topics…");
                  setIdeas(await topicIdeas(niche, proj.format));
                  setBusy("");
                }}
                className="h-8 px-3 rounded-6 bg-lime text-dark text-12 font-semibold disabled:opacity-50"
              >
                Ideas
              </button>
            </div>
            {ideas.map((it, i) => (
              <button key={i} onClick={() => patch({ topic: it.title })} className="text-left rounded-6 p-2 bg-w5 hover:bg-w10">
                <span className="block text-12 font-semibold">{it.title}</span>
                <span className="block text-[11px] text-w50">{it.angle}</span>
              </button>
            ))}
            <p className="text-[10px] text-w40">Claude's suggestions, not live view counts.</p>
          </div>
        )}
        <details className="text-12">
          <summary className="cursor-pointer text-w60">Paste my own script instead</summary>
          <textarea aria-label="Own script" value={proj.ownScript || ""} onChange={(e) => patch({ ownScript: e.target.value })} placeholder="Your script, word for word. Claude splits it into scenes and writes a visual for each." className="mt-1.5 w-full h-28 rounded-8 bg-black/20 p-2 text-12 outline-none resize-y" />
        </details>
      </section>

      <section className={card}>
        <p className={lab}>3 · Visual style</p>
        <div className="grid grid-cols-2 gap-1.5">
          {STYLES.map((s) => (
            <button key={s.id} title={s.prompt} onClick={() => patch({ style: s.id })} className={`text-left rounded-8 p-2 ${proj.style === s.id ? "bg-white text-dark" : "bg-w5 hover:bg-w10"}`}>
              <span className="block text-12 font-bold">{s.name}</span>
              <span className={`block text-[11px] ${proj.style === s.id ? "text-dark/60" : "text-w50"}`}>{s.hint}</span>
            </button>
          ))}
        </div>
        {st.cast.length > 0 && (
          <label className="flex items-center gap-2 text-12">
            <span className="text-w60 w-28">Recurring character</span>
            <Select label="Recurring character" value={proj.castId || ""} onChange={(v) => patch({ castId: v || undefined })} options={[{ id: "", label: "None" }, ...st.cast.map((c) => ({ id: c.id, label: c.name }))]} className="text-12" />
          </label>
        )}
      </section>

      <section className={card}>
        <p className={lab}>4 · Length and pace</p>
        <label className="flex items-center gap-2 text-12">
          <span className="w-20 text-w60">Length</span>
          <input type="range" min={proj.format === "short" ? 0.25 : 0.5} max={proj.format === "short" ? 1 : 60} step={proj.format === "short" ? 0.25 : 0.5} value={proj.minutes} onChange={(e) => patch({ minutes: Number(e.target.value) })} className="flex-1 accent-[#8db600]" />
          <span className="w-16 text-right tabular-nums">{proj.minutes < 1 ? `${Math.round(proj.minutes * 60)} s` : `${proj.minutes} min`}</span>
        </label>
        {proj.format !== "single" && (
          <label className="flex items-center gap-2 text-12">
            <span className="w-20 text-w60">New scene</span>
            <input type="range" min={3} max={15} value={proj.sceneEvery} onChange={(e) => patch({ sceneEvery: Number(e.target.value) })} className="flex-1 accent-[#8db600]" />
            <span className="w-16 text-right tabular-nums">every {proj.sceneEvery} s</span>
          </label>
        )}
        <p className="text-[11px] text-w50">{sceneCount(proj)} scenes</p>
        <div className="flex gap-1.5">
          {(["calm", "standard", "energetic"] as const).map((x) => (
            <button key={x} onClick={() => patch({ pace: x })} className={pill(proj.pace === x)}>
              {x[0].toUpperCase() + x.slice(1)}
            </button>
          ))}
        </div>
      </section>

      <section className={card}>
        <p className={lab}>5 · Voice</p>
        {aPfs.length === 0 ? (
          <p className="text-12 text-w50">
            Connect Flick or PixVerse in <NextLink href="/settings/#platforms" className="text-lime underline">Settings</NextLink> for real voiceovers and music.
          </p>
        ) : (
          <>
            <div className="flex gap-1.5 flex-wrap">
              {aPfs.map((x) => (
                <button key={x.id} onClick={() => patch({ voicePf: x.id, voiceId: "" })} className={pill(voicePf?.id === x.id)}>
                  {x.name}
                </button>
              ))}
              <Select label="Voice gender" value={gender} onChange={setGender} options={[{ id: "", label: "Any" }, { id: "female", label: "Female" }, { id: "male", label: "Male" }]} className="text-12 w-auto" />
              {hasAccents(voicePf) && <Select label="Voice accent" value={accent} onChange={setAccent} options={ACCENT_OPTIONS} className="text-12 w-auto" />}
            </div>
            {vErr && <p className="text-[11px] text-[#ff5c9a]">{vErr}</p>}
            {[0, 1].slice(0, proj.format === "podcast" ? 2 : 1).map((k) => (
              <div key={k} className="flex items-center gap-1.5">
                {proj.format === "podcast" && <input aria-label={`Host ${k + 1} name`} value={proj.hosts[k]} onChange={(e) => patch({ hosts: (k === 0 ? [e.target.value, proj.hosts[1]] : [proj.hosts[0], e.target.value]) as [string, string] })} className="w-20 h-8 rounded-6 bg-black/20 px-2 text-12 outline-none" />}
                <Select
                  label={k === 0 ? "Narration voice" : "Second host voice"}
                  value={(k === 0 ? proj.voiceId : proj.voice2Id) || ""}
                  onChange={(v) => {
                    const vo = voices.find((x) => x.id === v);
                    patch(k === 0 ? { voiceId: v, voiceName: vo?.name || "" } : { voice2Id: v, voice2Name: vo?.name || "" });
                  }}
                  options={voices.map((v) => ({ id: v.id, label: `${v.name}${v.accent ? ` · ${v.accent}` : ""}` }))}
                  className="text-12 flex-1 min-w-0"
                />
                <button aria-label="Play voice sample" title="Play sample" onClick={() => play(voices.find((v) => v.id === (k === 0 ? proj.voiceId : proj.voice2Id))?.preview)} className="w-8 h-8 rounded-6 bg-w10 grid place-items-center text-12">
                  ▶
                </button>
              </div>
            ))}
            <label className="flex items-center gap-2 text-12">
              <span className="text-w60">Language</span>
              <Select label="Language" value={proj.language} onChange={(v) => patch({ language: v })} options={[["en", "English"], ["fr", "French"], ["es", "Spanish"], ["pt", "Portuguese"], ["de", "German"], ["it", "Italian"], ["ar", "Arabic"], ["hi", "Hindi"], ["zh", "Chinese"], ["ja", "Japanese"]].map(([id, label]) => ({ id, label }))} className="text-12" />
            </label>
          </>
        )}
      </section>

      <section className={card}>
        <p className={lab}>6 · Look, captions, music</p>
        <div className="flex gap-1.5">
          <button onClick={() => patch({ motion: "still" })} className={pill(proj.motion === "still")} title="Each scene is an image with a slow zoom">
            Stills + slow zoom
          </button>
          <button onClick={() => patch({ motion: "animated" })} className={pill(proj.motion === "animated")} title="Each image is animated by a video model (costs more)">
            Animated scenes
          </button>
        </div>
        <label className="flex items-center gap-2 text-12">
          <span className="w-20 text-w60">Image model</span>
          <Select label="Scene image model" value={imageModelId} onChange={setImageModelId} options={imageModels.map((m) => ({ id: m.id, label: m.name }))} className="text-12 flex-1 min-w-0" />
          <Select label="Image quality" value={imgRes} onChange={setImgRes} options={["1K", "2K", "4K"]} className="text-12 w-16" />
        </label>
        {proj.motion === "animated" && (
          <label className="flex items-center gap-2 text-12">
            <span className="w-20 text-w60">Video model</span>
            <Select label="Scene video model" value={videoModelId} onChange={setVideoModelId} options={videoModels.map((m) => ({ id: m.id, label: m.name }))} className="text-12 flex-1 min-w-0" />
          </label>
        )}
        <div className="flex flex-wrap gap-1">
          {CAPTIONS.map((c) => (
            <button key={c.id} onClick={() => patch({ captions: c.id })} className={`h-7 px-2 rounded-6 text-[11px] font-semibold ${proj.captions === c.id ? "bg-white text-dark" : "bg-w5"}`}>
              {c.name}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-12">
          <input type="checkbox" checked={proj.music} onChange={(e) => patch({ music: e.target.checked })} className="accent-[#8db600]" /> Background music
        </label>
        <div className="flex flex-wrap gap-3 text-12">
          {(["subscribe", "like", "comment"] as const).map((k) => (
            <label key={k} className="flex items-center gap-1.5">
              <input type="checkbox" checked={proj.engagement[k]} onChange={(e) => patch({ engagement: { ...proj.engagement, [k]: e.target.checked } })} className="accent-[#8db600]" /> {k === "subscribe" ? "Subscribe nudge" : k === "like" ? "Like reminder" : "Comment question"}
            </label>
          ))}
        </div>
      </section>

      <section className={card}>
        <p className={lab}>Pay with</p>
        <PayWith modelId={imageModelId} />
        <LiveToggle />
      </section>

      <button disabled={!!busy || !proj.topic.trim()} onClick={writeScript} className="h-11 rounded-12 bg-lime text-dark font-bold disabled:opacity-50">
        {proj.plan ? "Rewrite script (free)" : "Write script (free)"}
      </button>
    </div>
  );

  /* ------------------------------ right panel ------------------------------ */
  const plan = proj.plan;
  return (
    <div className="flex flex-col md:flex-row gap-2 px-2 md:px-4 pb-4 md:h-[calc(100vh-84px)]">
      <aside className="relative md:w-[var(--pw)] md:shrink-0 md:h-full" style={{ "--pw": `${leftW}px` } as React.CSSProperties}>
        {left}
        <ResizeHandle label="Resize topic panel" size={leftW} setSize={setLeftW} def={380} min={300} max={620} className="hidden md:block absolute top-0 bottom-0 -right-2" />
      </aside>
      <section className="flex-1 min-w-0 md:h-full thin-scroll overflow-y-auto rounded-16 border border-w10 bg-[#232a2f] p-4 flex flex-col gap-4">
        {busy && (
          <div className="sticky top-0 z-10 rounded-10 bg-[#1b2024] border border-lime/40 px-3 py-2 text-12 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-lime animate-pulse" /> {busy}
            <button onClick={() => (stop.current = true)} className="ml-auto text-w50 hover:text-white">
              Stop after current
            </button>
          </div>
        )}
        {!plan ? (
          <div className="m-auto max-w-[560px] text-center flex flex-col gap-3 py-10">
            <h2 className="font-display font-bold uppercase text-32 leading-9">One topic, a finished video</h2>
            <p className="text-w60">Pick a format and style, type a topic and press Write script. Claude writes the narration scene by scene with a visual for each. You edit anything, see the exact cost, then render the scenes, voiceover and music on the platforms you pay with, and export a captioned MP4.</p>
            <div className="grid grid-cols-2 gap-2 text-left text-12">
              {["Long-form, Shorts, two-host podcast or single scene", "10 visual styles, stills or animated scenes", "Real voices and music from Flick or PixVerse", "Burned-in captions and a ready-to-post MP4", "Title, description, tags and thumbnail", "Every scene editable, every price shown first"].map((t) => (
                <p key={t} className="rounded-8 bg-w5 p-2">
                  ✓ {t}
                </p>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start gap-3">
              <div className="flex-1 min-w-[260px]">
                <input aria-label="Video title" value={plan.title} onChange={(e) => patch({ plan: { ...plan, title: e.target.value } })} className="w-full bg-transparent outline-none font-display font-bold text-24" />
                <p className="text-12 text-w50">
                  {plan.scenes.length} scenes · about {Math.round(scenesTotal)} s · {fmt.name} · {STYLES.find((s) => s.id === proj.style)?.name}
                </p>
              </div>
              <div className="rounded-12 bg-[#1b2024] border border-w10 p-3 text-12 min-w-[260px]">
                <p className="font-semibold mb-1">Cost before you start</p>
                {[
                  [`Scene images (${todo.filter((s) => !s.imageUrl).length} × ${imgPrice})`, costImages],
                  ...(proj.motion === "animated" ? [[`Animate scenes (${todo.filter((s) => !s.videoUrl).length} × ${vidPrice})`, costVideos] as [string, number]] : []),
                  [`Voiceover${voicePf ? ` on ${voicePf.name}` : ""}${voiceQ === null ? " (estimate pending)" : ""}`, costVoice],
                  ...(proj.music ? [[`Music${musicQ === null ? " (estimate pending)" : ""}`, costMusic] as [string, number]] : []),
                  ["Thumbnail", costThumb],
                ].map(([k, v]) => (
                  <p key={String(k)} className="flex justify-between gap-4 text-w60">
                    <span>{k}</span>
                    <span className="tabular-nums">{v}</span>
                  </p>
                ))}
                <p className="flex justify-between gap-4 font-bold mt-1 border-t border-w10 pt-1">
                  <span>Total</span>
                  <span className="tabular-nums">{st.liveRenders ? `${total} cr` : "free (Preview)"}</span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button disabled={!!busy} onClick={makeAll} className="h-10 px-4 rounded-10 bg-lime text-dark font-bold disabled:opacity-50">
                {st.liveRenders ? `Make everything · ${total} cr` : "Preview scenes (free)"}
              </button>
              <button disabled={!!busy} onClick={exportMp4} className="h-10 px-4 rounded-10 bg-white text-dark font-bold disabled:opacity-50">
                Export MP4
              </button>
              <button disabled={!!busy} onClick={toTimeline} className="h-10 px-4 rounded-10 bg-w10 font-semibold disabled:opacity-50">
                Send to timeline
              </button>
              {proj.exportUrl && (
                <a href={proj.exportUrl} target="_blank" rel="noreferrer" className="h-10 px-4 rounded-10 bg-[#8db60026] text-lime font-semibold flex items-center">
                  Open MP4 ↗
                </a>
              )}
            </div>
            {proj.exportUrl && <video src={proj.exportUrl} controls className={`rounded-12 bg-black ${fmt.aspect === "9:16" ? "max-h-[520px] w-auto self-start" : "w-full max-w-[860px]"}`} />}

            <ol className="flex flex-col gap-2">
              {plan.scenes.map((s, i) => (
                <SceneRow
                  key={s.id}
                  i={i}
                  s={s}
                  podcast={proj.format === "podcast"}
                  hosts={proj.hosts}
                  aspect={fmt.aspect}
                  disabled={!!busy}
                  onChange={(x) => patchScene(s.id, x)}
                  onImage={() => makeImage(s)}
                  onAnimate={() => animate(s)}
                  onVoice={async () => {
                    try {
                      setBusy("Recording this scene's voice…");
                      await speak(s);
                    } catch (e) {
                      say(String(e instanceof Error ? e.message : e));
                    }
                    setBusy("");
                  }}
                  onPlay={() => play(s.voiceUrl)}
                  onRewrite={async (ask) => {
                    setBusy("Claude is rewriting the scene…");
                    const r = await rewriteScene(proj, s, ask);
                    if (r) patchScene(s.id, { ...r, voiceUrl: undefined, voiceSeconds: undefined });
                    else say("Claude isn't connected: edit the scene by hand.");
                    setBusy("");
                  }}
                  onMove={(d) => patch({ plan: { ...plan, scenes: (() => { const a = [...plan.scenes]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; })() } })}
                  onDelete={() => patch({ plan: { ...plan, scenes: plan.scenes.filter((x) => x.id !== s.id) } })}
                />
              ))}
            </ol>
            <button onClick={() => patch({ plan: { ...plan, scenes: [...plan.scenes, { id: uid("sc"), narration: "", visual: "", seconds: proj.sceneEvery, status: "idle" }] } })} className="self-start h-8 px-3 rounded-8 bg-w5 text-12 font-semibold">
              + Add scene
            </button>

            <section className="rounded-16 bg-[#1b2024] border border-w10 p-4 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <h3 className="text-16 font-bold">Publish kit</h3>
                <span className="text-12 text-w50">Copy into YouTube, TikTok or Instagram yourself. Nothing is posted for you.</span>
              </div>
              <div className="grid md:grid-cols-[minmax(0,1fr)_280px] gap-3">
                <div className="flex flex-col gap-2 text-12">
                  {[
                    ["Title", plan.title],
                    ["Description", plan.description],
                    ["Tags", plan.tags.join(", ")],
                    ["Thumbnail text", plan.thumbnailText],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-8 bg-w5 p-2">
                      <div className="flex items-center mb-1">
                        <span className="text-w50 font-semibold">{k}</span>
                        <button onClick={() => copy(v)} className="ml-auto text-lime">
                          Copy
                        </button>
                      </div>
                      <p className="whitespace-pre-wrap">{v || "—"}</p>
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-2">
                  <div className={`relative rounded-10 overflow-hidden bg-w5 ${fmt.aspect === "9:16" ? "aspect-[9/16]" : "aspect-video"}`}>
                    {proj.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={proj.thumbnailUrl} alt="Thumbnail" className="w-full h-full object-cover" />
                    ) : (
                      <span className="absolute inset-0 grid place-items-center text-12 text-w40">No thumbnail yet</span>
                    )}
                    {plan.thumbnailText && <span className="absolute left-3 bottom-3 right-3 font-display font-black uppercase text-24 leading-7 text-white [text-shadow:0_2px_8px_#000,0_0_2px_#000]">{plan.thumbnailText}</span>}
                  </div>
                  <button disabled={!!busy} onClick={makeThumb} className="h-8 rounded-8 bg-w10 text-12 font-semibold disabled:opacity-50">
                    {proj.thumbnailUrl ? "New thumbnail" : "Make thumbnail"} · {st.liveRenders ? `${imgPrice} cr` : "Preview"}
                  </button>
                </div>
              </div>
            </section>
          </>
        )}
        {log.length > 0 && (
          <details className="text-[11px] text-w50" open>
            <summary className="cursor-pointer">Log</summary>
            {log.map((l, i) => (
              <p key={i}>{l}</p>
            ))}
          </details>
        )}
      </section>
    </div>
  );
}

function SceneRow({
  i,
  s,
  podcast,
  hosts,
  aspect,
  disabled,
  onChange,
  onImage,
  onAnimate,
  onVoice,
  onPlay,
  onRewrite,
  onMove,
  onDelete,
}: {
  i: number;
  s: TopicScene;
  podcast: boolean;
  hosts: [string, string];
  aspect: string;
  disabled: boolean;
  onChange: (x: Partial<TopicScene>) => void;
  onImage: () => void;
  onAnimate: () => void;
  onVoice: () => void;
  onPlay: () => void;
  onRewrite: (ask: string) => void;
  onMove: (d: number) => void;
  onDelete: () => void;
}) {
  const [ask, setAsk] = useState("");
  return (
    <li className="rounded-12 bg-w5 p-2 flex gap-3">
      <div className={`relative shrink-0 rounded-8 overflow-hidden bg-black/30 ${aspect === "9:16" ? "w-[90px] aspect-[9/16]" : "w-[180px] aspect-video"}`}>
        {s.videoUrl ? (
          <video src={s.videoUrl} loop playsInline controls onMouseEnter={(e) => hoverPlay(e.currentTarget)} onMouseLeave={(e) => e.currentTarget.pause()} className="w-full h-full object-cover" />
        ) : s.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={s.imageUrl} alt={`Scene ${i + 1}`} className="w-full h-full object-cover" />
        ) : (
          <span className="absolute inset-0 grid place-items-center text-[11px] text-w40 px-2 text-center">{s.status === "working" ? "Rendering…" : "No image yet"}</span>
        )}
        <span className="absolute left-1 top-1 text-[10px] font-bold bg-black/70 rounded-[3px] px-1">{i + 1}</span>
      </div>
      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5 text-[11px] text-w50">
          {podcast && (
            <select aria-label="Speaker" value={s.speaker || 0} onChange={(e) => onChange({ speaker: Number(e.target.value) as 0 | 1, voiceUrl: undefined })} className="bg-w10 rounded-[4px] px-1 h-6 outline-none text-white">
              <option value={0}>{hosts[0]}</option>
              <option value={1}>{hosts[1]}</option>
            </select>
          )}
          <span>{s.voiceSeconds ? `${s.voiceSeconds.toFixed(1)} s voice` : `${s.seconds} s`}</span>
          {s.error && <span className="text-[#ff5c9a] truncate" title={s.error}>{s.error}</span>}
          <span className="ml-auto flex gap-1">
            <button aria-label="Move up" onClick={() => onMove(-1)} className="w-6 h-6 rounded-[4px] bg-w10">↑</button>
            <button aria-label="Move down" onClick={() => onMove(1)} className="w-6 h-6 rounded-[4px] bg-w10">↓</button>
            <button aria-label="Delete scene" onClick={onDelete} className="w-6 h-6 rounded-[4px] bg-w10">✕</button>
          </span>
        </div>
        <textarea aria-label="Narration" value={s.narration} onChange={(e) => onChange({ narration: e.target.value, voiceUrl: undefined, voiceSeconds: undefined })} className="w-full min-h-[44px] rounded-6 bg-black/20 p-1.5 text-12 leading-5 outline-none resize-y" />
        <textarea aria-label="Visual prompt" value={s.visual} onChange={(e) => onChange({ visual: e.target.value })} className="w-full min-h-[36px] rounded-6 bg-black/20 p-1.5 text-[11px] leading-4 text-w60 outline-none resize-y" />
        <div className="flex flex-wrap items-center gap-1.5">
          <button disabled={disabled} onClick={onImage} className="h-7 px-2 rounded-6 bg-w10 text-[11px] font-semibold disabled:opacity-50">{s.imageUrl ? "New image" : "Make image"}</button>
          <button disabled={disabled || !s.imageUrl} onClick={onAnimate} className="h-7 px-2 rounded-6 bg-w10 text-[11px] font-semibold disabled:opacity-50">Animate</button>
          <button disabled={disabled || !s.narration.trim()} onClick={onVoice} className="h-7 px-2 rounded-6 bg-w10 text-[11px] font-semibold disabled:opacity-50">{s.voiceUrl ? "Re-record voice" : "Record voice"}</button>
          {s.voiceUrl && <button onClick={onPlay} className="h-7 px-2 rounded-6 bg-w10 text-[11px] font-semibold">▶ Voice</button>}
          <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Ask Claude to change this scene…" className="flex-1 min-w-[140px] h-7 rounded-6 bg-black/20 px-2 text-[11px] outline-none" />
          <button disabled={disabled} onClick={() => onRewrite(ask)} className="h-7 px-2 rounded-6 bg-[#8db60026] text-lime text-[11px] font-semibold disabled:opacity-50">Rewrite</button>
        </div>
      </div>
    </li>
  );
}
