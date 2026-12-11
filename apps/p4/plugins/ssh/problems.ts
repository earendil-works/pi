// What a failed SSH connection says to a person: in plain words with what to do (a refused sign-in naming the methods
// the host offers, a changed or untrusted host key, a missing daemon or agent, a master gone to the background), and
// ssh's, pi-env's or the agent's own words as the details the person may expand or copy. Never "exited N" as the
// message: an unknown failure says it couldn't connect, its words in the details. Used by Settings' last problem and
// by Test connection's failed steps.

import { isChordError, type MessageData } from "@earendil-works/p4/v1";
import type { Problem } from "./contract.ts";
import { MasterBackgrounded } from "./master.ts";
import { messages } from "./messages.ts";

/** The problem `error` is, a failure of an `ssh` connection or what prepares it. */
export function problemOf(error: unknown): Problem {
	const text = error instanceof Error ? error.message : String(error);
	return { message: messageOf(error, text), details: text.trim() };
}

/** The plain words for `error`, whose own words are `text`. */
function messageOf(error: unknown, text: string): MessageData {
	// A refusal of our own (a jump host, an earlier refusal) carries its message already.
	const own = isChordError(error)
		? (error.details as { readonly message?: MessageData } | undefined)?.message
		: undefined;
	if (own !== undefined) return own;
	if (error instanceof MasterBackgrounded) return messages.message("backgrounded");
	const denied = /Permission denied \(([^)]*)\)/.exec(text);
	if (denied !== null) return messages.message("signInRefused", denied[1]!.split(",").join(", "));
	if (/IDENTIFICATION HAS CHANGED|host key of .* changed/i.test(text)) return messages.message("hostKeyChanged");
	if (/Host key verification failed|not trusted yet|No .* host key is known/i.test(text))
		return messages.message("hostKeyUnknown");
	if (/Could not resolve hostname|nodename nor servname|Name or service not known/i.test(text))
		return messages.message("noSuchHost");
	if (/Connection refused/i.test(text)) return messages.message("refused");
	if (/timed out/i.test(text)) return messages.message("timedOut");
	const daemon = /no pi-env daemon for (\S+)/.exec(text);
	if (daemon !== null) return messages.message("noDaemon", daemon[1]!);
	if (/ssh-agent is not available/.test(text)) return messages.message("noAgent");
	return messages.message("connectFailed");
}
