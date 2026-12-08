// The app switcher's entries (target §21 "The chrome"; Mario's rule: every app the reader can reach, the path's first):
// the apps, grouped, and, for a reader present at Pi (an owner, anyone put in there), "Pi settings", a link to Pi's
// Settings face (`/w/<pi>/settings`; on a fresh Pi, with no app to reach yet, the one way to Pi from the page), which
// the menu shows at its bottom. An anchored app reaching two or more workspaces of its root kind has a group of its own
// under its title, an entry per workspace, named by the workspace (those on the current path first, then the rest from
// `app-reach.tsx`); one reaching exactly one is an entry under Apps, named by the app, opening that workspace. Apps
// holds, in order, those one-place apps whose workspace is on the current path, the global apps, and the other
// one-place apps; but, with no target (at home), not the global app home resolves to (the install's default, else the
// first global app: `pickHomeApp` with no `?app=`): its entry would open Home's own address. On a target it stays,
// opening the target's path with the app (a different screen: Super Admin's tree starting there). The groups of the
// anchored apps with a root on the current path come first, then Apps, then the other anchored apps' groups. Each entry
// carries its address, so a link holds its real destination:
// - a global app: the current path with `?app=` (with no path, as on a denied or loading page or at home, home with
//   `?app=`);
// - an anchored app at the nearest workspace of its root kind on the current path (the root it draws there): the
//   current path with `?app=`; at another, outer one of that kind: that workspace's address with `?app=` where the
//   reader is present in it, none where inert (it would draw rooted at the nearer one; it is listed where another of
//   the reader's roots reaches it drawing rooted at it);
// - an anchored app at a root reached elsewhere: where that root opens (its address, or the reader's own root below an
//   inert one), with `?app=`.
// The trigger names the app drawing the page (an anchored one by its root's name, a global one by its title), else the
// highest workspace of the path the reader is present in, Home at home with no app, else "Apps". At home an owner
// (`DefaultApp`'s `set`) gets "Use as home for everyone" for the global app home shows, while another one, or none, is
// the default. `useSwitcherGroups` is the groups alone (the app tiles' too).

