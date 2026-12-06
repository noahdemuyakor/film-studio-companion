import SiteHeader from "@/components/SiteHeader";
import PromptBuilder from "@/components/studio/PromptBuilder";

export const metadata = { title: "Prompt Builder — Prompts for Flow, Seedance, Kling and more | Film Studio Companion" };

export default function Page() {
  return (
    <div className="min-h-screen bg-ink-2">
      <SiteHeader active="prompts" promo="app" />
      <main>
        <PromptBuilder />
      </main>
    </div>
  );
}
