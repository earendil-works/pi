// What a failed request to Radius or connection through it says to a person: a `PluginError` carrying the problem (in
// plain words with what to do, and a status or a fixed reason as details, never Radius's body), which crosses a link
// as is and which `problemOf` reads back; any other failure says it couldn't connect, its words in the details. And
// what the server's log gets of Radius's words: the bearer redacted.

import { type MessageData, PluginError } from "@earendil-works/p4/v1";
import type { Problem } from "./contract.ts";
import { messages } from "./messages.ts";
import { radiusMachinesPlugin } from "./plugin.ts";

/** The code of the plugin's errors. */
const CODE = radiusMachinesPlugin.id("problem");

/** An error saying `message`, with `details` (what Radius or pi-env said; `""`: none). */
export function radiusError(message: MessageData, details: string): PluginError {
	const problem: Problem = { message, details };
	return new PluginError(CODE, details === "" ? message.key : `${message.key}: ${details}`, problem);
}

/** The problem `error` is: its own when it is the plugin's, else "couldn't connect" with its words. */
export function problemOf(error: unknown): Problem {
	if (error instanceof PluginError && error.code === CODE) return error.details as Problem;
	const text = error instanceof Error ? error.message : String(error);
	return { message: messages.message("connectFailed"), details: text.trim() };
}

/** `text` with `bearer`, and any other bearer it names, left out: for the server's log. */
export function redacted(text: string, bearer: string): string {
	return (bearer === "" ? text : text.replaceAll(bearer, "[redacted]")).replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
}
