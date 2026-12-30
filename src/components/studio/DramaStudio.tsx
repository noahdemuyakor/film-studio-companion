"use client";
import { hoverPlay } from "@/lib/play";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Edge, Node } from "@xyflow/react";
import { modelById, useStudio, usableModels } from "@/lib/store";
import { breakdownScript, claudeFailure } from "@/lib/engine";
import { bridgeHeaders, routeLocal } from "@/lib/bridge";
import { produceShot } from "@/lib/router";
import { ACCENT_OPTIONS, audioPlatforms, audioSeconds, hasAccents, listVoices, makeMusic, makeVoice, quoteVoice, refreshBalance, type Voice } from "@/lib/audio";
import { describeCast, DRAMA_SHAPES, DRAMA_STYLES as STYLES, filmShape } from "@/lib/drama";
import { scriptCharacters } from "@/lib/dramaCheck";
import DramaStory, { writeSeasonEpisode } from "./DramaStory";
import type { CastMember, Clip, Episode, Scene, ShotPlan, Shot } from "@/lib/types";
import { downloadText, uid } from "@/lib/util";
import { shotListCsv, storyboardHtml } from "@/lib/handoff";
import { Select } from "../ui";
import Timeline from "./Timeline";
import { LiveToggle, PayWith, durationOptions, nearestRes, resolutionOptions, usePrice, useRunsOn } from "./shared";
import { unitOf } from "@/lib/accounts";
import { nearest } from "@/lib/adapters";
import { useHydrated } from "../Hydrate";
import { actingText, paletteText } from "@/lib/presets";
import MentionBox from "./MentionBox";
import { ActingPicker, PalettePicker } from "./LookPickers";

const STEPS = ["Story", "Cast", "Storyboard", "Shoot", "Edit & export"] as const;
const card = "rounded-16 bg-[#262d32] border border-w5 p-4 flex flex-col gap-3";
const pill = (on: boolean) => `h-8 px-3 rounded-8 text-12 font-semibold ${on ? "bg-white text-dark" : "bg-w5 hover:bg-w10"}`;
const PALETTE = ["#7cc4ff", "#ffb347", "#b28dff", "#ff5c9a", "#8db600", "#ffd25c"];

