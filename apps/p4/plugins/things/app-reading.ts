// The base's app route on the page (target §21, "App addresses"): `useAppReading(view, host, piece)` gathers what
// `readAppAddress` decides from: the opened workspace's hold first, the host's workspace's only when that decides
// nothing (a guest present only in the opened workspace never holds the app's workspace), which app view each
// workspace kind declares, and the app's registry of the workspace kinds it shows; and answers the reading with the
// app view's entry. Every input is followed live: a registry contribution or a plugin going re-decides at once. The
// page host and `HostedView` act on the answer; an app never checks its own `open`. Hooks only: the base bundle
// carries this file through `/v1/web`.

import { useRegistry, useWatch } from "@earendil-works/p4/v1/web";
import { type AppHost, type AppReading, type InfoRead, type OpenedRead, readAppAddress } from "./app-address.ts";
import type { AppEntry } from "./app-entries.ts";
import { appEntryOf, showsAll } from "./inherited-app.ts";
import { thingHoldOf, useThingHold, type WorkspacePage, WorkspacePages } from "./thing-page.ts";
import type { WorkspaceEntry } from "./views.ts";
import { appOf, Workspace } from "./workspace.ts";

/** An app address read: the reading, and the app view's entry where the reading runs the app. */
export type AppRead = { readonly reading: AppReading; readonly entry: WorkspaceEntry | undefined };

/** Reads app view `view`'s address, shown by `host` with `piece` (none: nothing is read, loading). */
export function useAppReading(view: string | undefined, host: AppHost | undefined, piece: readonly string[]): AppRead {
	const opened = asTarget(useInfo(view === undefined ? undefined : piece[0]));
	const pages = useRegistry(WorkspacePages);
	const declares = (kind: string) => pages?.get(kind)?.value.app;
	const hostWorkspace = host === undefined ? undefined : host.kind === "page" ? host.workspace : host.target;
	// The host's workspace is held in a tab always (the tab shows it), on the page only when the opened one decides
	// nothing: a first reading from the opened workspace alone (its app's registry included) says so.
	const early = view === undefined ? undefined : appKindOf(view, opened?.info, undefined, declares);
	const earlyShows = useRegistry(entryOf(pages, early, view)?.shows);
	const first =
		view === undefined || host === undefined || host.kind === "tab"
			? LOADING
			: readAppAddress({ view, host, piece, opened, at: undefined, declares, shown: shownBy(earlyShows) });
	const needsAt = host?.kind === "tab" || first.kind === "hold";
	// The host's workspace is the target itself when nothing is opened in it; else an anchor, which may be inert.
	const hostRead = useInfo(needsAt ? hostWorkspace : undefined);
	const at = (piece[0] === undefined ? asTarget(hostRead) : hostRead)?.info;
	const appKind = view === undefined ? undefined : appKindOf(view, opened?.info, at, declares);
	const entry = entryOf(pages, appKind, view);
	const shows = useRegistry(entry?.shows);
	if (view === undefined || host === undefined || pages === undefined) return { reading: LOADING, entry: undefined };
	if (!needsAt) return { reading: first, entry };
	const reading = readAppAddress({ view, host, piece, opened, at, declares, shown: shownBy(shows) });
	return { reading, entry };
}

const LOADING = { kind: "loading" } as const;

/** Whether `view` is an app view: one a workspace kind registered on this page declares as its `app`. */
export function isAppView(
	pages: ReadonlyMap<string, { readonly value: WorkspacePage }> | undefined,
	view: string | undefined,
): boolean {
	if (pages === undefined || view === undefined) return false;
	for (const { value } of pages.values()) if (value.app === view) return true;
	return false;
}

/** The entry of app view `view` among workspace kind `kind`'s own views (`undefined`: none, or not on this page). */
function entryOf(
	pages: ReadonlyMap<string, { readonly value: WorkspacePage }> | undefined,
	kind: string | undefined,
	view: string | undefined,
): WorkspaceEntry | undefined {
	return kind === undefined || view === undefined ? undefined : appEntryOf(pages?.get(kind)?.value.views, view);
}

/** Whether an app's registry `shows` lists a workspace kind and every one between (`undefined`: it's loading). */
function shownBy(shows: ReadonlyMap<string, AppEntry> | undefined) {
	return (kind: string, between: readonly string[]) =>
		shows === undefined ? undefined : showsAll(shows, kind, between);
}

/** The workspace kind whose page entry has the app view: the opened one's app, the host's own, or the host's app. */
function appKindOf(
	view: string,
	opened: InfoRead | undefined,
	at: InfoRead | undefined,
	declares: (kind: string) => WorkspacePage["app"],
): string | undefined {
	const openedApp = opened?.kind === "ready" ? appOf(opened.info) : null;
	if (openedApp?.view === view) return openedApp.kind;
	if (at?.kind !== "ready") return undefined;
	if (declares(at.info.kind) === view) return at.info.kind;
	const app = appOf(at.info);
	return app?.view === view ? app.kind : undefined;
}

/** Workspace `workspace` with its hold as the reading takes it (`undefined`: none asked). */
function useInfo(workspace: string | undefined): OpenedRead | undefined {
	const hold = thingHoldOf(useThingHold(Workspace, workspace === undefined ? undefined : { workspace }));
	const info = useWatch(hold.kind === "ready" ? hold.ref.info : undefined);
	if (workspace === undefined) return undefined;
	if (hold.kind === "denied") return { workspace, info: DENIED };
	return { workspace, info: info === undefined ? LOADING : { kind: "ready", info } };
}

/**
 * A workspace as the target it is (the opened one, or the host's when nothing is opened): an inert target (on the
 * reader's path, not present there) opens nothing, as denied. Only the target: an inert host workspace still anchors
 * the app for a present target opened in it (1409's page host keeps that rule, and replaces this file).
 */
function asTarget(read: OpenedRead | undefined): OpenedRead | undefined {
	if (read?.info.kind !== "ready" || read.info.info.present) return read;
	return { workspace: read.workspace, info: DENIED };
}

const DENIED = { kind: "denied" } as const;
