// The app switcher's entries (target §21 "The chrome"): every listed app (`appView`'s `listed`), in plugin order, named
// by its title, the home launcher among them (Pi's settings are reached as any place's: its ⚙; the start app is Pi's
// settings' own; Home itself is the switcher's π). Each entry carries its link's `href`: the shown target in that app
// (`useLinks().href(target, { kind: "app", app })`, resolved on arrival to the current path with `?app=`; with no
// target, as on a denied or loading page or at home, home with `?app=`), whatever Opens with says on the path: this
// place in that app (a move from it stays in that app unless it
// reaches a workspace opening with another, `appOfLink`). The trigger names only an app: the one drawing the page by
// its title, Home at home with no app, else "Apps" (a page no app draws). `useSwitcherEntries` is the entries
// alone (the app tiles' too). What it reads are page-wide holds (the `Apps` registry): opening it fetches nothing.

import {
	Apps,
	homePath,
	navigate,
	type PageShown,
	type RegisteredApp,
	type RegisteredApps,
	useLinkHref,
	useLinks,
	useMessages,
	useMessageText,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { messages } from "./messages.ts";

/**
 * One entry: an app, `href`, its link's (under the host's link base), and `open`, the same move for a control that is
 * no link (a menu item).
 */
export type SwitcherEntry = { readonly app: RegisteredApp; readonly href: string; readonly open: () => void };

/** The switcher of `page`: its trigger's text and its entries. */
export type Switcher = {
	readonly current: string;
	readonly entries: readonly SwitcherEntry[];
};

/** The switcher of `page` (see the file's head). */
export function useSwitcher(page: PageShown): Switcher {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const apps = useRegistry(Apps);
	// An app whose plugin left (an uninstall) is gone from the registry, its texts with it, before the page host
	// draws what comes in its place: named as no app until then.
	const gone = page.kind === "app" && apps !== undefined && !apps.byId.has(page.app.app);
	return {
		current: gone ? t("apps") : currentOf(page, t("home"), t("apps"), text),
		entries: useSwitcherEntries(page),
	};
}

/** The switcher's entries at `page` (see the file's head). */
export function useSwitcherEntries(page: PageShown): readonly SwitcherEntry[] {
	const apps = useRegistry(Apps);
	const links = useLinks();
	const based = useLinkHref();
	const target = page.kind === "app" || page.kind === "target" ? page.target : undefined;
	return useMemo(
		() =>
			apps === undefined
				? NO_ENTRIES
				: entriesOf(apps, (app) =>
						target === undefined
							? {
									href: based(homePath([], { kind: "app", app })),
									open: () => navigate(homePath([], { kind: "app", app })),
								}
							: {
									href: links.href(target, { kind: "app", app }),
									open: () => links.open(target, { kind: "app", app }),
								},
					),
		[apps, links, based, target],
	);
}

const NO_ENTRIES: readonly never[] = [];

/** The entries for `apps` (in plugin order), each with its link's `href` and its `open` (`wayOf` an app's id). */
function entriesOf(
	apps: RegisteredApps,
	wayOf: (app: RegisteredApp["app"]) => Omit<SwitcherEntry, "app">,
): SwitcherEntry[] {
	const entries: SwitcherEntry[] = [];
	for (const { value: app } of apps.byId.values()) {
		// An app not listed is reached another way.
		if (!app.listed) continue;
		entries.push({ app, ...wayOf(app.app) });
	}
	return entries;
}

/** The trigger's text for `page` (see the file's head). */
function currentOf(page: PageShown, home: string, apps: string, text: ReturnType<typeof useMessageText>): string {
	switch (page.kind) {
		case "app":
			return text(page.app.title);
		case "nothing":
			return home;
		default:
			return apps;
	}
}
