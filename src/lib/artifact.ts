"use client";
/** Inside a claude.ai artifact, Claude answers directly (window.claude) instead of through the local bridge. Everywhere else this does nothing. */
type Sample = (prompt: string, opts: { modelTier: string; cache: boolean }) => Promise<{ text: string; truncated?: boolean }>;
type Downloads = { save(f: { filename: string; data: Blob }): Promise<unknown> };
type ClaudePage = { use(name: "sample"): Promise<Sample | null>; use(name: "downloads"): Promise<Downloads | null> };
const page = () => (typeof window === "undefined" ? undefined : (window as unknown as { claude?: ClaudePage }).claude);

export const inArtifact = () => typeof page()?.use === "function";
export const artifactClaude = async () => (inArtifact() ? await page()!.use("sample") : null);
export const artifactDownloads = async () => (inArtifact() ? await page()!.use("downloads") : null);

const WHY: Record<string, string> = {
  not_granted: "Claude wasn't allowed for this page. Reload and allow it to power the engine.",
  rate_limited: "Claude's usage limit is reached for now. Try again later.",
};

export async function askArtifact(sample: Sample, system: string, user: string, model: string): Promise<string> {
  try {
    const r = await sample(`${system}\n\n---\n\n${user}`, { modelTier: model.includes("opus") ? "complex" : "default", cache: false });
    if (r.truncated) throw { message: "The answer was cut off. Try a shorter request." };
    return r.text;
  } catch (e) {
    const x = e as { code?: string; message?: string };
    throw new Error(WHY[x.code || ""] || x.message || "Claude couldn't answer.");
  }
}
