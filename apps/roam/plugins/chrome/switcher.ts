// The apps a page offers (target §21 "The chrome"; the corner button's menu, the apps sheet, the app tiles): every
// listed app, in plugin order. Each entry links to the shown target in that app, whatever Opens with says on the path.
// It reads page-wide holds (the `Apps` registry): opening a list of them fetches nothing.

import {
	homePath,
	type RegisteredApp,
	type RegisteredApps,
	useLinkHref,
	useLinks,
} from "@earendil-works/pi-roam/v1/web";
import type { PageShown } from "@earendil-works/pi-roam/v1/web/kit";
import { useMemo } from "react";

/** One entry: an app and `href`, its link's (under the host's link base). */
export type SwitcherEntry = { readonly app: RegisteredApp; readonly href: string };

/** The entries at `page` from `apps` (the `Apps` registry as its reader holds it; see the file's head). */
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
