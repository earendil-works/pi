// Where a session's work moves (target §9, "Models and locations: one writer"): a move of the main conversation is the
// session's too (its default, which new conversations start from), so a person's pick in the header, the agents' edit
// of their session and a moved session following its new place's folder move both; a subagent's conversation moves
// alone. Every side's code moves through here (the page's header, the worker's tools, the server's move follower).

import type { Context } from "@earendil-works/p4/v1";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";

/** What a move writes through: the agent thing narrowed to Configure, with its main conversation (`main`). */
type Configure = {
	readonly main: { readonly value: ConversationKey | null };
	moveLocation(
		args: { readonly conversation?: ConversationKey; readonly location: Location | null },
		context: Context,
	): Promise<unknown>;
};

/**
 * Moves `conversation`'s work to `location`; the main conversation's (the agent thing's `main` now) moves the session's
 * default with it.
 */
export async function moveWork(
	configure: Configure,
	conversation: ConversationKey,
	location: Location | null,
	context: Context,
): Promise<void> {
	if (conversation === configure.main.value) await configure.moveLocation({ location }, context);
	await configure.moveLocation({ conversation, location }, context);
}
