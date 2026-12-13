// Where a session's work moves (target §9, "Models and locations: one writer"): a move of the main conversation is the
// session's too (its default, which new conversations start from), so a person's pick in the header, the agents' edit
// of their session and a moved session following its new place's folder move both; a subagent's conversation moves
// alone. Every side's code moves through here (the page's header, the worker's tools, the server's move follower). The
// location goes as typed; the server places it once (the machine's spelling) for both writes, in one move, and the
// move answers what it wrote.

import type { Context } from "@earendil-works/p4/v1";
import type { ConversationKey, Location, LocationInput } from "@earendil-works/p4/v1/harness";

/** What a move writes through: the agent thing narrowed to Configure, with its main conversation (`main`). */
type Configure = {
	readonly main: { readonly value: ConversationKey | null };
	moveLocation(
		args: {
			readonly conversation?: ConversationKey;
			readonly location: LocationInput | null;
			readonly andDefault?: boolean;
		},
		context: Context,
	): Promise<Location | null>;
};

/**
 * Moves `conversation`'s work to `location`; the main conversation's (the agent thing's `main` now) moves the session's
 * default with it. Answers where it works now: the location as the server placed it.
 */
export async function moveWork(
	configure: Configure,
	conversation: ConversationKey,
	location: LocationInput | null,
	context: Context,
): Promise<Location | null> {
	const andDefault = conversation === configure.main.value ? { andDefault: true } : {};
	return configure.moveLocation({ conversation, location, ...andDefault }, context);
}
