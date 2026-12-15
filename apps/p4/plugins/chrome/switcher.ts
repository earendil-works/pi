// The app switcher's entries and trigger label (target §21 "The chrome"): every listed app, in plugin order.
// Each entry links to the shown target in that app, whatever Opens with says on the path. The trigger names only an
// app: the one drawing the page, Home at home with no app, else "Apps". It reads page-wide holds (the `Apps`
// registry): opening it fetches nothing.

import type { MessageData } from "@earendil-works/p4/v1";
import { homePath, type RegisteredApp, type RegisteredApps, useLinkHref, useLinks } from "@earendil-works/p4/v1/web";
import type { PageShown } from "@earendil-works/p4/v1/web/kit";
import { useMemo } from "react";

/** One entry: an app and `href`, its link's (under the host's link base). */
export type SwitcherEntry = { readonly app: RegisteredApp; readonly href: string };

/**
 * The switcher trigger's words at `page` (see the file's head): `home` and `apps` in the reader's language, `text`
 * rendering an app's title.
 */
export function switcherLabel(
	page: PageShown,
	apps: RegisteredApps | undefined,
	words: { readonly home: string; readonly apps: string },
	text: (message: MessageData) => string,
): string {
	// An app whose plugin left (an uninstall) is gone from the registry, its texts with it, before the page host draws
	// what comes in its place: named as no app until then.
	if (page.kind === "app")
		return apps !== undefined && !apps.byId.has(page.app.id) ? words.apps : text(page.app.title);
	return page.kind === "nothing" ? words.home : words.apps;
}

/** The switcher's entries at `page` from `apps` (the `Apps` registry as its reader holds it; see the file's head). */
export function useSwitcherEntries(page: PageShown, apps: RegisteredApps | undefined): readonly SwitcherEntry[] {
	const links = useLinks();
	const based = useLinkHref();
	const target = page.kind === "app" || page.kind === "target" ? page.target : undefined;
	return useMemo(
		() =>
			apps === undefined
				? NO_ENTRIES
				: entriesOf(apps, (app) =>
						target === undefined ? based(homePath([], app)) : links.href(target, { kind: "app", app }),
					),
		[apps, links, based, target],
	);
}

const NO_ENTRIES: readonly never[] = [];

/** The entries for `apps` (in plugin order), each with its link's `href` (`hrefOf` an app's id). */
function entriesOf(apps: RegisteredApps, hrefOf: (app: RegisteredApp["id"]) => string): SwitcherEntry[] {
	const entries: SwitcherEntry[] = [];
	for (const { value: app } of apps.byId.values()) {
		// An app not listed is reached another way.
		if (!app.listed) continue;
		entries.push({ app, href: hrefOf(app.id) });
	}
	return entries;
}
