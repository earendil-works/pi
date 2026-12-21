// The Changes pane's piece of the address (`~side/pi.vcs.changes/<conversation>`): the conversation whose repository it
// shows; none is the view's own conversation.

import { checkValue } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** The pane's route shape: a conversation, or none (the view's own). */
export const changesRoute: RouteShape<ConversationKey | undefined> = {
	parse: (segments) => {
		const [conversation, ...inner] = segments;
		if (conversation === undefined) return { value: undefined, inner: [] };
		// A segment of the address: checked against the brand's schema before it is taken as one.
		if (checkValue(ConversationKey, conversation) !== undefined) return undefined;
		return { value: conversation as ConversationKey, inner };
	},
	format: (conversation) => (conversation === undefined ? [] : [conversation]),
};
