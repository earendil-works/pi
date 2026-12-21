// The subagent tools' card's words (`card.tsx`), by a call's tool (its action), for a script's nested calls.
// A script's nested call's arguments are cut when long (code mode keeps them cut for display), so a cut call's name is
// read from the start of its JSON, where it is.

import type { MessageData } from "@earendil-works/pi-roam/v1";
import type { CardArgs, CardCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { SUBAGENTS_NAMESPACE } from "./names.ts";

/**
 * The card's words for a call's action once done (`verb`) and while it runs (`running`), each naming the agent it acts
 * on where the arguments give one (`name`; none: `list`, or a call it can't read).
 */
export function wordsOf(call: CardCall): {
	readonly verb: MessageData;
	readonly running: MessageData;
	readonly name: string | undefined;
} {
	const { name, archive } = argsOf(call.args);
	const same = (verb: MessageData) => ({ verb, running: verb, name });
	switch (actionOf(call.name)) {
		case "spawn":
			return {
				verb: placed(name, "spawned", "spawnedUnnamed"),
				running: placed(name, "spawning", "spawningUnnamed"),
				name,
			};
		case "send":
			return same(placed(name, "messaged", "messagedUnnamed"));
		case "answer":
			return same(placed(name, "readAnswer", "readAnswerUnnamed"));
		case "update":
			return same(placed(name, "updated", "updatedUnnamed"));
		case "stop":
			return same(
				archive ? placed(name, "archivedAgent", "archivedUnnamed") : placed(name, "stoppedAgent", "stoppedUnnamed"),
			);
		case "list":
			return { verb: messages.message("listed"), running: messages.message("listed"), name: undefined };
		default:
			return { verb: messages.message("called"), running: messages.message("called"), name: undefined };
	}
}

/** The words of `named` placing agent `name` where its language puts it; `unnamed`'s for a call naming none. */
function placed(
	name: string | undefined,
	named: "spawned" | "spawning" | "messaged" | "readAnswer" | "updated" | "archivedAgent" | "stoppedAgent",
	unnamed:
		| "spawnedUnnamed"
		| "spawningUnnamed"
		| "messagedUnnamed"
		| "readAnswerUnnamed"
		| "updatedUnnamed"
		| "archivedUnnamed"
		| "stoppedUnnamed",
): MessageData {
	return name === undefined ? messages.message(unnamed) : messages.message(named, name);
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
