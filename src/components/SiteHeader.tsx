"use client";
import NextLink from "next/link";
import { useState } from "react";
import { Building, Close, Crown, Logo, Tag } from "./Icons";
import WalletBar from "./WalletBar";
import AutopilotRunner from "./AutopilotRunner";
import { ClaudeButton, ClaudeDialog } from "./ClaudeSignIn";
import { useClaude } from "@/lib/claudeAuth";
import { useHydrated } from "./Hydrate";
import { useStudio } from "@/lib/store";

type Badge = { text: string; tone: "lime" | "gray" };
type Group = "create" | "grow" | "more";
const GROUPS: { id: Group; name: string }[] = [
  { id: "create", name: "Create" },
  { id: "grow", name: "Grow" },
  { id: "more", name: "Library & settings" },
];
const NAV: { label: string; href: string; key: string; badge?: Badge; sep?: boolean; group?: Group }[] = [
  { label: "Explore", href: "/", key: "explore", group: "more" },
  { label: "Image", href: "/ai/image/", key: "image", group: "create" },
  { label: "Video", href: "/ai/video/", key: "video", group: "create" },
  { label: "Audio", href: "/audio/", key: "audio", group: "create" },
  { label: "MCP", href: "/settings/#platforms", key: "platforms", group: "more" },
  { label: "API", href: "/models/", key: "models", sep: true, group: "more" },
  { label: "Cinema Studio", href: "/ai/video/", key: "cinema", group: "create" },
  { label: "Topic Video", href: "/topic/", key: "topic", badge: { text: "New", tone: "lime" }, group: "create" },
  { label: "Autopilot", href: "/autopilot/", key: "autopilot", badge: { text: "New", tone: "lime" }, group: "grow" },
  { label: "AI Coach", href: "/coach/", key: "coach", group: "grow" },
  { label: "Faceless Finder", href: "/faceless-finder/", key: "finder", group: "grow" },
  { label: "Trend Finder", href: "/trend-finder/", key: "trends", group: "grow" },
  { label: "Canvas", href: "/canvas/", key: "canvas", badge: { text: "Top", tone: "lime" }, group: "create" },
  { label: "Short Drama", href: "/short-drama/", key: "drama", badge: { text: "New", tone: "gray" }, group: "create" },
  { label: "Model Hub", href: "/models/", key: "hub", badge: { text: "100+", tone: "gray" }, group: "more" },
  { label: "Prompts", href: "/prompts/", key: "prompts", group: "grow" },
  { label: "Timeline", href: "/short-drama/#timeline", key: "timeline", group: "create" },
  { label: "Vault", href: "/ai/video/#vault", key: "vault", group: "more" },
  { label: "Engine", href: "/settings/", key: "engine", group: "more" },
  { label: "Cookies", href: "/cookie-notice/", key: "cookies", group: "more" },
];

/** Real engine status for the top bar: is Claude connected, and do Generate buttons spend real credits? */
function useEngineStatus() {
  const hydrated = useHydrated();
  const connected = useClaude((s) => s.state === "ready" || s.state === "api");
  const live = useStudio((s) => s.liveRenders);
  return { hydrated, connected, live };
}

function PromoBar({ slim, noLg }: { slim?: boolean; noLg?: boolean }) {
  const [open, setOpen] = useState(true);
  const { hydrated, connected, live } = useEngineStatus();
  if (!open || !hydrated) return null;
  return (
    <>
      <header
        className={`relative hidden md:block overflow-hidden h-10 ${slim ? "lg:h-5" : ""} ${noLg ? "lg:hidden" : ""}`}
        style={{ background: "linear-gradient(90deg,#5f7d00 0%,#8db600 50%,#5f7d00 100%)" }}
      >
        <div className="flex items-center gap-2 h-10 mx-4">
        <div className="flex items-center gap-2 rounded-8 bg-black/80 h-6 px-2 shrink-0">
          <span className={`w-2 h-2 rounded-full ${connected ? "bg-lime" : "bg-pink"}`} />
          <span className="text-12 font-semibold">{connected ? "Claude connected" : "Claude not connected"}</span>
          <span className="text-12 text-w50">·</span>
          <span className="text-12 font-semibold">{live ? "Live: Generate spends credits" : "Preview: no credits spent"}</span>
        </div>
        <p className="text-14 font-semibold truncate">
          {connected
            ? "The Claude Power Engine plans every shot; you choose which platform's credits pay."
            : "Sign in with Claude to switch on the Power Engine. Until then simple offline rules stand in."}
        </p>
        <div className="ml-auto flex items-center gap-3 shrink-0">
          <NextLink href="/settings/" className="rounded-full bg-white text-dark text-12 font-semibold h-6 px-3 flex items-center">
            {connected ? "Engine settings" : "Connect Claude"}
          </NextLink>
          <button aria-label="Close status bar" onClick={() => setOpen(false)} className="text-white/80">
            <Close size={16} />
          </button>
        </div>
        </div>
      </header>
      <header className={`${slim ? "hidden" : "flex"} md:hidden bg-lime text-dark-2 text-14 font-semibold leading-[18px] h-[52px]`}>
        <div className="flex items-start gap-2 mx-3 my-2">
          <Tag size={16} className="mt-0.5 shrink-0" />
          <span>{connected ? `Claude connected · ${live ? "Live renders spend credits" : "Preview mode, no credits spent"}` : "Connect Claude to switch on the live Power Engine"}</span>
        </div>
      </header>
    </>
  );
}