/** Short Drama, step by step: write or upload a story, meet the cast, check the storyboard, shoot, export. */
export default function DramaStudio() {
  const st = useStudio();
  const hydrated = useHydrated();
  const router = useRouter();
  const ep = st.episodes.find((e) => e.id === st.activeEpisode) || st.episodes[0];
  const patchEp = (p: Partial<Episode>) => useStudio.getState().update("episodes", (v) => v.map((e) => (e.id === (ep?.id || "") ? { ...e, ...p, updatedAt: Date.now() } : e)));
  const live = () => useStudio.getState().episodes.find((e) => e.id === ep?.id);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const stop = useRef(false);

  const openProject = (id: string, extra: Episode[] = []) => {
    const cur = useStudio.getState();
    const episodes = [...cur.episodes.map((e) => (e.id === cur.activeEpisode ? { ...e, clips: cur.clips } : e)), ...extra];
    st.set({ episodes, activeEpisode: id, clips: episodes.find((e) => e.id === id)?.clips || [] });
  };
  const newProject = (p: Partial<Episode> = {}) => {
    const e: Episode = { id: uid("ep"), title: `Episode ${st.episodes.length + 1}`, logline: "", script: "", scenes: [], updatedAt: Date.now(), clips: [], aspect: "9:16", style: "cinematic", genre: "Romance", minutes: 1, ...p };
    openProject(e.id, [e]);
    setStep(0);
    return e;
  };
  useEffect(() => {
    if (hydrated && ep) setStep(ep.scenes.length ? (ep.scenes.some((s) => s.shots.some((x) => x.videoUrl)) ? 3 : 2) : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, ep?.id]);

  /* ---------------- step 1: story ---------------- */
  const breakdown = async () => {
    if (!ep?.script.trim()) return setMsg("Write or paste the script first.");
    setBusy("Claude is splitting the script into scenes, dialogue and shots…");
    const r = await breakdownScript(ep.script, st.cast).catch((e: Error) => (setMsg(e.message), null));
    if (!r) return setBusy("");
    patchEp({ ...r.value, title: ep.title || r.value.title, engine: r.mode });
    // everyone who appears joins the cast, so there is nothing to set up by hand
    const names = [...new Set(r.value.scenes.flatMap((sc) => [...sc.dialogue.map((d) => d.character), ...sc.shots.flatMap((s) => s.characters)]).map((n) => n.trim()).filter(Boolean))];
    const known = new Set(useStudio.getState().cast.map((c) => c.name.toLowerCase()));
    // the script's CHARACTERS list already says who they are and how they look
    const listed = scriptCharacters(ep.script);
    const words = (n: string) => n.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((x) => x && !/^(mr|mrs|ms|dr|the)$/.test(x));
    const who = (n: string) => listed.find((x) => x.name.toLowerCase() === n.toLowerCase()) || listed.find((x) => words(n).length > 0 && words(n).every((w) => words(x.name).includes(w)));
    const look = (n: string) => {
      const x = who(n);
      return x ? { role: x.role || "Character", face: [x.age && `${x.age} years old.`, x.look].filter(Boolean).join(" ") } : { role: "Character", face: "" };
    };
    const added: CastMember[] = names
      .filter((n) => !known.has(n.toLowerCase()))
      .map((n, i) => {
        const w = { id: uid("w"), name: "Default", description: "" };
        return { id: uid("cast"), name: n === n.toUpperCase() ? n.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (x) => x.toUpperCase()) : n, ...look(n), wardrobe: [w], activeWardrobe: w.id, voice: { name: "Neutral", style: "natural", pitch: 1 }, styleTags: [], locked: false, color: PALETTE[i % PALETTE.length] };
      });
    if (added.length) st.update("cast", (v) => [...v, ...added]);
    setMsg(`${r.value.scenes.length} scenes and ${r.value.scenes.reduce((a, s) => a + s.shots.length, 0)} shots ready.`);
    setBusy("");
    setStep(1);
  };

  /* ---------------- cast in this episode ---------------- */
  const inEpisode = useMemo(() => {
    const names = new Set((ep?.scenes || []).flatMap((sc) => [...sc.dialogue.map((d) => d.character.toLowerCase()), ...sc.shots.flatMap((s) => s.characters.map((c) => c.toLowerCase()))]));
    if (!ep?.scenes.length) return st.cast; // no storyboard yet: show the whole cast
    const extra = new Set(ep?.castIds || []);
    return st.cast.filter((c) => names.has(c.name.toLowerCase()) || extra.has(c.id));
  }, [ep?.scenes, ep?.castIds, st.cast]);
  const addCharacter = (existingId?: string) => {
    let id = existingId;
    if (!id) {
      const w = { id: uid("w"), name: "Default", description: "" };
      const n = st.cast.length + 1;
      const c: CastMember = { id: uid("cast"), name: `Character ${n}`, role: "Character", face: "", wardrobe: [w], activeWardrobe: w.id, voice: { name: "Neutral", style: "natural", pitch: 1 }, styleTags: [], locked: false, color: PALETTE[n % PALETTE.length] };
      st.update("cast", (v) => [...v, c]);
      id = c.id;
    }
    if (ep) patchEp({ castIds: [...new Set([...(ep.castIds || []), id])] });
  };
  const removeFromEpisode = (c: CastMember) => {
    const named = (ep?.scenes || []).some((sc) => sc.dialogue.some((d) => d.character.toLowerCase() === c.name.toLowerCase()) || sc.shots.some((s) => s.characters.some((x) => x.toLowerCase() === c.name.toLowerCase())));
    if (named) return setMsg(`${c.name} is in the script, so they stay in this episode. Remove their lines and shots in the Storyboard first.`);
    patchEp({ castIds: (ep?.castIds || []).filter((x) => x !== c.id) });
  };
  const others = st.cast.filter((c) => !inEpisode.some((x) => x.id === c.id));
  /** rename everywhere in this episode: their lines and shots follow the new name */
  const rename = (c: CastMember, name: string) => {
    const old = c.name.toLowerCase();
    patchCast(c.id, { name });
    if (!ep) return;
    useStudio.getState().update("episodes", (v) =>
      v.map((e) =>
        e.id === ep.id
          ? {
              ...e,
              castIds: [...new Set([...(e.castIds || []), c.id])],
              scenes: e.scenes.map((sc) => ({ ...sc, dialogue: sc.dialogue.map((d) => (d.character.toLowerCase() === old ? { ...d, character: name } : d)), shots: sc.shots.map((sp) => ({ ...sp, characters: sp.characters.map((x) => (x.toLowerCase() === old ? name : x)) })) })),
            }
          : e,
      ),
    );
  };
  const patchCast = (id: string, p: Partial<CastMember>) => st.update("cast", (v) => v.map((c) => (c.id === id ? { ...c, ...p } : c)));
  const aPfs = audioPlatforms(st.platforms);
  const [voices, setVoices] = useState<Record<string, Voice[]>>({});
  useEffect(() => {
    const wanted = new Set(aPfs.flatMap((p) => ["", ...st.cast.map((c) => c.accent || "")].map((a) => `${p.id}|${hasAccents(p) ? a : ""}`)));
    wanted.forEach((k) => {
      const [id, accent] = k.split("|");
      if (!voices[k]) listVoices(aPfs.find((p) => p.id === id)!, { accent }).then((v) => setVoices((m) => ({ ...m, [k]: v }))).catch((e) => accent && setMsg(`Couldn't load ${accent} voices: ${e instanceof Error ? e.message : e}`));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aPfs.map((p) => `${p.id}${p.account || ""}`).join(), st.cast.map((c) => c.accent || "").join()]);
  /** an accent needs a platform that labels them: move the character there if their voice is elsewhere */
  const setAccent = (c: CastMember, accent: string) => {
    const now = aPfs.find((p) => p.id === (c.voicePf || aPfs[0]?.id));
    const to = accent && !hasAccents(now) ? aPfs.find(hasAccents) : now;
    patchCast(c.id, { accent, voicePf: to?.id, voiceId: "", voiceLabel: "" });
    if (accent && !hasAccents(to)) setMsg("Connect Flick to choose voices by accent: PixVerse doesn't say which accent its voices have. The shots still ask for it.");
  };
  const player = useRef<HTMLAudioElement | null>(null);
  const play = (url?: string) => {
    player.current?.pause();
    if (!url) return;
    player.current = new Audio(url);
    player.current.play().catch(() => {});
  };

  /* ---------------- shooting settings ---------------- */
  const style = STYLES.find((s) => s.id === (ep?.style || "cinematic")) || STYLES[0];
  const aspect = ep?.aspect || "9:16";
  const tall = Number(aspect.split(":")[0]) < Number(aspect.split(":")[1]);
  const wide = Number(aspect.split(":")[0]) > Number(aspect.split(":")[1]);
  const videoModels = usableModels(st.models, st.platforms, "video");
  const imageModels = usableModels(st.models, st.platforms, "image");
  const model = modelById(st.models, st.modelId);
  const imgModel = modelById(st.models, st.imageModelId);
  const allShots = (ep?.scenes || []).flatMap((sc) => sc.shots);
  const avgDur = allShots.length ? Math.round(allShots.reduce((a, s) => a + s.duration, 0) / allShots.length) : 5;
  const shotPrice = usePrice(model, avgDur, st.settings.resolution);
  const portraitPrice = usePrice(imgModel, 0, "1K");
  const shotUnit = unitOf(useRunsOn(model, avgDur, st.settings.resolution));
  const todoShots = allShots.filter((s) => !s.videoUrl);
  const lines = (ep?.scenes || []).flatMap((sc) => sc.dialogue);
  const todoLines = lines.filter((l) => !l.voiceUrl);
  const [voiceQ, setVoiceQ] = useState<number | null>(null);
  useEffect(() => {
    const pf = aPfs.find((p) => p.id === inEpisode.find((c) => c.voicePf)?.voicePf) || aPfs[0];
    if (!pf || !todoLines.length) return setVoiceQ(0);
    const t = setTimeout(() => quoteVoice(pf, todoLines.map((l) => ({ text: l.line, voiceId: inEpisode.find((c) => c.name.toLowerCase() === l.character.toLowerCase())?.voiceId || "x" }))).then(setVoiceQ), 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todoLines.map((l) => l.line).join("|"), inEpisode.map((c) => c.voiceId).join()]);

  const setShot = (sceneId: string, shotId: string, p: Partial<ShotPlan>) => useStudio.getState().update("episodes", (v) => v.map((e) => (e.id === ep?.id ? { ...e, scenes: e.scenes.map((sc) => (sc.id === sceneId ? { ...sc, shots: sc.shots.map((s) => (s.id === shotId ? { ...s, ...p } : s)) } : sc)) } : e)));
  const setScene = (sceneId: string, p: Partial<Scene>) => useStudio.getState().update("episodes", (v) => v.map((e) => (e.id === ep?.id ? { ...e, scenes: e.scenes.map((sc) => (sc.id === sceneId ? { ...sc, ...p } : sc)) } : e)));

  const [making, setMaking] = useState("");
  const [castErr, setCastErr] = useState<Record<string, string>>({});
  /** Claude fills in whoever has no look yet. Returns them all with looks; the ones it couldn't do are left out. */
  const outfitOf = (c: CastMember) => c.wardrobe.find((w) => w.id === c.activeWardrobe)?.description || "";
  /** sets the current outfit, making one for characters that never had any */
  const wear = (c: CastMember, description: string): Pick<CastMember, "wardrobe" | "activeWardrobe"> => {
    if (c.wardrobe.some((w) => w.id === c.activeWardrobe)) return { activeWardrobe: c.activeWardrobe, wardrobe: c.wardrobe.map((w) => (w.id === c.activeWardrobe ? { ...w, description } : w)) };
    const w = { id: uid("w"), name: "Default", description };
    return { activeWardrobe: w.id, wardrobe: [...c.wardrobe, w] };
  };
  const withLooks = async (list: CastMember[]): Promise<CastMember[]> => {
    const blank = list.filter((c) => !c.face.trim());
    if (!blank.length) return list;
    setBusy(blank.length > 1 ? "Claude is working out how everyone looks…" : `Claude is working out how ${blank[0].name} looks…`);
    const got = await describeCast(ep?.script || "", blank);
    return list.flatMap((c) => {
      if (c.face.trim()) return [c];
      const d = got.find((x) => x.name?.trim().toLowerCase() === c.name.trim().toLowerCase()) || (blank.length === 1 ? got[0] : undefined);
      if (!d?.look) return [];
      const p = { face: d.look, role: (!c.role || c.role === "Character") && d.role ? d.role : c.role, ...(outfitOf(c) ? {} : wear(c, d.outfit || "")) };
      patchCast(c.id, p);
      return [{ ...c, ...p }];
    });
  };
  const makePortrait = async (who: CastMember) => {
    setMsg("");
    setCastErr((e) => ({ ...e, [who.id]: "" }));
    setMaking(who.id);
    const fail = (why: string) => {
      setCastErr((e) => ({ ...e, [who.id]: why }));
      setMsg(`${who.name}: ${why}`);
      setMaking("");
      setBusy("");
      return false;
    };
    const [c] = await withLooks([who]);
    if (!c) return fail(`${claudeFailure()} You can also type how they look and try again.`);
    setBusy(`Making ${c.name}'s portrait…`);
    const r = await produceShot({
      title: `${c.name} portrait`,
      prompt: `Character portrait of ${c.name}, ${c.role}. ${c.face || "distinctive, expressive face"}. ${outfitOf(c) ? `Wearing ${outfitOf(c)}. ` : ""}${ep?.season?.world ? `From: ${ep.season.world}. ` : ""}Front-facing head-and-shoulders, neutral background, soft even light, sharp detail. ${style.prompt}`,
      model: imgModel,
      settings: { ...st.settings, aspect: "3:4", resolution: "1K", duration: 0 },
      cast: [],
      refs: [],
      routeMode: st.routeMode,
      lockId: st.lockPlatform,
      fast: true,
      onLine: setBusy,
    });
    if (r.resultUrl && !r.simulated) {
      const refId = c.faceRefId || uid("ref");
      st.update("vault", (v) => [{ id: refId, kind: "character", name: `${c.name} face`, description: c.face, tags: ["face"], dataUrl: r.resultUrl, createdAt: Date.now() }, ...v.filter((x) => x.id !== refId)]);
      patchCast(c.id, { portraitUrl: r.resultUrl, faceRefId: refId, locked: true });
      setMsg(`${c.name}'s portrait is locked in: every shot uses it as the face reference.`);
    } else return fail(r.error || "No real picture came back. Check that Live is on and the platform is connected in Settings.");
    setMaking("");
    setBusy("");
    return true;
  };
  const noPortrait = inEpisode.filter((c) => !c.portraitUrl);
  const undescribed = noPortrait.filter((c) => !c.face.trim());
  const portraitPlan = routeLocal(imgModel, st.routeMode === "lock" ? "lock" : "cheapest", st.lockPlatform, st.platforms, 0, "1K");
  const portraitBy = st.platforms.find((p) => p.id === portraitPlan.platformId);
  /** one at a time, and stop at the first failure so nothing is spent on a setup that doesn't work */
  const makeAllPortraits = async () => {
    stop.current = false;
    let n = 0;
    const ready = await withLooks(noPortrait);
    if (!ready.length) {
      setBusy("");
      return setMsg(`${claudeFailure()} You can also type how they look and try again.`);
    }
    for (const c of ready) {
      if (stop.current || !(await makePortrait(c))) return;
      n++;
    }
    setMsg(`${n} portrait${n === 1 ? "" : "s"} made and locked in. Click one to see it full size.`);
  };
  const describeAll = async () => {
    const left = (await withLooks(undescribed)).length;
    setMsg(left ? "Claude filled in the looks. Change anything you like, then make the portraits." : `${claudeFailure()} You can also type the looks yourself.`);
    setBusy("");
  };
  const [zoom, setZoom] = useState<CastMember | null>(null);

  /** the shot's people, tagged places and props, and the direction for both pictures and video */
  const setup = (sc: Scene, sp: ShotPlan) => {
    const cast = st.cast.filter((c) => sp.characters.map((x) => x.toLowerCase()).includes(c.name.toLowerCase()));
    const refs = st.vault.filter((v) => cast.some((c) => c.faceRefId === v.id) || sp.refIds?.includes(v.id));
    const palette = paletteText(live()?.palette);
    const direction = [...cast.map((c) => actingText(c.name, sp.acting?.[c.name])), palette].filter(Boolean).join(". ");
    const prompt = `${sp.description}. ${sp.shotType}, ${sp.movement} camera. ${sc.location}. Mood: ${sc.emotion}. ${style.prompt}.${direction ? ` ${direction}.` : ""}`;
    return { cast, refs, prompt };
  };
  const stillPrice = portraitPlan.cost;
  const makeStill = async (sc: Scene, sp: ShotPlan) => {
    if (!st.liveRenders) return (setMsg("Live mode is off: switch it on to make pictures (this spends credits)."), false);
    const { cast, refs, prompt } = setup(sc, sp);
    setShot(sc.id, sp.id, { error: undefined });
    const r = await produceShot({
      title: `${sc.title.split(":")[0]} · ${sp.shotType} still`,
      prompt: `Storyboard still, one frame. ${prompt}`,
      model: imgModel,
      settings: { ...st.settings, aspect: filmShape(aspect), resolution: "1K", duration: 0 },
      cast,
      refs,
      routeMode: st.routeMode,
      lockId: st.lockPlatform,
      fast: true,
      onLine: setBusy,
    });
    if (!r.resultUrl || r.simulated || r.status === "error") return (setShot(sc.id, sp.id, { error: r.error || "No picture came back" }), false);
    setShot(sc.id, sp.id, { stillUrl: r.resultUrl, stillNative: r.nativeId && r.platformId ? { platformId: r.platformId, id: r.nativeId } : undefined });
    return true;
  };
  /** one at a time, stopping at the first failure so nothing is spent on a setup that doesn't work */
  const makeAllStills = async () => {
    stop.current = false;
    let n = 0;
    for (const sc of live()?.scenes || []) {
      for (const sp of sc.shots) {
        if (stop.current || sp.stillUrl || !sp.description.trim()) continue;
        setBusy(`Making still ${++n}: ${sp.description.slice(0, 50)}…`);
        if (!(await makeStill(sc, sp))) return (setBusy(""), setMsg("Stopped: a picture failed. The reason is on that shot."));
      }
    }
    setBusy("");
  };
  const noStill = allShots.filter((s) => !s.stillUrl && s.description.trim()).length;

  const shootOne = async (sc: Scene, sp: ShotPlan, prev?: Shot) => {
    setShot(sc.id, sp.id, { status: "working", error: undefined });
    const { cast, refs, prompt } = setup(sc, sp);
    const r = await produceShot({
      title: `${sc.title.split(":")[0]} · ${sp.shotType}`,
      prompt: `${prompt} ${filmShape(aspect) === "9:16" ? "Vertical micro-drama" : "Micro-drama"}, expressive acting.${filmShape(aspect) !== aspect ? " Keep faces and action near the middle of the frame." : ""}${cast.filter((c) => c.accent).map((c) => ` ${c.name} speaks with a natural ${c.accent} accent.`).join("")}`,
      model,
      settings: { ...st.settings, aspect: filmShape(aspect), duration: sp.duration },
      cast,
      refs,
      // a storyboard still, when there is one, is the shot's first frame
      ...(sp.stillUrl && sp.stillNative ? { media: [{ role: "first" as const, url: sp.stillUrl, native: sp.stillNative }] } : sp.stillUrl ? { firstFrameUrl: sp.stillUrl } : {}),
      prev,
      routeMode: st.routeMode,
      lockId: st.lockPlatform,
      fast: true,
      onLine: setBusy,
    });
    useStudio.getState().update("shots", (v) => [r, ...v]);
    if (r.status === "error" || !r.resultUrl) setShot(sc.id, sp.id, { status: "error", error: r.error || (r.simulated ? "Preview mode: switch Live on to shoot for real" : "No video came back") });
    else setShot(sc.id, sp.id, { status: "done", videoUrl: r.resultUrl, shotId: r.id });
    return r;
  };
  const [chain, setChain] = useState(true);
  const shootAll = async () => {
    if (!st.liveRenders) return setMsg("Live mode is off: switch it on to shoot (this spends credits).");
    stop.current = false;
    let prev: Shot | undefined;
    let n = 0;
    for (const sc of live()?.scenes || []) {
      for (const sp of sc.shots) {
        if (stop.current) break;
        if (sp.videoUrl) continue;
        setBusy(`Shooting ${++n} of ${todoShots.length}: ${sp.description.slice(0, 50)}…`);
        const r = await shootOne(sc, sp, chain ? prev : undefined);
        prev = r.resultUrl ? r : prev;
      }
    }
    setBusy("");
    setMsg(stop.current ? "Stopped." : "Shots done. Record the dialogue, then export.");
  };
  const recordAll = async () => {
    if (!st.liveRenders) return setMsg("Live mode is off: switch it on to record voices (this spends credits).");
    const missing = inEpisode.filter((c) => !c.voiceId);
    if (missing.length) return setMsg(`Pick a voice for ${missing.map((c) => c.name).join(", ")} in the Cast step first.`);
    stop.current = false;
    let n = 0;
    for (const sc of live()?.scenes || []) {
      for (const [i, l] of sc.dialogue.entries()) {
        if (stop.current || l.voiceUrl) continue;
        const c = inEpisode.find((x) => x.name.toLowerCase() === l.character.toLowerCase());
        const pf = aPfs.find((p) => p.id === c?.voicePf);
        if (!c || !pf || !c.voiceId) continue;
        setBusy(`Recording line ${++n} of ${todoLines.length}: ${c.name}…`);
        try {
          const q = (await quoteVoice(pf, [{ text: l.line, voiceId: c.voiceId }])) ?? 20;
          const v = await makeVoice(pf, [{ text: l.line, voiceId: c.voiceId, voiceName: c.voiceLabel }], Math.ceil(q * 1.5) + 2, setBusy);
          const secs = v.seconds || (await audioSeconds(v.url));
          setScene(sc.id, { dialogue: (live()?.scenes.find((x) => x.id === sc.id)?.dialogue || sc.dialogue).map((d, k) => (k === i ? { ...d, voiceUrl: v.url, voiceSeconds: secs } : d)) });
        } catch (e) {
          setMsg(e instanceof Error ? e.message : String(e));
        }
      }
    }
    for (const p of aPfs) await refreshBalance(p);
    setBusy("");
  };

  /* ---------------- step 5: assemble ---------------- */
  const assemble = (e: Episode) => {
    const clips: { url: string; duration: number }[] = [];
    const audio: { url: string; start: number; loop?: boolean; gain?: number }[] = [];
    const subtitles: { start: number; end: number; text: string }[] = [];
    const tl: Clip[] = [];
    let t = 0;
    for (const sc of e.scenes) {
      const shots = sc.shots.filter((s) => s.videoUrl);
      if (!shots.length) continue;
      // dialogue plays back to back from the scene's start; if it runs longer than the shots, the last shot holds
      let d = t + 0.3;
      for (const l of sc.dialogue) {
        const len = l.voiceSeconds || Math.max(1.5, l.line.split(/\s+/).length / 2.6);
        if (l.voiceUrl) audio.push({ url: l.voiceUrl, start: d });
        subtitles.push({ start: d, end: d + len, text: l.line });
        tl.push({ id: uid("clip"), track: "dialogue", start: d, duration: len, label: `${l.character.toUpperCase()}: ${l.line.slice(0, 40)}`, seed: 3, transition: "cut", subtitle: l.line, url: l.voiceUrl });
        d += len + 0.35;
      }
      const shotsLen = shots.reduce((a, s) => a + s.duration, 0);
      const extra = Math.max(0, d - t - shotsLen);
      shots.forEach((s, i) => {
        const dur = s.duration + (i === shots.length - 1 ? extra : 0);
        clips.push({ url: s.videoUrl!, duration: dur });
        tl.push({ id: uid("clip"), track: "video", start: t, duration: dur, label: `${sc.title.split(":")[0]} · ${s.shotType}`, seed: i * 7, transition: "cut", url: s.videoUrl });
        t += dur;
      });
    }
    if (e.musicUrl) {
      audio.push({ url: e.musicUrl, start: 0, loop: true, gain: 0.16 });
      tl.push({ id: uid("clip"), track: "music", start: 0, duration: t, label: "Music", seed: 9, transition: "fade", url: e.musicUrl });
    }
    return { clips, audio, subtitles, tl, total: t };
  };
  const [captions, setCaptions] = useState("clean");
  const exportMp4 = async () => {
    const e = live();
    if (!e) return;
    const a = assemble(e);
    if (!a.clips.length) return setMsg("Shoot some shots first.");
    setBusy(`Exporting ${Math.round(a.total)} s with ffmpeg on this computer…`);
    try {
      const res = await fetch(`${st.bridgeUrl}/export`, { method: "POST", headers: { "content-type": "application/json", ...(await bridgeHeaders()) }, body: JSON.stringify({ name: e.title, aspect, clips: a.clips, audio: a.audio, clipSound: !a.audio.some((x) => !x.loop), subtitles: a.subtitles, captionStyle: captions }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Bridge ${res.status}`);
      patchEp({ exportUrl: `${st.bridgeUrl}/files/${j.file}` });
      setMsg(`Exported a ${j.seconds} s MP4.`);
    } catch (err) {
      setMsg(`Export failed: ${err instanceof Error ? err.message : err}. Is the local bridge running?`);
    }
    setBusy("");
  };
  const toTimeline = () => {
    const e = live();
    if (!e) return;
    st.set({ clips: assemble(e).tl, timelineOpen: true });
    setTimeout(() => document.getElementById("timeline")?.scrollIntoView({ behavior: "smooth" }), 100);
  };
  const makeScore = async () => {
    const pf = aPfs[0];
    if (!pf || !st.liveRenders) return setMsg("Switch Live on and connect Flick or PixVerse to make music.");
    setBusy("Making the score…");
    try {
      const r = await makeMusic(pf, `${ep?.genre || "drama"} micro-drama underscore, emotional, cinematic, builds to a cliffhanger, instrumental`, 80, setBusy);
      patchEp({ musicUrl: r.url });
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
    setBusy("");
  };
  const nextEpisode = async () => {
    if (!ep) return;
    setMsg("");
    try {
      // an episode from before the season plan: the story simply goes on from its script
      const season = ep.season || { id: uid("season"), title: ep.title, line: ep.logline, type: "", goal: "", who: "", plan: [], world: "" };
      const from = { ...ep, season, no: ep.no || 1 };
      if (!ep.season) patchEp({ season, no: 1 });
      const no = from.no + 1;
      const there = useStudio.getState().episodes.find((e) => e.season?.id === season.id && e.no === no && e.script.trim());
      if (there) {
        openProject(there.id);
        setMsg(`Episode ${no} is already written, so here it is.`);
      } else {
        await writeSeasonEpisode({ from, season, no, newProject, openProject, say: setBusy });
        setMsg(`Episode ${no} is written: same cast, and it starts where this one cut off.`);
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
    setBusy("");
  };
  const sendToCanvas = () => {
    if (!ep) return;
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const baseY = Math.max(0, ...st.nodes.map((n) => n.position.y)) + 400;
    let x = 0;
    ep.scenes.forEach((sc) => {
      let prev: string | null = null;
      sc.shots.forEach((sp, k) => {
        const id = uid("n");
        nodes.push({ id, type: "media", position: { x, y: baseY + k * 360 }, data: { kind: "video", title: `${sc.title.split(":")[0]} · ${sp.shotType}`, prompt: `${sp.description}. ${sp.movement} camera. ${sc.emotion}.`, aspect, duration: sp.duration, ...(sp.videoUrl ? { shot: { status: "done", resultUrl: sp.videoUrl } } : {}) } });
        if (prev) edges.push({ id: uid("e"), source: prev, target: id });
        prev = id;
      });
      x += 360;
    });
    st.update("nodes", (v) => [...v, ...nodes]);
    st.update("edges", (v) => [...v, ...edges]);
    router.push("/canvas/");
  };

  if (!hydrated) return <div className="h-[60vh] grid place-items-center text-w40">Loading Short Drama…</div>;

  const canGo = (i: number) => i <= 1 || (!!ep?.scenes.length && (i < 4 || allShots.some((s) => s.videoUrl)));
  return (
    <div className="flex flex-col">
      <div className="max-w-[1180px] w-full mx-auto px-4 py-4 flex flex-col gap-4">
        {/* projects + steps */}
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display font-bold uppercase text-24 mr-2">Short Drama</h1>
          {st.episodes.length > 0 && <Select label="Project" value={ep?.id || ""} onChange={(v) => openProject(v)} options={st.episodes.map((e) => ({ id: e.id, label: e.title || "Untitled" }))} className="text-13 w-56" />}
          <button onClick={() => newProject()} className="h-8 px-3 rounded-8 bg-lime text-dark text-12 font-bold">+ New episode</button>
          {ep && <button onClick={() => confirm(`Delete "${ep.title}"?`) && st.set({ episodes: st.episodes.filter((e) => e.id !== ep.id), activeEpisode: st.episodes.find((e) => e.id !== ep.id)?.id || "" })} className="h-8 px-3 rounded-8 bg-w5 text-12">Delete</button>}
          <div className="ml-auto"><LiveToggle /></div>
        </div>
        <ol className="grid grid-cols-5 gap-1.5">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button disabled={!canGo(i)} onClick={() => setStep(i)} className={`w-full h-12 rounded-10 px-2 text-left flex items-center gap-2 disabled:opacity-40 ${step === i ? "bg-white text-dark" : "bg-w5 hover:bg-w10"}`}>
                <span className={`w-6 h-6 shrink-0 rounded-full grid place-items-center text-12 font-bold ${step === i ? "bg-dark text-white" : i < step ? "bg-lime text-dark" : "bg-w10"}`}>{i < step ? "✓" : i + 1}</span>
                <span className="text-12 sm:text-13 font-semibold truncate">{s}</span>
              </button>
            </li>
          ))}
        </ol>
        {busy && (
          <div className="rounded-10 bg-[#1b2024] border border-lime/40 px-3 py-2 text-12 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-lime animate-pulse" /> {busy}
            <button onClick={() => (stop.current = true)} className="ml-auto text-w50 hover:text-white">Stop after current</button>
          </div>
        )}
        {msg && !busy && <p className="text-13 text-w60">{msg}</p>}

        {/* ---------------- 1 · Story ---------------- */}
        {step === 0 && <DramaStory ep={ep} busy={busy} setBusy={setBusy} setMsg={setMsg} newProject={newProject} openProject={openProject} breakdown={breakdown} />}

        {/* ---------------- 2 · Cast ---------------- */}
        {step === 1 && (
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex-1 min-w-[260px] text-13 text-w60">{ep?.scenes.length ? "Everyone in this episode" : "Your whole cast"} ({inEpisode.length}). Press Make portrait to see them: type how they look first, or leave it empty and Claude decides. The portrait keeps their face the same in every shot. Add as many characters as the story needs.</p>
              <button onClick={() => addCharacter()} className="h-9 px-4 rounded-10 bg-lime text-dark text-13 font-bold">+ Add character</button>
              {others.length > 0 && (
                <Select label="Add an existing character" value="" onChange={(v) => v && addCharacter(v)} options={[{ id: "", label: `+ From your cast (${others.length})…` }, ...others.map((c) => ({ id: c.id, label: c.name }))]} className="text-13 w-56 h-9 rounded-10 bg-w5 px-2" />
              )}
            </div>
            <div className="rounded-16 bg-[#1b2024] border border-w10 p-3 flex flex-wrap items-center gap-3 text-12">
              <label className="flex items-center gap-2">
                <span className="text-w60">Portrait model</span>
                <Select label="Cast portrait model" value={st.imageModelId} onChange={(v) => st.set({ imageModelId: v })} options={imageModels.map((m) => ({ id: m.id, label: m.name }))} className="text-12 w-44" />
              </label>
              <div className="flex flex-wrap items-center gap-2"><PayWith modelId={st.imageModelId} /></div>
              <div className="ml-auto flex flex-wrap gap-2">
                {undescribed.length > 0 && (
                  <button disabled={!!busy} onClick={describeAll} className="h-9 px-4 rounded-10 bg-w10 font-semibold disabled:opacity-50">Only describe them (free)</button>
                )}
                {st.liveRenders ? (
                  <button disabled={!!busy || !noPortrait.length || !portraitBy} onClick={makeAllPortraits} className="h-9 px-4 rounded-10 bg-lime text-dark font-bold disabled:opacity-40">
                    {noPortrait.length ? `Make ${noPortrait.length} portrait${noPortrait.length > 1 ? "s" : ""} · ~${noPortrait.length * portraitPrice} ${portraitBy?.name || ""} cr` : "All portraits made ✓"}
                  </button>
                ) : (
                  <button onClick={() => st.set({ liveRenders: true })} className="h-9 px-4 rounded-10 bg-white text-dark font-bold">Switch Live on to make portraits</button>
                )}
              </div>
              {!portraitBy && <p className="w-full text-[#ff5c9a]">{portraitPlan.blocked || `No connected platform with enough credits has ${imgModel.name}. Pick another portrait model.`}</p>}
            </div>
            {zoom?.portraitUrl && (
              <div role="dialog" aria-label={`${zoom.name} portrait`} onClick={() => setZoom(null)} className="fixed inset-0 z-50 bg-black/85 grid place-items-center p-4 cursor-zoom-out">
                <figure className="flex flex-col items-center gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={zoom.portraitUrl} alt={zoom.name} className="max-h-[84vh] max-w-full rounded-16" />
                  <figcaption className="text-14 font-semibold">{zoom.name} · {zoom.role}</figcaption>
                </figure>
              </div>
            )}
            <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
              {inEpisode.map((c) => {
                const vpf = aPfs.find((p) => p.id === c.voicePf) || aPfs[0];
                const vkey = vpf ? `${vpf.id}|${hasAccents(vpf) ? c.accent || "" : ""}` : "";
                const vlist = voices[vkey] || [];
                return (
                  <div key={c.id} className={card}>
                    <div className="flex gap-3">
                      <button type="button" disabled={!c.portraitUrl} onClick={() => setZoom(c)} aria-label={c.portraitUrl ? `See ${c.name} full size` : `${c.name} has no portrait yet`} className="w-36 aspect-[3/4] rounded-10 overflow-hidden bg-black/30 shrink-0 grid place-items-center enabled:cursor-zoom-in" style={{ outline: `2px solid ${c.color}` }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {c.portraitUrl ? <img src={c.portraitUrl} alt={c.name} className={`w-full h-full object-cover ${making === c.id ? "opacity-40 animate-pulse" : ""}`} /> : making === c.id ? <span className="text-12 text-w60 animate-pulse text-center px-2">Making the portrait…</span> : <span className="text-24 font-bold" style={{ color: c.color }}>{c.name[0]}</span>}
                      </button>
                      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                        <input aria-label="Name" value={c.name} onChange={(e) => rename(c, e.target.value)} className="bg-transparent outline-none text-16 font-bold" />
                        <input aria-label="Role" value={c.role} onChange={(e) => patchCast(c.id, { role: e.target.value })} placeholder="Role, e.g. the heroine" className="h-7 rounded-6 bg-black/20 px-2 text-12 outline-none" />
                        <span className="flex items-center gap-2">
                          <span className={`text-[11px] ${c.portraitUrl ? "text-lime" : "text-w40"}`}>{c.portraitUrl ? "✓ Face locked" : "No portrait yet"}</span>
                          <button hidden={!ep?.scenes.length} onClick={() => removeFromEpisode(c)} className="ml-auto text-[11px] text-w40 hover:text-white">Remove</button>
                        </span>
                      </div>
                    </div>
                    <textarea aria-label="Look" value={c.face} onChange={(e) => patchCast(c.id, { face: e.target.value })} placeholder="Looks: age, skin tone, hair, features, e.g. late 20s, dark skin, short natural hair, warm brown eyes" className="h-16 rounded-8 bg-black/20 p-2 text-12 outline-none resize-y" />
                    <input aria-label="Outfit" value={outfitOf(c)} onChange={(e) => patchCast(c.id, wear(c, e.target.value))} placeholder="Outfit, e.g. kente-print blouse, gold hoops" className="h-8 rounded-8 bg-black/20 px-2 text-12 outline-none" />
                    <button disabled={!!busy || (st.liveRenders && !portraitBy)} onClick={() => (st.liveRenders ? makePortrait(c) : st.set({ liveRenders: true }))} className="h-9 rounded-8 bg-white text-dark text-12 font-bold disabled:opacity-50">
                      {making === c.id ? "Working…" : st.liveRenders ? `${c.portraitUrl ? "New portrait" : "Make portrait"} · ~${portraitPrice} ${unitOf(portraitBy)}` : "Switch Live on to make it"}
                    </button>
                    {castErr[c.id] && <p className="text-12 text-[#ff5c9a]">{castErr[c.id]}</p>}
                    <label className="flex items-center gap-2 text-12">
                      <span className="text-w60">Accent</span>
                      <Select label={`${c.name}'s accent`} value={c.accent || ""} onChange={(v) => setAccent(c, v)} options={ACCENT_OPTIONS} className="text-12 flex-1 min-w-0" />
                    </label>
                    {aPfs.length ? (
                      <div className="flex items-center gap-1.5">
                        <Select label="Voice platform" value={c.voicePf || aPfs[0].id} onChange={(v) => patchCast(c.id, { voicePf: v, voiceId: "" })} options={aPfs.map((p) => ({ id: p.id, label: p.name }))} className="text-12 w-24" />
                        <Select label="Voice" value={c.voiceId || ""} onChange={(v) => patchCast(c.id, { voicePf: c.voicePf || aPfs[0].id, voiceId: v, voiceLabel: vlist.find((x) => x.id === v)?.name })} options={[{ id: "", label: !voices[vkey] ? "Loading voices…" : vlist.length ? "Pick a voice…" : "No voices found" }, ...(c.voiceId && !vlist.some((v) => v.id === c.voiceId) ? [{ id: c.voiceId, label: c.voiceLabel || "Current voice" }] : []), ...vlist.map((v) => ({ id: v.id, label: `${v.name}${v.gender ? ` · ${v.gender}` : ""}` }))]} className="text-12 flex-1 min-w-0" />
                        <button aria-label="Play voice sample" onClick={() => play(vlist.find((v) => v.id === c.voiceId)?.preview)} className="w-8 h-8 rounded-6 bg-w10">▶</button>
                      </div>
                    ) : (
                      <p className="text-12 text-w50">Connect Flick or PixVerse in Settings for real voices.</p>
                    )}
                  </div>
                );
              })}
              <button onClick={() => addCharacter()} className="rounded-16 border border-dashed border-w10 min-h-[200px] text-14 text-w50 hover:text-white hover:border-w20">+ Add character</button>
            </div>
            <button onClick={() => setStep(ep?.scenes.length ? 2 : 0)} className="self-end h-10 px-5 rounded-10 bg-lime text-dark font-bold">{ep?.scenes.length ? "Storyboard →" : "← Write the story"}</button>
          </section>
        )}

        {/* ---------------- 3 · Storyboard ---------------- */}
        {step === 2 && ep && (
          <section className="flex flex-col gap-3">
            <p className="text-13 text-w60">Every scene with its lines and shots. Change anything: the words, what each shot shows, how long it lasts, who's in it.</p>
            <div className="flex flex-wrap items-center gap-2 text-12">
              <span className="text-w60">Aspect ratio</span>
              {DRAMA_SHAPES.map(({ id, label, hint }) => (
                <button key={id} title={hint} aria-pressed={aspect === id} onClick={() => patchEp({ aspect: id })} className={pill(aspect === id)}>{label}</button>
              ))}
              {filmShape(aspect) !== aspect && <span className="w-full text-w50">Stills and shots are made {filmShape(aspect)} and cropped to {aspect}, so keep the action near the middle.</span>}
            </div>
            <div className="flex flex-wrap gap-2 text-12">
              <button disabled={!!busy || !noStill} onClick={makeAllStills} className="h-8 px-3 rounded-8 bg-lime text-dark font-bold disabled:opacity-40">{noStill ? `Make ${noStill} still${noStill > 1 ? "s" : ""} · ${st.liveRenders ? `~${Math.round(noStill * stillPrice)} credits` : "Live off"}` : "All stills made ✓"}</button>
              <button onClick={() => downloadText("storyboard.html", storyboardHtml({ ...ep, aspect }), "text/html")} title="Open the file and print it, or save it as a PDF" className="h-8 px-3 rounded-8 bg-w10 font-semibold">Download storyboard (print or PDF)</button>
              <button onClick={() => downloadText("shot-list.csv", shotListCsv(ep), "text/csv")} className="h-8 px-3 rounded-8 bg-w10 font-semibold">Download shot list (Excel, Sheets)</button>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-12 text-w60">Colour look for the whole episode. A still is checked cheaply, then filmed as the first frame.</span>
              <PalettePicker value={ep.palette} onChange={(v) => patchEp({ palette: v })} />
            </div>
            {ep.scenes.map((sc, si) => (
              <div key={sc.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-7 h-7 rounded-full bg-w10 grid place-items-center text-12 font-bold">{si + 1}</span>
                  <input aria-label="Scene title" value={sc.title} onChange={(e) => setScene(sc.id, { title: e.target.value })} className="flex-1 min-w-[200px] bg-transparent outline-none text-15 font-bold" />
                  <span className="text-[11px] rounded-full bg-w10 px-2 py-0.5">{sc.emotion}</span>
                  <span className="text-[11px] text-w50">{sc.location}</span>
                </div>
                <p className="text-12 text-w60">{sc.summary}</p>
                <div className="flex flex-col gap-1">
                  {sc.dialogue.map((l, i) => (
                    <div key={i} className="flex items-center gap-2 text-12">
                      <select aria-label="Who speaks" value={inEpisode.find((c) => c.name.toLowerCase() === l.character.toLowerCase())?.name || l.character} onChange={(e) => setScene(sc.id, { dialogue: sc.dialogue.map((d, k) => (k === i ? { ...d, character: e.target.value, voiceUrl: undefined, voiceSeconds: undefined } : d)) })} className="w-24 shrink-0 h-7 rounded-6 bg-black/20 px-1 font-bold outline-none" style={{ color: st.cast.find((c) => c.name.toLowerCase() === l.character.toLowerCase())?.color }}>
                        {!inEpisode.some((c) => c.name.toLowerCase() === l.character.toLowerCase()) && <option value={l.character}>{l.character}</option>}
                        {inEpisode.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                      </select>
                      <input aria-label="Line" value={l.line} onChange={(e) => setScene(sc.id, { dialogue: sc.dialogue.map((d, k) => (k === i ? { ...d, line: e.target.value, voiceUrl: undefined, voiceSeconds: undefined } : d)) })} className="flex-1 h-7 rounded-6 bg-black/20 px-2 outline-none" />
                      {l.voiceUrl && <button onClick={() => play(l.voiceUrl)} className="text-lime">▶</button>}
                      <button aria-label="Remove line" onClick={() => setScene(sc.id, { dialogue: sc.dialogue.filter((_, k) => k !== i) })} className="text-w40 hover:text-white">✕</button>
                    </div>
                  ))}
                  <button onClick={() => setScene(sc.id, { dialogue: [...sc.dialogue, { character: inEpisode[0]?.name || "NARRATOR", line: "" }] })} className="self-start text-12 text-lime">+ Line</button>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {sc.shots.map((sp, k) => (
                    <div key={sp.id} className="rounded-12 bg-black/20 p-2 flex flex-col gap-1.5">
                      <div className="relative rounded-8 overflow-hidden bg-black/40" style={{ aspectRatio: aspect.replace(":", "/"), ...(wide ? { width: "100%" } : { height: 300, maxWidth: "100%", alignSelf: "center" }) }}>
                        {sp.videoUrl ? <video src={sp.videoUrl} loop playsInline controls onMouseEnter={(e) => hoverPlay(e.currentTarget)} onMouseLeave={(e) => e.currentTarget.pause()} className="w-full h-full object-cover" /> : sp.stillUrl ? <img src={sp.stillUrl} alt={`Still for shot ${k + 1}`} className="w-full h-full object-cover" /> : <span className="absolute inset-0 grid place-items-center text-[11px] text-w40">{sp.status === "working" ? "Shooting…" : `Shot ${k + 1}`}</span>}
                      </div>
                      <MentionBox aria-label="Shot description" value={sp.description} onValue={(v) => setShot(sc.id, sp.id, { description: v, videoUrl: undefined })} onPick={(x) => {
                        if (x.kind === "cast") {
                          if (!sp.characters.some((n) => n.toLowerCase() === x.name.toLowerCase())) setShot(sc.id, sp.id, { characters: [...sp.characters, x.name] });
                        } else setShot(sc.id, sp.id, { refIds: [...new Set([...(sp.refIds || []), x.id])] });
                      }} placeholder="What we see. Type @ to add a character, place or prop." className="w-full h-14 rounded-6 bg-black/20 p-1.5 text-[11px] leading-4 outline-none resize-y" />
                      <div className="flex items-center gap-1 text-[11px]">
                        <input aria-label="Shot type" value={sp.shotType} onChange={(e) => setShot(sc.id, sp.id, { shotType: e.target.value })} className="w-20 h-6 rounded-[4px] bg-black/20 px-1 outline-none" />
                        <input aria-label="Camera move" value={sp.movement} onChange={(e) => setShot(sc.id, sp.id, { movement: e.target.value })} className="flex-1 min-w-0 h-6 rounded-[4px] bg-black/20 px-1 outline-none" />
                        <select aria-label="Shot length" value={nearest(sp.duration, durationOptions(model))} onChange={(e) => setShot(sc.id, sp.id, { duration: Number(e.target.value) })} className="h-6 rounded-[4px] bg-black/20 outline-none">
                          {durationOptions(model).map((d) => <option key={d} value={d}>{d}s</option>)}
                        </select>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {inEpisode.map((c) => {
                          const on = sp.characters.map((x) => x.toLowerCase()).includes(c.name.toLowerCase());
                          return <button key={c.id} onClick={() => setShot(sc.id, sp.id, { characters: on ? sp.characters.filter((x) => x.toLowerCase() !== c.name.toLowerCase()) : [...sp.characters, c.name] })} className={`h-6 px-2 rounded-full text-[10px] font-semibold ${on ? "text-dark" : "bg-w5 text-w50"}`} style={on ? { background: c.color } : undefined}>{c.name}</button>;
                        })}
                      </div>
                      {sp.characters.map((n) => (
                        <ActingPicker key={n} name={n} value={sp.acting?.[n]} onChange={(a) => setShot(sc.id, sp.id, { acting: { ...(sp.acting || {}), [n]: a as { emotion: string; level: number } } })} />
                      ))}
                      <button disabled={!!busy || !sp.description.trim()} onClick={async () => (setBusy("Making the still…"), await makeStill(sc, sp), setBusy(""))} className="self-start h-7 px-2 rounded-6 bg-w10 text-[11px] font-semibold disabled:opacity-50">{sp.stillUrl ? "Redo still" : "Make still"} · {st.liveRenders ? `${stillPrice} credits` : "Live off"}</button>
                      <div className="flex items-center gap-1">
                        <button disabled={!!busy} onClick={async () => (setBusy("Shooting this shot…"), await shootOne(sc, sp), setBusy(""))} className="h-7 px-2 rounded-6 bg-w10 text-[11px] font-semibold disabled:opacity-50">{sp.videoUrl ? "Reshoot" : "Shoot"} · {st.liveRenders ? `${shotPrice} ${shotUnit}` : "Live off"}</button>
                        {sp.error && <span className="text-[10px] text-[#ff5c9a] truncate" title={sp.error}>{sp.error}</span>}
                        <button aria-label="Remove shot" onClick={() => setScene(sc.id, { shots: sc.shots.filter((x) => x.id !== sp.id) })} className="ml-auto text-w40 hover:text-white text-12">✕</button>
                      </div>
                    </div>
                  ))}
                  <button onClick={() => setScene(sc.id, { shots: [...sc.shots, { id: uid("sp"), description: "", shotType: "Medium", movement: "Static", duration: 5, characters: [] }] })} className="rounded-12 border border-dashed border-w10 min-h-[120px] text-12 text-w50 hover:text-white">+ Add shot</button>
                </div>
              </div>
            ))}
            <button onClick={() => setStep(3)} className="self-end h-10 px-5 rounded-10 bg-lime text-dark font-bold">Shoot →</button>
          </section>
        )}

        {/* ---------------- 4 · Shoot ---------------- */}
        {step === 3 && ep && (
          <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-4">
            <section className={card}>
              <h2 className="text-18 font-bold">How should it look?</h2>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                {STYLES.map((s) => (
                  <button key={s.id} onClick={() => patchEp({ style: s.id })} title={s.prompt} className={`text-left rounded-8 p-2 text-12 font-semibold ${style.id === s.id ? "bg-white text-dark" : "bg-w5 hover:bg-w10"}`}>{s.name}</button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-12">
                <span className="text-w60">Aspect ratio</span>
                {DRAMA_SHAPES.map(({ id, label, hint }) => (
                  <button key={id} title={hint} aria-pressed={aspect === id} onClick={() => patchEp({ aspect: id })} className={pill(aspect === id)}>{label}</button>
                ))}
                {filmShape(aspect) !== aspect && <span className="w-full text-w50">Shots are filmed {filmShape(aspect)} and cropped to {aspect} in the finished episode, so keep the action near the middle.</span>}
              </div>
              <div className="grid sm:grid-cols-2 gap-2 text-12">
                <label className="flex flex-col gap-1">
                  <span className="text-w60">Video model</span>
                  <Select label="Video model" value={st.modelId} onChange={(v) => st.set({ modelId: v })} options={videoModels.map((m) => ({ id: m.id, label: m.name }))} className="text-12" />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-w60">Resolution</span>
                  <Select label="Resolution" value={nearestRes(st.settings.resolution, resolutionOptions(model))} onChange={(v) => st.set({ settings: { ...st.settings, resolution: v } })} options={resolutionOptions(model)} className="text-12" />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-w60">Portrait model</span>
                  <Select label="Portrait model" value={st.imageModelId} onChange={(v) => st.set({ imageModelId: v })} options={imageModels.map((m) => ({ id: m.id, label: m.name }))} className="text-12" />
                </label>
                <label className="flex items-center gap-2 mt-5">
                  <input type="checkbox" checked={chain} onChange={(e) => setChain(e.target.checked)} className="accent-[#8db600]" /> Each shot continues from the last frame of the one before
                </label>
              </div>
              <div className="rounded-12 bg-black/20 p-3 flex flex-col gap-2">
                <p className="text-12 font-semibold">Pay with</p>
                <PayWith modelId={st.modelId} />
              </div>
              <div className="flex flex-wrap gap-2">
                <button disabled={!!busy || !todoShots.length} onClick={shootAll} className="h-11 px-5 rounded-12 bg-lime text-dark font-bold disabled:opacity-40">
                  {todoShots.length ? `Shoot ${todoShots.length} shot${todoShots.length > 1 ? "s" : ""} · ${st.liveRenders ? `~${todoShots.length * shotPrice} ${shotUnit}` : "Live off"}` : "All shots done ✓"}
                </button>
                <button disabled={!!busy || !todoLines.length} onClick={recordAll} className="h-11 px-5 rounded-12 bg-white text-dark font-bold disabled:opacity-40">
                  {todoLines.length ? `Record ${todoLines.length} line${todoLines.length > 1 ? "s" : ""} · ${voiceQ === null ? "…" : `~${voiceQ} cr`}` : "All lines recorded ✓"}
                </button>
              </div>
            </section>
            <aside className={`${card} h-fit`}>
              <p className="text-12 font-semibold text-w50 tracking-wider">PROGRESS</p>
              <p className="text-13">{allShots.length - todoShots.length} of {allShots.length} shots shot</p>
              <div className="h-2 rounded-full bg-w10 overflow-hidden"><div className="h-full bg-lime" style={{ width: `${allShots.length ? ((allShots.length - todoShots.length) / allShots.length) * 100 : 0}%` }} /></div>
              <p className="text-13">{lines.length - todoLines.length} of {lines.length} lines recorded</p>
              <div className="h-2 rounded-full bg-w10 overflow-hidden"><div className="h-full bg-[#7cc4ff]" style={{ width: `${lines.length ? ((lines.length - todoLines.length) / lines.length) * 100 : 0}%` }} /></div>
              <div className="grid grid-cols-4 gap-1 mt-1">
                {allShots.map((s) => (
                  <div key={s.id} className="rounded-4 overflow-hidden bg-black/30" style={{ aspectRatio: aspect.replace(":", "/") }} title={s.description}>
                    {s.videoUrl ? <video src={s.videoUrl} playsInline onMouseEnter={(e) => hoverPlay(e.currentTarget)} onMouseLeave={(e) => e.currentTarget.pause()} className="w-full h-full object-cover" /> : <span className={`block w-full h-full ${s.status === "working" ? "bg-lime/20 animate-pulse" : s.status === "error" ? "bg-[#ff5c9a]/20" : ""}`} />}
                  </div>
                ))}
              </div>
              <button disabled={!allShots.some((s) => s.videoUrl)} onClick={() => setStep(4)} className="h-10 rounded-10 bg-lime text-dark font-bold disabled:opacity-40">Edit & export →</button>
            </aside>
          </div>
        )}

        {/* ---------------- 5 · Edit & export ---------------- */}
        {step === 4 && ep && (
          <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-4">
            <section className={card}>
              <h2 className="text-18 font-bold">Your episode</h2>
              {ep.exportUrl ? (
                <video src={ep.exportUrl} controls className={`rounded-12 bg-black ${tall ? "max-h-[560px] w-auto self-center" : "w-full"}`} />
              ) : (
                <p className="text-13 text-w60">Shots play in storyboard order, each line of dialogue under its scene with captions, and the score underneath. Export makes the MP4 on this computer.</p>
              )}
              <div className="flex flex-wrap items-center gap-1.5 text-12">
                <span className="text-w60">Captions</span>
                {[["none", "None"], ["clean", "Clean"], ["boxed", "Boxed"], ["yellow", "Yellow"], ["pop", "Bold pop"], ["minimal", "Minimal"]].map(([id, label]) => (
                  <button key={id} onClick={() => setCaptions(id)} className={`h-7 px-2 rounded-6 font-semibold ${captions === id ? "bg-white text-dark" : "bg-w5"}`}>{label}</button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <button disabled={!!busy} onClick={exportMp4} className="h-11 px-5 rounded-12 bg-lime text-dark font-bold disabled:opacity-40">Export MP4 (free)</button>
                {ep.exportUrl && <a href={ep.exportUrl} target="_blank" rel="noreferrer" className="h-11 px-5 rounded-12 bg-[#8db60026] text-lime font-semibold flex items-center">Open MP4 ↗</a>}
                <button onClick={toTimeline} className="h-11 px-4 rounded-12 bg-w10 font-semibold">Fine-tune in the timeline</button>
              </div>
            </section>
            <aside className={`${card} h-fit`}>
              <p className="text-12 font-semibold text-w50 tracking-wider">FINISHING</p>
              <button disabled={!!busy} onClick={makeScore} className="h-9 rounded-10 bg-w10 text-12 font-semibold disabled:opacity-50">{ep.musicUrl ? "New score" : "Add a score"} · {st.liveRenders ? "~15–40 cr" : "Live off"}</button>
              {ep.musicUrl && <button onClick={() => play(ep.musicUrl)} className="text-12 text-lime text-left">▶ Play the score</button>}
              <button disabled={!!busy} onClick={nextEpisode} className="h-9 rounded-10 bg-w10 text-12 font-semibold disabled:opacity-50">Write the next episode (free)</button>
              <button onClick={sendToCanvas} className="h-9 rounded-10 bg-w5 text-12 font-semibold">Open the shots on the canvas</button>
            </aside>
          </div>
        )}

        {!ep && step !== 0 && <p className="text-w50">Start a new episode first.</p>}
      </div>
      <Timeline />
    </div>
  );
}
