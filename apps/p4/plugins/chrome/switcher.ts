// The app switcher's entries (target §21 "The chrome"): every listed app (`appView`'s `listed`), in plugin order, named
// by its title (Pi's settings are reached as any place's: its gear; the start app is Pi's settings' own). With no
// target (at home) the app home resolves to (the install's default, else the first app: `pickHomeApp` with no `?app=`)
// is left out: its entry would open Home's own address. On a target it stays, opening the target's path with the app (a different screen: Super Admin's tree
// starting there). Each entry carries its address, so a link holds its real destination: the current path with `?pick=`
// (with no path, as on a denied or loading page or at home, home with `?pick=`), whatever Opens with says on the path:
// a pick is the explicit choice of an app, which every move keeps until another is picked. The entry of the app the
// path itself opens with writes `?app=` instead: picking the place's own app ends a pick (as Home does), and its moves
// hand over again. The trigger names the app drawing the page by its title, else the highest workspace of the path the
// reader is present in, Home at home with no app, else "Apps". `useSwitcherEntries` is the entries alone (the app
// tiles' too). What it reads are page-wide holds (the `Apps` registry, `DefaultApp`): opening it fetches nothing.

import { DefaultApp, type PathRow, type ViewId } from "@earendil-works/p4/v1";
import {
	Apps,
	homePath,
	type PageShown,
	pickApp,
	pickHomeApp,
	type RegisteredApp,
	type RegisteredApps,
	type Target,
	targetPath,
	useHeld,
	useMessages,
	useMessageText,
	useRegistry,
	useWatch,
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
	return {
		current: currentOf(page, t("home"), t("apps"), text),
		entries: useSwitcherEntries(page),
	};
}

/** The switcher's entries at `page` (see the file's head). */
export function useSwitcherEntries(page: PageShown): readonly SwitcherEntry[] {
	const apps = useRegistry(Apps);
	// The things plugin holds `DefaultApp` for the page's life: this is that reference.
	const home = homeApp(apps, useWatch(useHeld(DefaultApp, {})?.app));
	const path = page.kind === "app" || page.kind === "target" ? page.path : NO_PATH;
	const target = page.kind === "app" || page.kind === "target" ? page.target : undefined;
	return useMemo(
		() => (apps === undefined ? NO_ENTRIES : entriesOf(apps, home, path, target)),
		[apps, home, path, target],
	);
}

const NO_PATH: readonly never[] = [];

const NO_ENTRIES: readonly never[] = [];

/**
 * The id of the app home resolves to with no `?app=` (the install's default `installDefault` where registered, else the
 * first app), the things plugin's own rule; none while either is loading or with none registered.
 */
function homeApp(apps: RegisteredApps | undefined, installDefault: ViewId | null | undefined): ViewId | undefined {
	const pick = pickHomeApp(undefined, installDefault, apps);
	return pick.kind === "app" ? pick.app.app : undefined;
}

/**
 * The entries for `apps` (in plugin order) at `path` showing `target` (none: no path); with no target, the app `home`
 * (home's, none while unknown) left out.
 */
function entriesOf(
	apps: RegisteredApps,
	home: ViewId | undefined,
	path: readonly PathRow[],
	target: Target | undefined,
): SwitcherEntry[] {
	const ids = path.map(({ workspace }) => workspace);
	// The app the path opens with: its entry names it with `?app=`, ending a pick.
	const own = pickApp(NO_FACE, path, apps);
	const entries: SwitcherEntry[] = [];
	for (const { value: app } of apps.byId.values()) {
		// An app not listed (Super Admin) is reached another way; at home, home's own app is Home.
		if (!app.listed || (target === undefined && app.app === home)) continue;
		const kind = own.kind === "app" && own.app === app ? "app" : "pick";
		const to =
			target === undefined ? homePath([], { kind, app: app.app }) : targetPath(ids, target, { kind, app: app.app });
		entries.push({ app, path: to });
	}
	return entries;
}

const NO_FACE = { kind: "none" } as const;

/** The trigger's text for `page` (see the file's head). */
function currentOf(page: PageShown, home: string, apps: string, text: ReturnType<typeof useMessageText>): string {
	switch (page.kind) {
		case "app":
			return text(page.app.title);
		case "target":
			return page.path.find(({ present }) => present)?.name ?? apps;
		case "nothing":
			return home;
		default:
			return apps;
	}
}
