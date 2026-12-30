/** Stands in for next/link and next/navigation in the one-page artifact: pages live at #page-<name>. */
import type { AnchorHTMLAttributes } from "react";
export const pageName = (path: string) => path.replace(/^\/|\/$/g, "").replace(/\//g, "-") || "home";
let show: (page: string, anchor?: string) => void = () => {};
export const onShow = (fn: typeof show) => (show = fn);
function go(href: string) {
  const [path, anchor] = href.split("#");
  const page = pageName(path);
  try {
    history.pushState(null, "", "#page-" + page);
  } catch {}
  show(page, anchor);
}
const router = { push: go, replace: go, back: () => history.back(), prefetch: () => {} };
export const useRouter = () => router;

export default function Link({ href, onClick, children, prefetch: _, ...rest }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string | { pathname: string }; prefetch?: boolean }) {
  const to = typeof href === "string" ? href : href.pathname;
  return (
    <a
      {...rest}
      href={/^https?:/.test(to) ? to : "#page-" + pageName(to.split("#")[0])}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || /^https?:/.test(to)) return;
        e.preventDefault();
        go(to);
      }}
    >
      {children}
    </a>
  );
}
