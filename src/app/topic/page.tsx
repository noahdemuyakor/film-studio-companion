import SiteHeader from "@/components/SiteHeader";
import TopicStudio from "@/components/studio/TopicStudio";

export const metadata = { title: "Topic to Video — Faceless Videos from One Topic | Film Studio Companion" };

export default function Page() {
  return (
    <div className="min-h-screen bg-ink-2">
      <SiteHeader active="topic" promo="app" />
      <main className="pt-2">
        <TopicStudio />
      </main>
    </div>
  );
}
