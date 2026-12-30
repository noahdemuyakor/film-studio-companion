"use client";
import NextLink from "next/link";
import { useEffect, useState } from "react";
import * as I from "./Icons";

type Item = { label: string; href: string; icon: keyof typeof I; keys: string[] };
/** Every page, once each, in the order people work: make something, keep it, grow it. */
export const SIDE_GROUPS: { name: string; items: Item[] }[] = [
  {
    name: "Create",
    items: [
      { label: "Home", href: "/", icon: "Grid", keys: ["explore"] },
      { label: "Short Drama", href: "/short-drama/", icon: "Book", keys: ["drama"] },
      { label: "Canvas", href: "/canvas/", icon: "Frame", keys: ["canvas"] },
      { label: "Image", href: "/ai/image/", icon: "Image", keys: ["image"] },
      { label: "Video", href: "/ai/video/", icon: "Film", keys: ["video", "cinema"] },
      { label: "Audio", href: "/audio/", icon: "Music", keys: ["audio"] },
      { label: "Topic Video", href: "/topic/", icon: "Spark", keys: ["topic"] },
      { label: "Timeline", href: "/short-drama/#timeline", icon: "Sliders", keys: ["timeline"] },
    ],
  },
  {
    name: "Library",
    items: [
      { label: "Vault", href: "/ai/video/#vault", icon: "Folder", keys: ["vault"] },
      { label: "Prompts", href: "/prompts/", icon: "TextT", keys: ["prompts"] },
      { label: "Model Hub", href: "/models/", icon: "Layout", keys: ["models", "hub"] },
    ],
  },
  {
    name: "Grow",
    items: [
      { label: "Autopilot", href: "/autopilot/", icon: "Rerun", keys: ["autopilot"] },
      { label: "AI Coach", href: "/coach/", icon: "Brain", keys: ["coach"] },
      { label: "Faceless Finder", href: "/faceless-finder/", icon: "Search", keys: ["finder"] },
      { label: "Trend Finder", href: "/trend-finder/", icon: "Bars", keys: ["trends"] },
    ],
  },
  {
    name: "Set up",
    items: [
      { label: "Platforms", href: "/settings/#platforms", icon: "Link", keys: ["platforms"] },
      { label: "Settings", href: "/settings/", icon: "Settings", keys: ["engine"] },
      { label: "Cookies", href: "/cookie-notice/", icon: "Lock", keys: ["cookies"] },
    ],
  },
];

const KEY = "fsc-side-min";
const WKEY = "fsc-side-w";
const ICONS = 56, NARROWEST = 160, DEFAULT = 200, WIDEST = 360;
const clamp = (w: number) => Math.min(WIDEST, Math.max(NARROWEST, Math.round(w)));

/** The links themselves, shared by the desktop panel and the phone drawer. */
export function SideLinks({ active, min, onPick }: { active?: string; min?: boolean; onPick?: () => void }) {
  return (
    <>
      {SIDE_GROUPS.map((g) => (
        <section key={g.name} aria-label={g.name} className="mb-2">
          {min ? <div className="mx-2 mb-1 h-px bg-w10" /> : <p className="px-3 mb-0.5 text-[10px] font-semibold tracking-wider text-w40 uppercase">{g.name}</p>}
          <ul>
            {g.items.map((n) => {
              const Icon = I[n.icon] as (p: { size?: number; className?: string }) => React.ReactNode;
              const on = !!active && n.keys.includes(active);
              return (
                <li key={n.label}>
                  <NextLink
                    href={n.href}
                    onClick={onPick}
                    title={min ? n.label : undefined}
                    aria-label={n.label}
                    aria-current={on ? "page" : undefined}
                    className={`flex items-center gap-2.5 rounded-8 text-14 font-medium h-11 lg:h-8 ${min ? "justify-center mx-1" : "mx-2 px-2"} ${on ? "bg-[#8db60026] text-lime" : "text-w60 hover:bg-w5 hover:text-white"}`}
                  >
                    <Icon size={16} className="shrink-0" />
                    {!min && <span className="truncate">{n.label}</span>}
                  </NextLink>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}

/** Desktop side panel. Drag its edge to any width, or narrow it to icons; it remembers both. */
export default function SideNav({ active }: { active?: string }) {
  const [min, setMin] = useState(false);
  const [width, setWidth] = useState(DEFAULT);
  useEffect(() => {
    try {
      setMin(localStorage.getItem(KEY) === "1");
      const w = Number(localStorage.getItem(WKEY));
      if (w) setWidth(clamp(w));
    } catch {}
  }, []);
  // the page's left padding follows the same number (globals.css)
  useEffect(() => {
    document.documentElement.style.setProperty("--side-w", `${min ? ICONS : width}px`);
  }, [min, width]);
  const save = (isMin: boolean, w: number) => {
    setMin(isMin);
    setWidth(w);
    try {
      localStorage.setItem(KEY, isMin ? "1" : "0");
      localStorage.setItem(WKEY, String(w));
    } catch {}
  };
  const toggle = () => save(!min, width);
  /** dragging well inside the narrowest width snaps to icons */
  const to = (x: number) => (x < (ICONS + NARROWEST) / 2 ? save(true, width) : save(false, clamp(x)));
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const move = (m: PointerEvent) => to(m.clientX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.body.style.cursor = document.body.style.userSelect = "";
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };
  return (
    <aside id="side-nav" data-min={min} className="hidden lg:flex fixed left-0 top-0 bottom-0 z-40 flex-col bg-ink border-r border-w10">
      <div className={`h-12 shrink-0 flex items-center gap-2 ${min ? "justify-center" : "pl-4 pr-2"}`}>
        {!min && (
          <NextLink href="/" aria-label="Film Studio Companion home" className="flex items-center gap-2 min-w-0 mr-auto">
            <I.Logo size={22} />
            <span className="text-14 font-semibold truncate">FilmStudio</span>
          </NextLink>
        )}
        <button aria-label={min ? "Widen menu" : "Narrow menu"} title={min ? "Widen menu" : "Narrow menu"} onClick={toggle} className="w-8 h-8 rounded-8 grid place-items-center text-w50 hover:bg-w5 hover:text-white">
          <I.Panel size={16} />
        </button>
      </div>
      <nav aria-label="Main" className="flex-1 min-h-0 overflow-y-auto thin-scroll pb-2">
        <SideLinks active={active} min={min} />
      </nav>
      <div className="shrink-0 p-2 border-t border-w10">
        <NextLink href="/short-drama/" aria-label="New project" title="New project" className="h-9 rounded-8 bg-lime text-dark-2 text-14 font-semibold flex items-center justify-center gap-1.5">
          <I.Plus size={14} />
          {!min && "New project"}
        </NextLink>
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Menu width"
        aria-valuemin={ICONS}
        aria-valuemax={WIDEST}
        aria-valuenow={min ? ICONS : width}
        tabIndex={0}
        title="Drag to resize. Double-click to reset."
        onPointerDown={drag}
        onDoubleClick={() => save(false, DEFAULT)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          if (e.key === "ArrowRight") save(false, min ? NARROWEST : clamp(width + 16));
          else if (!min) width <= NARROWEST ? save(true, width) : save(false, clamp(width - 16));
        }}
        className="absolute top-0 bottom-0 -right-1 w-2 cursor-col-resize touch-none hover:bg-lime/40 focus-visible:bg-lime/60 outline-none"
      />
    </aside>
  );
}
