// The composer's keys as commands (target §21, "Commands and keys"): Send, Queue and Stop are the person's to change
// in the keys editor, but the composer listens for them itself (`useKeyMatch`, in its field's and its panel's
// `onKeyDown`), as their meaning depends on its state: an open list at the caret takes Enter first, a touch screen's
// Enter adds a line, Escape stops only with nothing written. No handler is mounted for them (`useCommand`): a key that
// isn't the field's never sends, and Cmd+K doesn't list them. Registered by the web facet (`composerKeys`).

import type { FacetSelf } from "@earendil-works/p4/v1";
import { type Command, command } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import { transcriptPlugin } from "./plugin.ts";

/** Send: the message, steering an agent that is working. */
export const Send: Command = {
	id: transcriptPlugin.id("send"),
	title: messages.message("sendCommand"),
	keys: ["enter"],
};

/** Queue: the message, kept until the agent's run ended. */
export const Queue: Command = {
	id: transcriptPlugin.id("queue"),
	title: messages.message("queueCommand"),
	keys: ["alt+enter"],
};

/** Stop: the agent's run, while nothing is written. */
export const Stop: Command = {
	id: transcriptPlugin.id("stop"),
	title: messages.message("stopCommand"),
	keys: ["escape"],
};

/** Registers the composer's keys on the page. */
export function composerKeys(self: FacetSelf): void {
	command(self, Send);
	command(self, Queue);
	command(self, Stop);
}
