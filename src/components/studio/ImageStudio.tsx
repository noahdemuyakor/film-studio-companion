"use client";
import NextLink from "next/link";
import { liveNow } from "@/lib/live";
import { useState } from "react";
import { modelById, useStudio, usableModels } from "@/lib/store";
import { produceShot } from "@/lib/router";
import MentionBox from "./MentionBox";
import { imageShapes, imageSizes, nearestShape } from "@/lib/adapters";
import { unitOf } from "@/lib/accounts";
import { routeLocal } from "@/lib/bridge";
import type { Shot, PendingJob } from "@/lib/types";
import { uid } from "@/lib/util";
import Scene from "../Scene";
import { At, Book, ChevronR, Close, Diamond, Expand, Grid, Minus, Plus, Spark } from "../Icons";
import { Select } from "../ui";
import { nearestRes, PayWith, RefPicker, resolutionOptions, ShotCard, usePrice, type PickedRef } from "./shared";
import { useHydrated } from "../Hydrate";

/** the offered shape nearest to the picture's own, so an edit keeps its frame */
const shapeOf = (url: string, shapes: string[]) =>
  new Promise<string>((ok) => {
    const i = new Image();
    i.onload = () => ok(nearestShape(`${i.naturalWidth}:${i.naturalHeight}`, shapes));
    i.onerror = () => ok("1:1");
    i.src = url;
  });

