// The app switcher's entries (target §21 "The chrome"; Mario's rule: every app the reader can reach, the path's first):
// first Pi itself for a reader present at Pi (an owner, anyone put in there), a link to its own address naming no app
// or view (on a fresh Pi, with no app to reach yet, the one way to it from the page); then the apps, grouped: one group
// per anchored app under its title, an entry per workspace of its root kind the reader reaches, named by the workspace
// (those on the current path first, then the rest from `app-reach.tsx`); and one group of the global apps, but, with no
// target (at home), the one home resolves to (the install's default, else the first global app: `pickHomeApp` with no
// `?app=`): its entry would open Home's own address. On a target it stays, opening the target's path with the app (a
// different screen: Super Admin's tree starting there). The groups of the anchored apps with a root on the current path
// come first, then the global apps, then the other anchored apps. Each entry carries its address, so a link holds its
// real destination:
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

import { type Context, DefaultApp, type PathRow, type Reference, withTicks } from "@earendil-works/p4/v1";
import {
	Apps,
	homePath,
	type LiveRef,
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
			readonly root: Pick<ReachedRoot, "id" | "name">;
			readonly path: string;
			readonly key: string;
	  };

/** An anchored app's entry at one of its roots. */
type RootEntry = Extract<SwitcherEntry, { readonly kind: "root" }>;

/** A group of entries: the global apps, or one anchored app's roots. */
export type SwitcherGroup =
	| { readonly kind: "global"; readonly entries: readonly SwitcherEntry[]; readonly key: string }
	| {
			readonly kind: "app";
			readonly app: RegisteredApp;
			readonly entries: readonly SwitcherEntry[];
			readonly key: string;
	  };

/** Pi's entry: its name and its own address. */
export type PiEntry = { readonly name: string; readonly path: string };

/**
 * The switcher of `page`: its trigger's text, Pi's entry (none for a reader not present at Pi), its groups, and an
 * owner's call that makes home's app everyone's.
 */
export type Switcher = {
	readonly current: string;
	readonly pi: PiEntry | undefined;
	readonly groups: readonly SwitcherGroup[];
	readonly setHome: ((context: Context) => Promise<null>) | undefined;
};

/** The switcher of `page` (see the file's head). */
export function useSwitcher(page: PageShown): Switcher {
	const { t } = useMessages(messages);
	const text = useMessageText();
	return {
		current: currentOf(page, t("home"), t("apps"), text),
		pi: usePiEntry(),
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
function homeApp(apps: RegisteredApps | undefined, installDefault: string | null | undefined): string | undefined {
	const pick = pickHomeApp(undefined, installDefault, apps);
	return pick.kind === "app" ? pick.app.app : undefined;
}

const NO_PATH: readonly never[] = [];

/** Pi's entry for a reader present at Pi; none while Pi's hold loads, and for a reader who holds it inert. */
function usePiEntry(): PiEntry | undefined {
	// The chrome's `PiHold` (`web.tsx`) holds Pi for the page's life: this is that reference.
	const held = useWorkspace();
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	return useMemo(
		() =>
			info?.present === true
				? { name: info.name, path: targetPath([info.id], { kind: "workspace", workspace: info.id }) }
				: undefined,
		[info],
	);
}

/**
 * The groups for `apps` (in plugin order) at `path` showing `target` (none: no path), with what is `reached`; with no
 * target, the global app `home` (home's, none while unknown) left out.
 */
function groupsOf(
	apps: readonly RegisteredApp[],
	home: string | undefined,
	path: readonly PathRow[],
	target: Target | undefined,
	reached: readonly ReachedRoot[],
): SwitcherGroup[] {
	const ids = path.map(({ id }) => id);
	const appAt = (app: RegisteredApp) =>
		target === undefined ? homePath([], app.app) : targetPath(ids, target, { kind: "app", app: app.app });
	const global: SwitcherEntry[] = apps
		.filter(({ root, app }) => root === undefined && (target !== undefined || app !== home))
		.map((app) => ({ kind: "global", app, path: appAt(app), key: `app:${app.app}` }));
	const onPath: SwitcherGroup[] = [];
	const elsewhere: SwitcherGroup[] = [];
	for (const app of apps) {
		if (app.root === undefined) continue;
		const here = onPathEntries(app, path, appAt(app));
		// Only the roots listed here are left out there: an inert outer root left out here (it would draw rooted at the
		// nearer one) is listed where another of the reader's roots reaches it drawing rooted at it.
		const listed = new Set(here.map(({ root }) => root.id));
		const there = reached
			.filter(({ id, kind }) => kind === app.root && !listed.has(id))
			.map((root) =>
				rootEntry(app, root, targetPath(root.opens, workspaceOf(root.opens), { kind: "app", app: app.app })),
			);
		const entries = [...here, ...there];
		if (entries.length === 0) continue;
		(here.length > 0 ? onPath : elsewhere).push({ kind: "app", app, entries, key: `group:${app.app}` });
	}
	const globals: SwitcherGroup[] =
		global.length === 0 ? [] : [{ kind: "global", entries: global, key: "group:global" }];
	return [...onPath, ...globals, ...elsewhere];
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
		const ids = path.slice(0, at + 1).map(({ id }) => id);
		return [rootEntry(app, row, targetPath(ids, workspaceOf(ids), { kind: "app", app: app.app }))];
	});
}

/** The workspace target at the end of `ids`. */
function workspaceOf(ids: readonly string[]): Target {
	return { kind: "workspace", workspace: ids.at(-1)! };
}

/** An anchored app's entry at `root`, going to `path`. */
function rootEntry(app: RegisteredApp, root: Pick<ReachedRoot, "id" | "name">, path: string): RootEntry {
	return { kind: "root", app, root: { id: root.id, name: root.name }, path, key: `root:${app.app}:${root.id}` };
}

/** The trigger's text for `page` (see the file's head). */
function currentOf(page: PageShown, home: string, apps: string, text: ReturnType<typeof useMessageText>): string {
	switch (page.kind) {
		case "app": {
			const root = page.root === null ? undefined : page.path.find(({ id }) => id === page.root);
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
	// Live while its grant stands, a new grant rendering again (the owner flag given or taken). Remote: it has
	// `granted`.
	const live = useLive(held as (Reference<typeof DefaultApp> & LiveRef) | undefined);
	const current = useWatch(held?.app);
	const setter = held !== undefined && live !== undefined ? withTicks(held, "set") : undefined;
	if (setter === undefined || app === undefined || current === undefined || current === app) return undefined;
	return (context) => setter.setApp({ app }, context);
}
