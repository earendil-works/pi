// The app switcher's entries (target §21 "The chrome"): every listed app (`appView`'s `listed`), in plugin order, named
// by its title, the home launcher among them (Pi's settings are reached as any place's: its ⚙; the start app is Pi's
// settings' own; Home itself is the switcher's π). Each entry carries its address, so a link holds its real
// destination: the current path with `?app=` (with no path, as on a denied or loading page or at home, home with
// `?app=`), whatever Opens with says on the path: a view of this place in that app, until the next navigation (a move
// from it goes where moves go, `appOfMove`: a place opens in its own app). The trigger names only an app: the one drawing the
// page by its title, Home at home with no app, else "Apps" (a page no app draws). `useSwitcherEntries` is the entries
// alone (the app tiles' too). What it reads are page-wide holds (the `Apps` registry): opening it fetches nothing.

import type { PathRow } from "@earendil-works/p4/v1";
import {
	Apps,
	homePath,
	type PageShown,
	type RegisteredApp,
	type RegisteredApps,
	type Target,
	targetPath,
	useMessages,
	useMessageText,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { messages } from "./messages.ts";

/** One entry: an app, and `path`, where choosing it goes. */
export type SwitcherEntry = { readonly app: RegisteredApp; readonly path: string };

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
	const path = page.kind === "app" || page.kind === "target" ? page.path : NO_PATH;
	const target = page.kind === "app" || page.kind === "target" ? page.target : undefined;
	return useMemo(() => (apps === undefined ? NO_ENTRIES : entriesOf(apps, path, target)), [apps, path, target]);
}

const NO_PATH: readonly never[] = [];

const NO_ENTRIES: readonly never[] = [];

/** The entries for `apps` (in plugin order) at `path` showing `target` (none: no path). */
function entriesOf(apps: RegisteredApps, path: readonly PathRow[], target: Target | undefined): SwitcherEntry[] {
	const ids = path.map(({ workspace }) => workspace);
	const entries: SwitcherEntry[] = [];
	for (const { value: app } of apps.byId.values()) {
		// An app not listed is reached another way.
		if (!app.listed) continue;
		const choice = { kind: "app", app: app.app } as const;
		entries.push({ app, path: target === undefined ? homePath([], choice) : targetPath(ids, target, choice) });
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
