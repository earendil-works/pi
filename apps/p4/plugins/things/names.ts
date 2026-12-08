// How the page names things and agents (decision 65: never by an id): a kind by its title (a thing kind's or a
// workspace kind's page entry), a thing by its name (`useNames`), a kind's icon (`useKindIcon`, its page entry's), and
// a session's agent by the session's name under the hidden-names rule (decision 96): only a reader present in that
// session learns it, everyone else reads "an agent" (`useAgentName`). That rule is `Workspace`'s admission, so an agent
// is named through a hold of the session's `Workspace`: Chord shares one wire hold per session among every component
// holding it, keeps the last values while it loads again, and shows a denial as its state.

import type { KindName, SessionId } from "@earendil-works/p4/v1";
import { DescriptionIcon, useHeld, useLive, useMessages, useRegistry, useWatch } from "@earendil-works/p4/v1/web";
import { type ComponentType, useCallback, useMemo } from "react";
import { messages } from "./messages.ts";
import { useMessageText } from "./texts.ts";
import { ThingPages, WorkspacePages } from "./thing-page.ts";
import { Workspace } from "./workspace.ts";

/** How the page names a kind and a thing. */
export type Names = {
	/** Kind `name`'s title (a thing kind's or a workspace kind's), "A thing" for a kind no plugin gives a page entry. */
	readonly kind: (name: string) => string;
	/** A thing by its name, else (no name) by its kind's title. */
	readonly thing: (kind: KindName, name: string | undefined) => string;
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
		};
	}, [t, text, things, workspaces]);
}

/**
 * Session `session`'s name where the reader is present in it (its `Workspace` live, or loading again after it was),
 * else "an agent" (while it first loads, denied or ended). The session is held while the component is mounted.
 */
export function useAgentName(session: SessionId): string {
	const { t } = useMessages(messages);
	const live = useLive(useHeld(Workspace, { workspace: session }));
	return useWatch(live?.info)?.name ?? t("anAgent");
}

/** A kind's icon (a thing kind's or a workspace kind's), a page's default while none is registered. */
export function useKindIcon(): (kind: KindName) => ComponentType {
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	// One function while the registries stay: lists memoize their rows on it.
	return useCallback(
		(kind: KindName) => things?.get(kind)?.value.Icon ?? workspaces?.get(kind)?.value.Icon ?? DescriptionIcon,
		[things, workspaces],
	);
}
