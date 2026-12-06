import type { AfterNavigate } from "$app/navigation";

type TrackingQueue = { push: (...commands: unknown[][]) => unknown };
type Navigation = {
  type: AfterNavigate["type"];
  to: { url: URL; route: { id: string | null } } | null;
  from: { url: URL | null } | null;
};

/** Tracks navigations through both Matomo's initial queue and its loaded tracker. */
export function createPageViewTracker() {
  let lastTrackedUrl = "";
  return (queue: TrackingQueue, { type, to, from }: Navigation, pageRouteId: string | null) => {
    if (!to) return;
    if (from?.url?.searchParams.has("secret")) {
      const cleaned = new URL(from.url);
      cleaned.searchParams.delete("secret");
      if (cleaned.href === to.url.href) return;
    }

    // On entry, SvelteKit builds the navigation target before applying the hydrated route.
    const route = (type === "enter" ? pageRouteId : to.route.id) ?? "/page-introuvable";
    const trackedUrl = new URL(route, to.url.origin).href;
    queue.push(
      ["setReferrerUrl", lastTrackedUrl],
      ["setCustomUrl", trackedUrl],
      ["setDocumentTitle", route],
      ["trackPageView"],
    );
    lastTrackedUrl = trackedUrl;
  };
}
