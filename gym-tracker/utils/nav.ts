import type { Href } from "expo-router";

type BackRouter = { canGoBack: () => boolean; back: () => void; replace: (href: Href) => void };

/**
 * router.back() that still goes somewhere when there's no history: on web a
 * reloaded, bookmarked or shared link opens the screen as the first page, and
 * a plain back() then did nothing, leaving Back/Done dead.
 */
export function goBack(router: BackRouter, fallback: Href = "/") {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
