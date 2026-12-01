// The inherited-app check (target §8, "The inherited app"; §21): `useInheritedApp(workspace)` reads the workspace's
// `info.app` (the nearest workspace at or above it whose workspace kind declares an app view, the workspace kinds
// between) and the app's registry of the workspace kinds it shows (`shows`), and answers whether that app shows this
// workspace: its registry lists this workspace's kind and every one between. Its users are the base's app route, the
// view order's inherited-app step and the View menu, never an app checking its own `open`. Loading while the registry
// loads, so nothing falls back or replaces meanwhile. Hooks only: the base bundle carries this file through `/v1/web`.

import { BACKGROUND_CONTEXT, type NativeWatchable, withAbortSignal } from "@earendil-works/p4/v1";
import { useHost, useRegistry, useWatch } from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import type { AppEntry, AppRegistry } from "./app-entries.ts";
import { type OwnView, useThingHold, WorkspacePages } from "./thing-page.ts";
import type { WorkspaceEntry } from "./views.ts";
import { type AppInfo, Workspace } from "./workspace.ts";

/**
 * The app `workspace` inherits: loading, none (no app above it, or its app's look isn't on this page), or the app with
 * its view id, its workspace kind, its workspace, the highest workspace from there down that the reader is present in,
 * and `shown`: whether the app's registry lists this workspace's kind and every one between.
 */
export type InheritedAppAnswer =
	| { readonly kind: "loading" }
	| { readonly kind: "none" }
	| {
			readonly kind: "app";
			readonly view: string;
			readonly workspaceKind: string;
			readonly workspace: string;
			readonly highest: string;
			readonly shown: boolean;
	  };

/** The app `workspace` inherits (see `InheritedAppAnswer`). */
export function useInheritedApp(workspace: string): InheritedAppAnswer {
	const read = useInheritedAppEntry(workspace);
	if (read.kind !== "app") return read;
	const { view, kind, workspace: at, highest } = read.info;
	return { kind: "app", view, workspaceKind: kind, workspace: at, highest, shown: read.shown };
}

/** The app a workspace inherits as the view order and the app route read it: with its view's entry and `info.app`. */
export type InheritedRead =
	| { readonly kind: "loading" }
	| { readonly kind: "none" }
	| { readonly kind: "app"; readonly entry: WorkspaceEntry; readonly shown: boolean; readonly info: AppInfo };

/** The app `workspace` inherits, with its view's entry (see `InheritedRead`); none for no workspace. */
export function useInheritedAppEntry(workspace: string | undefined): InheritedRead {
	const held = useThingHold(Workspace, workspace === undefined ? undefined : { workspace }).hold;
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const pages = useRegistry(WorkspacePages);
	const app = info?.app ?? null;
	const entry = app === null ? undefined : appEntryOf(pages?.get(app.kind)?.value.views, app.view);
	const shows = useAppRegistry(entry?.shows);
	if (workspace === undefined || held.kind === "denied") return NONE;
	if (info === undefined || pages === undefined) return LOADING;
	if (app === null || entry === undefined) return NONE;
	if (shows === undefined) return LOADING;
	return { kind: "app", entry, shown: showsAll(shows, info.kind, app.between), info: app };
}

/** The entry of view `view` among a workspace kind's own views (`undefined`: not registered on this page). */
export function appEntryOf(views: readonly OwnView[] | undefined, view: string): WorkspaceEntry | undefined {
	const own = views?.find((each) => each.kind === "own" && each.entry.view === view);
	return own?.kind === "own" ? own.entry : undefined;
}

/** Whether an app's registry `shows` lists workspace kind `kind` and every one in `between`. */
export function showsAll(shows: ReadonlyMap<string, AppEntry>, kind: string, between: readonly string[]): boolean {
	return shows.has(kind) && between.every((each) => shows.has(each));
}

const LOADING = { kind: "loading" } as const;

const NONE = { kind: "none" } as const;

/** App registry `R`'s value while it is given (`undefined` while it loads, or with no registry to read). */
export function useAppRegistry(R: AppRegistry<AppEntry> | undefined): ReadonlyMap<string, AppEntry> | undefined {
	const host = useHost();
	const [read, setRead] = useState<
		{ readonly R: AppRegistry<AppEntry>; readonly value: NativeWatchable<ReadonlyMap<string, AppEntry>> } | undefined
	>(undefined);
	useEffect(() => {
		if (R === undefined) return;
		const abort = new AbortController();
		host.registry(R, withAbortSignal(abort.signal, BACKGROUND_CONTEXT)).then(
			(value) => setRead({ R, value }),
			() => {},
		);
		return () => abort.abort();
	}, [host, R]);
	// The value read for another registry (the app changed) is never this one's.
	return useWatch(read !== undefined && read.R === R ? read.value : undefined);
}
