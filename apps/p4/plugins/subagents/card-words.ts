// The subagent tools' card's words (`card.tsx`), by a call's tool (its action), for a script's nested calls.
// A script's nested call's arguments are cut when long (code mode keeps them cut for display), so a cut call's name is
// read from the start of its JSON, where it is.

import type { MessageData } from "@earendil-works/p4/v1";
import type { CardArgs, CardCall } from "@earendil-works/p4/v1/web/transcript";
import { messages } from "./messages.ts";
import { SUBAGENTS_NAMESPACE } from "./names.ts";

/** The card's words for a call's action, and the agent it names (none: `list`, or a call it can't read). */
export function wordsOf(call: CardCall): {
	readonly verb: MessageData;
	readonly name: string | undefined;
	readonly spawn: boolean;
} {
	const { name, archive } = argsOf(call.args);
	switch (actionOf(call.name)) {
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

/** The action of subagent tool `tool` (`pi__subagents__tools__spawn`: `spawn`). */
function actionOf(tool: string): string {
	return tool.slice(PREFIX.length);
}

/** What precedes each subagent tool's action in its name. */
const PREFIX = `${SUBAGENTS_NAMESPACE}__`;

/** A cut call's string fields, each read from the start of its JSON (made once: a card reads them at every render). */
const NAME = /"name":"([^"\\]*)"/;
const TO = /"to":"([^"\\]*)"/;

/**
 * What a call's arguments say of the agent it names and whether a stop archives: read from them whole, or from the
 * start of their cut JSON (a script's long call, which code mode keeps cut for display: its first fields are there).
 * The model's words, never trusted.
 */
function argsOf(args: CardArgs): { readonly name: string | undefined; readonly archive: boolean } {
	if (args.kind === "object") {
		const value = args.value;
		const text = (value: unknown) => (typeof value === "string" ? value : undefined);
		return { name: text(value.name) ?? text(value.to), archive: value.archive === true };
	}
	const { text } = args;
	return {
		name: NAME.exec(text)?.[1] ?? TO.exec(text)?.[1],
		archive: text.includes('"archive":true'),
	};
}
