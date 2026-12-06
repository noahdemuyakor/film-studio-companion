import SiteHeader from "@/components/SiteHeader";
import TrendFinder from "@/components/studio/TrendFinder";

export const metadata = { title: "Trend Finder — Is This YouTube Niche Growing? | Film Studio Companion" };

export default function Page() {
  return (
    <div className="min-h-screen bg-ink-2">
      <SiteHeader active="trends" promo="app" />
      <main>
        <TrendFinder />
      </main>
    </div>
  );
}
