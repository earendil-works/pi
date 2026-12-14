// The `subagent` tool's card's words (`card.tsx`), by a call's action: "Started subagent reviewer", "Messaged main",
// "Asked reviewer", "Configured reviewer", "Stopped tests", "Archived tests" (a stop that archives), "Listed
// subagents"; "Subagent call" for one whose action its arguments don't show. A direct call's and a script's nested call's
// alike: a nested call's arguments are whole while it runs and when short, cut when long (code mode keeps them cut for
// display), and a cut call's action and name are read from the start of its JSON, where they are.

import type { MessageData } from "@earendil-works/p4/v1";
import type { CardCall } from "@earendil-works/p4/v1/web/transcript";
import { messages } from "./messages.ts";

/** The card's words for a call's action, and the agent it names (none: `list`, or a call it can't read). */
export function wordsOf(call: CardCall): {
	readonly verb: MessageData;
	readonly name: string | undefined;
	readonly spawn: boolean;
} {
	const { action, name, archive } = argsOf(call);
	switch (action) {
		case "spawn":
			return { verb: messages.message("spawned"), name, spawn: true };
		case "send":
			return { verb: messages.message("messaged"), name, spawn: false };
		case "answer":
			return { verb: messages.message("asked"), name, spawn: false };
		case "configure":
			return { verb: messages.message("configured"), name, spawn: false };
		case "stop":
			return { verb: messages.message(archive ? "archivedAgent" : "stoppedAgent"), name, spawn: false };
		case "list":
			return { verb: messages.message("listed"), name: undefined, spawn: false };
		default:
			return { verb: messages.message("called"), name: undefined, spawn: false };
	}
}

/** A cut call's string fields, each read from the start of its JSON (made once: a card reads them at every render). */
const ACTION = /"action":"([^"\\]*)"/;
const NAME = /"name":"([^"\\]*)"/;
const TO = /"to":"([^"\\]*)"/;

/**
 * What a call's arguments say of its action, the agent it names and whether a stop archives: read from them whole, or
 * from the start of their cut JSON (a script's long call, which code mode keeps cut for display: its first fields are
 * there). The model's words, never trusted.
 */
function argsOf(call: CardCall): {
	readonly action: string | undefined;
	readonly name: string | undefined;
	readonly archive: boolean;
} {
	if (call.args.kind === "object") {
		const args = call.args.value;
		const text = (value: unknown) => (typeof value === "string" ? value : undefined);
		return {
			action: text(args.action),
			name: text(args.name) ?? text(args.to),
			archive: args.archive === true,
		};
	}
	const { text } = call.args;
	return {
		action: ACTION.exec(text)?.[1],
		name: NAME.exec(text)?.[1] ?? TO.exec(text)?.[1],
		archive: text.includes('"archive":true'),
	};
}
