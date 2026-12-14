// How the page names things (decision 65: never by an id): a kind by its title (a thing kind's or a workspace kind's
// page entry), a thing by its name and a workspace by its name, the root by its own word (`useNames`: its stored name,
// "Root", is for agents and logs), and a kind's icon (`useKindIcon`, its page entry's). A session's agent is named by
// the session's name through `useTargetNames` (`lists-page.ts`), under the hidden-names rule its admission reads.

import { type KindName, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { DescriptionIcon, useMessages, useRegistry } from "@earendil-works/p4/v1/web";
import { type ComponentType, useCallback, useMemo } from "react";
import { messages } from "./messages.ts";
import { useMessageText } from "./texts.ts";
import { ThingPages, useWorkspace, WorkspacePages } from "./thing-page.ts";
import { Pi } from "./workspace.ts";

/** How the page names a kind and a thing. */
export type Names = {
	/** Kind `name`'s title (a thing kind's or a workspace kind's), "A thing" for a kind no plugin gives a page entry. */
	readonly kind: (name: string) => string;
	/** A thing by its name, else (no name) by its kind's title. */
	readonly thing: (kind: KindName, name: string | undefined) => string;
	/** A workspace of workspace kind `kind` by its name; the root by its kind's title ("Global"), never its stored name. */
	readonly place: (kind: KindName, name: string) => string;
};

/** The page's names of kinds and things (`Names`). */
export function useNames(): Names {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	// One object while the titles and the language stay: lists memoize their rows on it.
	return useMemo(() => {
		const kind = (name: string) => {
			const title = things?.get(name)?.value.title ?? workspaces?.get(name)?.value.title;
			return title === undefined ? t("aThing") : text(title);
		};
		return {
			kind,
			thing: (of: KindName, name: string | undefined) => (name === undefined || name === "" ? kind(of) : name),
			place: (of: KindName, name: string) => (of === Pi.name ? kind(of) : name),
		};
	}, [t, text, things, workspaces]);
}

/**
 * A place named by a row that carries its id and name but not its kind (the owners' overviews: a role's place, a
 * group's manager, a link's place): the root's word for Pi's id. Holds Pi, which a page hold holds already.
 */
export function usePlaceAt(): (workspace: WorkspaceId, name: string) => string {
	const names = useNames();
	const hold = useWorkspace(PI_WORKSPACE, INFO);
	const pi = hold.kind === "ready" ? hold.held.data.info.workspace : undefined;
	return useCallback(
		(workspace: WorkspaceId, name: string) => (workspace === pi ? names.place(Pi.name, name) : name),
		[names, pi],
	);
}

/** A kind's icon (a thing kind's or a workspace kind's), a page's default while none is registered. */
export function useKindIcon(): (kind: KindName) => ComponentType {
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	// One function while the registries stay: lists memoize their rows on it.
	return useCallback(
		(kind: KindName) => things?.get(kind)?.value.icon ?? workspaces?.get(kind)?.value.icon ?? DescriptionIcon,
		[things, workspaces],
	);
}

/** What a place's name is read from. */
const INFO = ["info"] as const;
