/** The whole studio as one page, for the claude.ai artifact. Build: node artifact/build.mjs <esbuild> <out folder> */
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Hydrate from "../src/components/Hydrate";
import CookieBanner from "../src/components/Cookies";
import { onShow } from "./next";
import P0 from "../src/app/page";
import P1 from "../src/app/ai/image/page";
import P2 from "../src/app/ai/video/page";
import P3 from "../src/app/audio/page";
import P4 from "../src/app/autopilot/page";
import P5 from "../src/app/canvas/page";
import P6 from "../src/app/coach/page";
import P7 from "../src/app/cookie-notice/page";
import P8 from "../src/app/faceless-finder/page";
import P9 from "../src/app/models/page";
import P10 from "../src/app/prompts/page";
import P11 from "../src/app/settings/page";
import P12 from "../src/app/short-drama/page";
import P13 from "../src/app/topic/page";
import P14 from "../src/app/trend-finder/page";

const PAGES: Record<string, React.ComponentType> = {
  "home": P0,
  "ai-image": P1,
  "ai-video": P2,
  "audio": P3,
  "autopilot": P4,
  "canvas": P5,
  "coach": P6,
  "cookie-notice": P7,
  "faceless-finder": P8,
  "models": P9,
  "prompts": P10,
  "settings": P11,
  "short-drama": P12,
  "topic": P13,
  "trend-finder": P14,
};
const fromHash = () => (location.hash.startsWith("#page-") ? location.hash.slice(6) : null);

function App() {
  const [page, setPage] = useState(fromHash() || "home");
  useEffect(() => {
    onShow((p, anchor) => {
      setPage(p);
      window.scrollTo(0, 0);
      if (anchor) setTimeout(() => document.getElementById(anchor)?.scrollIntoView(), 100);
    });
    const sync = () => {
      const p = fromHash();
      if (p) setPage(p);
      else if (!location.hash) setPage("home");
    };
    addEventListener("hashchange", sync);
    addEventListener("popstate", sync);
    return () => {
      removeEventListener("hashchange", sync);
      removeEventListener("popstate", sync);
    };
  }, []);
  const Page = PAGES[page] || PAGES.home;
  return (
    <>
      <Hydrate />
      <CookieBanner />
      <Page key={page} />
    </>
  );
}

// the artifact's frame blocks alert, confirm and prompt: show a note, and confirm with a second click
function toast(text: string) {
  const d = document.createElement("div");
  d.textContent = text;
  d.style.cssText = "position:fixed;z-index:99;left:50%;bottom:24px;transform:translateX(-50%);max-width:90vw;background:#fff;color:#1b2024;padding:10px 16px;border-radius:10px;font-weight:600";
  document.body.append(d);
  setTimeout(() => d.remove(), 5000);
}
const asked: Record<string, number> = {};
window.alert = (t) => toast(String(t));
window.confirm = (t = "") => {
  if (Date.now() - (asked[t] || 0) < 5000) return delete asked[t];
  asked[t] = Date.now();
  toast(t + " Click again to confirm.");
  return false;
};
window.prompt = (_t, d) => d || "";
createRoot(document.getElementById("root")!).render(<App />);
