// How the page names things and agents (decision 65: never by an id): a kind by its title
// (`@earendil-works/p4-things.pages`), a thing by its name (`useNames`), and a session's agent by the session's name
// under the hidden-names rule (decision 96): only a reader present in that session learns it, everyone else reads "an
// agent" (`useAgentName`). That rule is `Workspace`'s admission, so an agent is named through a hold of the session's
// `Workspace`: Chord shares one wire hold per session among every component holding it, keeps the last values while it
// loads again, and shows a denial as its state.

import type { KindName, SessionId } from "@earendil-works/p4/v1";
import { useHeld, useLive, useMessages, useRegistry, useWatch } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import { useMessageText } from "./texts.ts";
import { ThingPages } from "./thing-page.ts";
import { Workspace } from "./workspace.ts";

/** How the page names a kind and a thing. */
export type Names = {
	/** Kind `name`'s title, "A thing" for a kind no plugin gives a page entry. */
	readonly kind: (name: string) => string;
	/** A thing by its name, else (no name) by its kind's title. */
	readonly thing: (kind: KindName, name: string | undefined) => string;
};

/** The page's names of kinds and things (`Names`). */
export function useNames(): Names {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const pages = useRegistry(ThingPages);
	const kind = (name: string) => {
		const title = pages?.get(name)?.value.title;
		return title === undefined ? t("aThing") : text(title);
	};
	return { kind, thing: (of, name) => (name === undefined || name === "" ? kind(of) : name) };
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
