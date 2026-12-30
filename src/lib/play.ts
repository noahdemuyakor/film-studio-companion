/** Hover to play a preview with its sound. A browser that hasn't been clicked yet only allows silent play, so fall back to that. */
export function hoverPlay(v: HTMLVideoElement) {
  v.muted = false;
  v.play().catch((e) => {
    if (e?.name !== "NotAllowedError") return;
    v.muted = true;
    v.play().catch(() => {});
  });
}