import {
	type Context,
	DefaultApp,
	type PathRow,
	type ViewId,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	Apps,
	homePath,
	type PageShown,
	pickHomeApp,
	type RegisteredApp,
	type RegisteredApps,
	type Target,
	targetPath,
	useHeld,
	useLive,
	useMessages,
	useMessageText,
	useRegistry,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { useReached } from "./app-reach.tsx";
import { messages } from "./messages.ts";
import type { ReachedRoot } from "./reach-store.ts";

/** One entry: a global app, or an anchored app at one of its roots; `path` is where choosing it goes. */
export type SwitcherEntry =
	| { readonly kind: "global"; readonly app: RegisteredApp; readonly path: string; readonly key: string }
	| {
			readonly kind: "root";
			readonly app: RegisteredApp;
			readonly root: Pick<ReachedRoot, "workspace" | "name">;
			readonly path: string;
			readonly key: string;
	  };

/** An anchored app's entry at one of its roots. */
type RootEntry = Extract<SwitcherEntry, { readonly kind: "root" }>;

/**
 * A group of entries: Apps (the global apps and the anchored apps reaching one workspace), or one anchored app's
 * roots (an app reaching two or more).
 */
export type SwitcherGroup =
	| { readonly kind: "apps"; readonly entries: readonly SwitcherEntry[]; readonly key: string }
	| {
			readonly kind: "app";
			readonly app: RegisteredApp;
			readonly entries: readonly RootEntry[];
			readonly key: string;
	  };

/**
 * The switcher of `page`: its trigger's text, the address of "Pi settings" (none for a reader not present at Pi), its
 * groups, and an owner's call that makes home's app everyone's.
 */
export type Switcher = {
	readonly current: string;
	readonly piSettings: string | undefined;
	readonly groups: readonly SwitcherGroup[];
	readonly setHome: ((context: Context) => Promise<null>) | undefined;
};

/** The switcher of `page` (see the file's head). */
export function useSwitcher(page: PageShown): Switcher {
	const { t } = useMessages(messages);
	const text = useMessageText();
	return {
		current: currentOf(page, t("home"), t("apps"), text),
		piSettings: usePiSettings(),
		groups: useSwitcherGroups(page),
		setHome: useSetHome(page),
	};
}

/** The switcher's groups at `page` (see the file's head). */
export function useSwitcherGroups(page: PageShown): readonly SwitcherGroup[] {
	const apps = useRegistry(Apps);
	// The things plugin holds `DefaultApp` for the page's life: this is that reference.
	const home = homeApp(apps, useWatch(useHeld(DefaultApp, {})?.app));
	const reached = useReached();
	const path = page.kind === "app" || page.kind === "target" ? page.path : NO_PATH;
	const target = page.kind === "app" || page.kind === "target" ? page.target : undefined;
	return useMemo(
		() =>
			apps === undefined
				? []
				: groupsOf(
						[...apps.byId.values()].map(({ value }) => value),
						home,
						path,
						target,
						reached,
					),
		[apps, home, path, target, reached],
	);
}

/**
 * The id of the app home resolves to with no `?app=` (the install's default `installDefault` where registered, else the
 * first global app), the things plugin's own rule; none while either is loading or with none registered.
 */
function homeApp(apps: RegisteredApps | undefined, installDefault: ViewId | null | undefined): ViewId | undefined {
	const pick = pickHomeApp(undefined, installDefault, apps);
	return pick.kind === "app" ? pick.app.app : undefined;
}

const NO_PATH: readonly never[] = [];

/** The address of Pi's Settings face for a reader present at Pi; none while Pi's hold loads, and for one inert. */
function usePiSettings(): string | undefined {
	// The chrome's `PiHold` (`web.tsx`) holds Pi for the page's life: this is that reference.
	const held = useWorkspace();
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	return useMemo(
		() =>
			info?.present === true
				? targetPath([info.workspace], { kind: "workspace", workspace: info.workspace }, { kind: "settings" })
				: undefined,
		[info],
	);
}

/**
 * The groups for `apps` (in plugin order) at `path` showing `target` (none: no path), with what is `reached`; with no
 * target, the global app `home` (home's, none while unknown) left out; an anchored app reaching one workspace is an
 * entry under Apps, one reaching more a group.
 */
function groupsOf(
	apps: readonly RegisteredApp[],
	home: ViewId | undefined,
	path: readonly PathRow[],
	target: Target | undefined,
	reached: readonly ReachedRoot[],
): SwitcherGroup[] {
	const ids = path.map(({ workspace }) => workspace);
	const appAt = (app: RegisteredApp) =>
		target === undefined ? homePath([], app.app) : targetPath(ids, target, { kind: "app", app: app.app });
	const global: SwitcherEntry[] = apps
		.filter(({ root, app }) => root === undefined && (target !== undefined || app !== home))
		.map((app) => ({ kind: "global", app, path: appAt(app), key: `app:${app.app}` }));
	const onPath: SwitcherGroup[] = [];
	const elsewhere: SwitcherGroup[] = [];
	const oneHere: RootEntry[] = [];
	const oneThere: RootEntry[] = [];
	for (const app of apps) {
		if (app.root === undefined) continue;
		const here = onPathEntries(app, path, appAt(app));
		// Only the roots listed here are left out there: an inert outer root left out here (it would draw rooted at the
		// nearer one) is listed where another of the reader's roots reaches it drawing rooted at it.
		const listed = new Set(here.map(({ root }) => root.workspace));
		const there = reached
			.filter(({ workspace, kind }) => kind === app.root && !listed.has(workspace))
			.map((root) =>
				rootEntry(app, root, targetPath(root.opens, workspaceOf(root.opens), { kind: "app", app: app.app })),
			);
		const entries = [...here, ...there];
		if (entries.length === 0) continue;
		if (entries.length === 1) (here.length > 0 ? oneHere : oneThere).push(entries[0]!);
		else (here.length > 0 ? onPath : elsewhere).push({ kind: "app", app, entries, key: `group:${app.app}` });
	}
	const inApps = [...oneHere, ...global, ...oneThere];
	const appsGroup: SwitcherGroup[] = inApps.length === 0 ? [] : [{ kind: "apps", entries: inApps, key: "group:apps" }];
	return [...onPath, ...appsGroup, ...elsewhere];
}

/**
 * Anchored `app`'s entries at its roots on `path` (see the file's head): the nearest one keeps the path (`current`),
 * an outer present one opens itself, an outer inert one is left out.
 */
function onPathEntries(app: RegisteredApp, path: readonly PathRow[], current: string): RootEntry[] {
	const nearest = path.findLastIndex(({ kind }) => kind === app.root);
	return path.flatMap((row, at) => {
		if (row.kind !== app.root) return [];
		if (at === nearest) return [rootEntry(app, row, current)];
		if (!row.present) return [];
		const ids = path.slice(0, at + 1).map(({ workspace }) => workspace);
		return [rootEntry(app, row, targetPath(ids, workspaceOf(ids), { kind: "app", app: app.app }))];
	});
}

/** The workspace target at the end of `ids`. */
function workspaceOf(ids: readonly WorkspaceId[]): Target {
	return { kind: "workspace", workspace: ids.at(-1)! };
}

/** An anchored app's entry at `root`, going to `path`. */
function rootEntry(app: RegisteredApp, root: Pick<ReachedRoot, "workspace" | "name">, path: string): RootEntry {
	return {
		kind: "root",
		app,
		root: { workspace: root.workspace, name: root.name },
		path,
		key: `root:${app.app}:${root.workspace}`,
	};
}

/** The trigger's text for `page` (see the file's head). */
function currentOf(page: PageShown, home: string, apps: string, text: ReturnType<typeof useMessageText>): string {
	switch (page.kind) {
		case "app": {
			const root = page.root === null ? undefined : page.path.find(({ workspace }) => workspace === page.root);
			return root?.name ?? text(page.app.title);
		}
		case "target":
			return page.path.find(({ present }) => present)?.name ?? apps;
		case "nothing":
			return home;
		default:
			return apps;
	}
}

/**
 * At home, the call that makes the global app home shows the install's default: only for a holder of `DefaultApp`'s
 * `set` (an owner), and only while another app, or none, is the default.
 */
function useSetHome(page: PageShown): Switcher["setHome"] {
	const app =
		page.kind === "app" && page.target === undefined && page.app.root === undefined ? page.app.app : undefined;
	// The things plugin holds `DefaultApp` for the page's life: this is that reference.
	const held = useHeld(DefaultApp, app === undefined ? undefined : {});
	// Live while its grant stands, a new grant rendering again (the owner flag given or taken).
	const live = useLive(held);
	const current = useWatch(held?.app);
	const setter = held !== undefined && live !== undefined ? withTicks(held, "set") : undefined;
	if (setter === undefined || app === undefined || current === undefined || current === app) return undefined;
	return (context) => setter.setApp({ app }, context);
}