export default function ImageStudio() {
  const st = useStudio();
  const hydrated = useHydrated();
  const [text, setText] = useState("");
  const [shape, setAspect] = useState("Auto");
  const [quality, setQuality] = useState("High");
  const [wantRes, setRes] = useState("2K");
  const [batch, setBatch] = useState(1);
  const [banner, setBanner] = useState(true);
  const [busy, setBusy] = useState(false);
  const [refs, setRefs] = useState<PickedRef[]>([]);
  const imageModels = usableModels(st.models, st.platforms, "image");
  const model = modelById(st.models, st.imageModelId);
  // the shapes and sizes the platform that will run it really offers
  const runsOn = st.platforms.find((p) => p.id === routeLocal(model, st.routeMode === "lock" ? "lock" : "cheapest", st.lockPlatform, st.platforms, 0, wantRes).platformId);
  const shapes = imageShapes(model.id, runsOn);
  const aspect = shape === "Auto" || shapes.includes(shape) ? shape : "Auto";
  const sizes = imageSizes(model.id, runsOn, resolutionOptions(model));
  const res = nearestRes(wantRes, sizes);
  const price = usePrice(model, 0, res);

  const [hint, setHint] = useState("");
  const [large, setLarge] = useState(false);
  const [mentionOpen, setMentionOpen] = useState(false);
  const mention = (c: { id: string; name: string }) => {
    setText((t) => `${t}${t && !t.endsWith(" ") ? " " : ""}${c.name} `);
    if (!st.castIds.includes(c.id)) st.set({ castIds: [...st.castIds, c.id] });
    setMentionOpen(false);
  };
  /* ---- edit mode: the first picture is changed as told, like in Gemini and Flow ---- */
  const [editing, setEditing] = useState(false);
  const startEdit = (pic?: PickedRef) => {
    setEditing(true);
    setHint("");
    if (pic) setRefs([pic]);
    setAspect("Auto");
    if (!/nano-banana/.test(st.imageModelId) || st.imageModelId === "nano-banana-pro") {
      const best = imageModels.find((m) => m.id === "nano-banana-3") || imageModels.find((m) => /nano-banana/.test(m.id));
      if (best) st.set({ imageModelId: best.id });
    }
    document.querySelector<HTMLTextAreaElement>('[aria-label="Image prompt"]')?.focus();
  };
  /** a platform can use its own picture directly */
  const nativeOf = (id: string) => {
    const x = useStudio.getState().images.find((s) => s.id === id);
    return x?.nativeId && x.platformId ? { native: { platformId: x.platformId, id: x.nativeId } } : {};
  };
  /** saved with the picture at once, so a reload can still collect it */
  const keep = (id: string) => (pending: PendingJob) => useStudio.getState().update("images", (v) => v.map((x) => (x.id === id ? { ...x, status: "rendering", pending } : x)));
  const applyEdit = async () => {
    const pic = refs[0];
    if (!pic) return setHint("Add the picture to change first: press Reference, or Edit on one of your images.");
    if (!text.trim()) return setHint("Say what to change.");
    setHint("");
    setBusy(true);
    const settings = { ...st.settings, aspect: aspect === "Auto" ? await shapeOf(pic.url, shapes) : aspect, resolution: res, duration: 0 };
    const title = `Edit of ${pic.name || "picture"}`.replace(/^(Edit of )+/, "Edit of ").slice(0, 60);
    const temp: Shot = { id: uid("tmp"), title, prompt: text, compiled: "", continuity: "", modelId: model.id, settings, refIds: [], castIds: [], extendBack: 0, extendForward: 0, status: "rendering", seed: 0, credits: price, createdAt: Date.now() };
    st.update("images", (v) => [temp, ...v]);
    liveNow.add(temp.id);
    const prompt = `Edit the ${refs.length > 1 ? "first attached picture (the others are references for the change)" : "attached picture"}: ${text.trim().replace(/[.\s]+$/, "")}. Keep everything else exactly as it is: the same people and faces, pose, framing, background, light and colours, except where this change needs it.`;
    const shot = await produceShot({ title, prompt, model, settings, cast: [], refs: [], routeMode: st.routeMode, lockId: st.lockPlatform, fast: true, media: refs.map((r, i) => ({ role: "ref" as const, url: r.url, must: i === 0, ...nativeOf(r.id) })), onJob: keep(temp.id) });
    liveNow.delete(temp.id);
    useStudio.getState().update("images", (v) => v.map((x) => (x.id === temp.id ? { ...shot, title } : x)));
    if (shot.resultUrl && !shot.simulated) {
      // carry on from the result, so changes can be asked for one after another
      setRefs([{ id: shot.id, url: shot.resultUrl, name: title }]);
      setText("");
      setHint("");
    } else if (shot.pending) setHint("Still rendering: it will appear here when it's ready.");
    else setHint(shot.error || (shot.simulated ? "Live is off, so nothing was changed. Switch Live on to edit for real." : "No picture came back."));
    setBusy(false);
  };
  const generate = async () => {
    if (editing) return applyEdit();
    if (!text.trim()) {
      setHint("Describe the image first.");
      return;
    }
    setHint("");
    setBusy(true);
    const settings = { ...st.settings, aspect: aspect === "Auto" ? "1:1" : aspect, resolution: res, duration: 0 };
    const temps: Shot[] = Array.from({ length: batch }, (_, k) => ({
      id: uid("tmp"),
      title: `Image ${st.images.length + k + 1}`,
      prompt: text,
      compiled: "",
      continuity: "",
      modelId: model.id,
      settings,
      refIds: st.refIds,
      castIds: st.castIds,
      extendBack: 0,
      extendForward: 0,
      status: "compiling",
      seed: Math.floor(Math.random() * 99999),
      credits: model.cost,
      createdAt: Date.now(),
    }));
    st.update("images", (v) => [...temps, ...v]);
    temps.forEach((t) => liveNow.add(t.id));
    // A locked character joins the image only when the prompt names them or asks for a person; otherwise the prompt's own subject stands alone.
    const wantsPerson = /\b(person|people|man|men|woman|women|girl|boy|child|someone|somebody|character|portrait|face|she|he|her|him|they|actor|actress|model|couple|crowd)\b/i.test(text);
    const cast = st.cast.filter((c) => st.castIds.includes(c.id) && (wantsPerson || new RegExp(`\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)));
    await Promise.all(
      temps.map(async (t) => {
        const shot = await produceShot({ title: t.title, prompt: `${text}${quality === "High" ? ", highly detailed" : ""}`, model, settings, cast, refs: st.vault.filter((r) => st.refIds.includes(r.id)), media: refs.map((r) => ({ role: "ref" as const, url: r.url })), onJob: keep(t.id) });
        liveNow.delete(t.id);
        useStudio.getState().update("images", (v) => v.map((x) => (x.id === t.id ? { ...shot, title: t.title } : x)));
      }),
    );
    setBusy(false);
  };

  const hasImages = hydrated && st.images.length > 0;

  return (
    <div className="relative max-w-app mx-auto min-h-[calc(100vh-112px)] md:min-h-[calc(100vh-84px)] px-4 pb-[150px]">
      <div className="flex justify-end">
        <button type="button" onClick={() => setLarge(!large)} title={large ? "Show a compact grid" : "Show larger images"} className="h-8 px-2.5 rounded-8 border border-w10 text-14 font-semibold flex items-center gap-2">
          <Grid size={14} /> {large ? "Large" : "Grid"}
        </button>
      </div>
      {banner && (
        <aside aria-label="Getting started" className="mx-auto mt-2.5 max-w-[458px] h-[58px] rounded-full bg-panel-2 border border-w5 flex items-center gap-3 p-[10px]">
          <span className="w-[38px] h-[38px] rounded-full bg-w5 grid place-items-center shrink-0">
            <Book size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-14 font-semibold truncate">Don&apos;t know where to start?</span>
            <span className="block text-12 text-w40 truncate">Try a character sheet, then lock it in the vault</span>
          </span>
          <NextLink href="/ai/video/#vault" className="h-9 px-3 rounded-full bg-white text-dark text-12 font-semibold flex items-center shrink-0">
            Learn now
          </NextLink>
          <button aria-label="Close" onClick={() => setBanner(false)} className="w-9 h-9 rounded-full bg-w5 grid place-items-center shrink-0">
            <Close size={16} />
          </button>
        </aside>
      )}
      {hasImages ? (
        <div className={`max-w-app mx-auto mt-6 grid gap-3 ${large ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"}`}>
          {st.images.map((img) => (
            <ShotCard key={img.id} shot={img} onEdit={busy ? undefined : () => startEdit({ id: img.id, url: img.resultUrl!, name: img.title })} onDelete={() => st.update("images", (v) => v.filter((x) => x.id !== img.id))} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center text-center mt-[72px] md:mt-16">
          <div className="flex items-center -space-x-3 h-[90px] md:h-[160px]">
            {["portrait", "dusk", "face", "creator"].map((n, k) => (
              <Scene
                key={n}
                name={n}
                className={`border-[3px] border-[#4b4f55] ${k === 2 ? "rounded-full w-[64px] h-[64px] md:w-[140px] md:h-[140px]" : "rounded-12 w-[62px] h-[56px] md:w-[140px] md:h-[150px]"}`}
                style={{ transform: `rotate(${[-8, 4, 0, 4][k]}deg)` }}
              />
            ))}
          </div>
          <h1 className="mt-4 font-display font-bold uppercase text-20 md:text-36 leading-[1] md:leading-9">
            Start creating with
            <br />
            <span className="text-lime">Film Studio Soul Cinema</span>
          </h1>
          <p className="mt-3 text-16 text-mute max-w-[340px] md:max-w-none">Describe a scene, character, mood or style — and watch it come to life</p>
        </div>
      )}
      <div className="fixed md:absolute bottom-3 md:bottom-[18px] left-3 right-3 md:left-1/2 md:right-auto md:-translate-x-1/2 md:w-[880px] md:max-w-[calc(100%-32px)] z-20">
        <form aria-label="Prompt" onSubmit={(e) => (e.preventDefault(), generate())} className="rounded-16 bg-[#2a3136] border border-w5 p-[10px] flex gap-3 shadow-2xl">
          <div className="flex-1 min-w-0 flex flex-col gap-3">
          <MentionBox aria-label="Image prompt" value={text} onValue={(v) => {
            setText(v);
            if (hint) setHint("");
          }} onPick={(x) => {
            if (x.kind === "cast") {
              if (!st.castIds.includes(x.id)) st.set({ castIds: [...st.castIds, x.id] });
            } else if (!st.refIds.includes(x.id)) st.set({ refIds: [...st.refIds, x.id] });
          }} placeholder={editing ? "What should change? e.g. make the shirt red, put her in a market at sunset" : "Describe the scene you imagine. Type @ to add a character or place."} className="w-full h-10 bg-transparent resize-none outline-none text-14 px-1.5 pt-1 placeholder:text-w50" />
          {hint && <p className="text-12 text-[#ff5c9a] px-1.5">{hint}</p>}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button type="button" aria-pressed={editing} onClick={() => (editing ? (setEditing(false), setRefs([]), setHint("")) : startEdit())} title="Change a picture by saying what you want" className={`h-8 px-2.5 rounded-8 text-14 font-semibold ${editing ? "bg-white text-dark" : "bg-w5"}`}>
              {editing ? "Editing ✕" : "Edit a picture"}
            </button>
            <RefPicker refs={refs} onChange={setRefs} imagesOnly />
            <div className="relative">
              <button type="button" aria-label="Mention a cast member" title="Add a cast member to the prompt" aria-expanded={mentionOpen} onClick={() => setMentionOpen(!mentionOpen)} className="w-8 h-8 rounded-8 bg-w5 grid place-items-center">
                <At size={14} />
              </button>
              {mentionOpen && (
                <div className="absolute bottom-10 left-0 w-[220px] rounded-12 bg-pop border border-w10 p-1.5 shadow-2xl z-30">
                  {st.cast.length === 0 ? (
                    <p className="text-12 text-w50 p-2">
                      No cast yet. Add characters in the{" "}
                      <NextLink href="/ai/video/#vault" className="text-lime underline">vault</NextLink>.
                    </p>
                  ) : (
                    st.cast.map((c) => (
                      <button type="button" key={c.id} onClick={() => mention(c)} className="w-full text-left h-8 px-2 rounded-8 text-12 font-semibold hover:bg-w10 flex items-center gap-2">
                        @{c.name}
                        {st.castIds.includes(c.id) && <span className="ml-auto text-[10px] text-lime">locked</span>}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
            <div className="h-8 px-2.5 rounded-8 bg-w5 flex items-center gap-1.5 text-14 font-semibold">
              <Spark size={14} className="text-lime" />
              <Select label="Image model" value={st.imageModelId} onChange={(v) => st.set({ imageModelId: v })} options={imageModels.map((m) => ({ id: m.id, label: m.name }))} className="w-auto" />
              <ChevronR size={12} />
            </div>
            <div className="h-8 px-2.5 rounded-8 bg-w5 flex items-center gap-1.5">
              <Expand size={14} />
              <Select label="Shape" value={aspect} onChange={setAspect} options={[{ id: "Auto", label: editing ? "Same shape" : "Auto" }, ...shapes]} className="w-auto" />
            </div>
            <button type="button" onClick={() => setQuality(quality === "High" ? "Draft" : "High")} className="h-8 px-2.5 rounded-8 bg-w5 text-14 font-semibold flex items-center gap-1.5">
              <Diamond size={14} /> {quality}
            </button>
            <div className="h-8 px-2.5 rounded-8 bg-w5 flex items-center gap-1.5">
              <Diamond size={14} />
              <Select label="Size" value={res} onChange={setRes} options={sizes} className="w-auto" />
            </div>
            <div className="h-8 px-2 rounded-8 bg-w5 text-14 font-semibold flex items-center gap-2">
              <button type="button" aria-label="Fewer" onClick={() => setBatch(Math.max(1, batch - 1))} className="text-w50">
                <Minus size={12} />
              </button>
              {batch}/4
              <button type="button" aria-label="More" onClick={() => setBatch(Math.min(4, batch + 1))}>
                <Plus size={12} />
              </button>
            </div>
            <PayWith modelId={st.imageModelId} />
          </div>
          </div>
          <aside className="shrink-0 w-[92px] md:w-[120px] flex flex-col gap-1.5">
          <button type="submit" disabled={busy} className="btn-lime flex-1 rounded-12 text-12 font-bold flex flex-col items-center justify-center gap-1 disabled:opacity-60">
            {busy ? "WORKING…" : !st.liveRenders ? "PREVIEW" : editing ? "EDIT" : "GENERATE"}
            <span className="flex items-center gap-1">{st.liveRenders ? <><Spark size={12} /> {price * (editing ? 1 : batch)} {unitOf(runsOn)}</> : "free"}</span>
          </button>
          </aside>
        </form>
      </div>
    </div>
  );
}
