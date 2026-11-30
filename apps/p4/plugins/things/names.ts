// How the page names things and agents (decision 65: never by an id): a kind by its title (`things.pages`), a thing by
// its name, and a session's agent by the session's name under the hidden-names rule (decision 96): only a reader
// present in that session learns it, everyone else reads "an agent". That rule is `Workspace`'s admission, so an agent
// is named through the page's shared holds of the sessions' `Workspace` (`agent-names.ts`, B4); a component holds the
// sessions it named in its last render.

import type { P4Principal } from "@earendil-works/p4/v1";
import { useHost, useMessages, useRegistry } from "@earendil-works/p4/v1/web";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { agentNamesOf } from "./agent-names.ts";
import { messages } from "./messages.ts";
import { useMessageText } from "./texts.ts";
import { ThingPages } from "./thing-page.ts";

/** How the page names a kind, a thing and a session's agent. */
export type Names = {
	/** Kind `name`'s title, "A thing" for a kind no plugin gives a page entry. */
	readonly kind: (name: string) => string;
	/** A thing by its name, else (no name) by its kind's title. */
	readonly thing: (kind: string, name: string | undefined) => string;
	/** Session `session`'s name where the reader is present in it, else "an agent" (also while it loads). */
	readonly agent: (session: string) => string;
};

/**
 * The page's names (`Names`). The sessions this component names in a render are held (shared with the page's other
 * components) from that render's commit until a later render names them no more or the component unmounts.
 */
export function useNames(): Names {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const pages = useRegistry(ThingPages);
	const store = agentNamesOf(useHost<P4Principal>());
	useSyncExternalStore(store.subscribe, store.version, store.version);
	// The sessions this render names, then held from its commit on; `held` is what the last commit held.
	const named = new Set<string>();
	const held = useRef<ReadonlySet<string>>(EMPTY);
	useEffect(() => {
		for (const session of named) if (!held.current.has(session)) store.acquire(session);
		for (const session of held.current) if (!named.has(session)) store.release(session);
		held.current = named;
	});
	useEffect(
		() => () => {
			for (const session of held.current) store.release(session);
			held.current = EMPTY;
		},
		[store],
	);
	const kind = (name: string) => {
		const title = pages?.get(name)?.value.title;
		return title === undefined ? t("aThing") : text(title);
	};
	return {
		kind,
		thing: (of, name) => (name === undefined || name === "" ? kind(of) : name),
		agent: (session) => {
			named.add(session);
			return store.name(session) ?? t("anAgent");
		},
	};
}

const EMPTY: ReadonlySet<string> = new Set();