export default function SiteHeader({ active, promo = "none", mobile = "home" }: { active?: string; promo?: "none" | "app" | "slim" | "app-md"; mobile?: "home" | "doc" }) {
  const [menu, setMenu] = useState(false);
  return (
    <div className="relative z-40">
      <ClaudeDialog />
      {promo !== "none" && <PromoBar slim={promo === "slim"} noLg={promo === "app-md"} />}
      {/* desktop / tablet */}
      <header className="hidden lg:flex min-h-9 py-1 items-start gap-2 text-soft bg-ink">
        <NextLink href="/" aria-label="Film Studio Companion home" className="shrink-0 w-5 h-5 ml-4 mt-1.5">
          <Logo size={20} />
        </NextLink>
        <nav className="min-w-0 flex-1" aria-label="Main">
          {/* every link stays visible: the row wraps onto a second line when the window is narrow */}
          <ul className="flex flex-wrap items-center gap-y-0.5 whitespace-nowrap">
            {NAV.map((n) => (
              <li key={n.key} className="flex items-center">
                <NextLink
                  href={n.href}
                  className={`flex items-center gap-1 h-7 px-2 rounded-6 text-14 font-medium transition-colors hover:text-white hover:bg-w5 ${active === n.key ? "text-lime" : "text-w30"}`}
                >
                  {n.label}
                  {n.badge && (
                    <span className={`text-10 font-semibold rounded-6 px-1 leading-[14px] ${n.badge.tone === "lime" ? "bg-[#8db6003d] text-lime" : "bg-w10 text-w50"}`}>
                      {n.badge.text}
                    </span>
                  )}
                </NextLink>
                {n.sep && <span className="mx-1 h-3 w-px bg-w10" />}
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center gap-3 shrink-0 mr-4 mt-0.5">
          <ClaudeButton />
          <AutopilotRunner />
          <WalletBar />
          <NextLink href="/settings/" className="hidden lg:flex items-center gap-1 h-6 text-14 font-medium text-w30 hover:text-white">
            <Building size={13} /> Enterprise
          </NextLink>
          <NextLink href="/settings/#platforms" className="h-6 px-2 rounded-6 text-14 font-semibold text-lime bg-[#8db60026] flex items-center">Platforms</NextLink>
          <NextLink href="/short-drama/" className="h-6 px-2 rounded-6 text-14 font-semibold text-dark-2 bg-lime flex items-center">New project</NextLink>
        </div>
      </header>
      {/* phone */}
      <header className="lg:hidden flex h-[52px] items-center gap-2 bg-ink">
        <button aria-label={menu ? "Close menu" : "Open menu"} aria-expanded={menu} onClick={() => setMenu(!menu)} className="ml-2 w-10 h-10 grid place-items-center rounded-10 hover:bg-w5">
          {menu ? (
            <Close size={20} />
          ) : (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          )}
        </button>
        <NextLink href="/" className="flex items-center gap-2 shrink-0 min-w-0">
          <Logo size={32} />
          <span className="text-18 font-semibold tracking-tight max-[360px]:hidden">FilmStudio</span>
        </NextLink>
        {mobile === "home" ? (
          <div className="ml-auto mr-4 flex items-center gap-2">
            <NextLink href="/canvas/" aria-label="Canvas" className="w-9 h-9 grid place-items-center">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" /></svg>
            </NextLink>
            <NextLink href="/ai/video/" className="h-9 px-3 rounded-10 bg-panel-2 flex items-center gap-1.5 text-14 font-semibold max-[400px]:hidden">
              <Crown size={14} className="text-lime" /> Studio
            </NextLink>
            <NextLink href="/short-drama/" className="h-9 px-2.5 rounded-10 bg-lime text-dark-2 text-14 font-semibold flex items-center">New</NextLink>
          </div>
        ) : (
          <div className="ml-auto mr-4 flex items-center gap-2">
            <NextLink href="/settings/" className="h-9 px-3 rounded-10 bg-white text-dark-2 text-14 font-semibold flex items-center">Settings</NextLink>
            <NextLink href="/short-drama/" className="h-9 px-3 rounded-10 bg-lime text-dark-2 text-14 font-semibold flex items-center">New project</NextLink>
          </div>
        )}
      </header>
      {menu && (
        <div className="lg:hidden fixed inset-x-0 top-[52px] bottom-0 z-50 bg-ink/95 backdrop-blur-xl overflow-y-auto">
          <div className="p-4 flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <WalletBar />
              <ClaudeButton />
          <AutopilotRunner />
              <NextLink href="/settings/#platforms" onClick={() => setMenu(false)} className="h-8 px-3 rounded-8 text-13 font-semibold text-lime bg-[#8db60026] flex items-center">Platforms</NextLink>
            </div>
            {GROUPS.map((g) => (
              <section key={g.id}>
                <p className="text-[11px] font-semibold tracking-wider text-w40 uppercase mb-1.5">{g.name}</p>
                <ul className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
                  {NAV.filter((n) => n.group === g.id).map((n) => (
                    <li key={n.key}>
                      <NextLink href={n.href} onClick={() => setMenu(false)} className={`h-11 px-3 rounded-10 flex items-center gap-1.5 text-14 font-semibold ${active === n.key ? "bg-[#8db60026] text-lime" : "bg-w5 text-white hover:bg-w10"}`}>
                        <span className="truncate">{n.label}</span>
                        {n.badge && <span className={`ml-auto text-10 font-semibold rounded-6 px-1 leading-[14px] ${n.badge.tone === "lime" ? "bg-[#8db6003d] text-lime" : "bg-w10 text-w50"}`}>{n.badge.text}</span>}
                      </NextLink>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
